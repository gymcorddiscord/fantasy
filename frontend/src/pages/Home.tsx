import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LoadingIndicator, PlusIcon } from 'gymcord-design-system';
import { api, LeagueMembership } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { useModals } from '../lib/ModalsContext';
import { useSeason } from '../lib/SeasonContext';
import { supabase } from '../lib/supabase';
import { formatCountdown, formatLock, lockAt } from '../lib/season';
import { buildStandings, fetchLeagueTeams, fetchTeamWeeks } from '../lib/standings';
import { EVENTS, EVENT_SHORT, Event, fmtScore, ordinal } from '../lib/lineups';
import { LeagueBadge } from '../components/LeagueBadge';
import '../styles/home.css';

const GREETINGS = [
    'Bite any cups today?',
    "You're the special-list.",
    'Balance is your superpower.',
    'Take a deep breath.',
    'Let it flow.',
    'Just beam yourself.',
    'Confidence is your best skill.'
];

interface LeagueCard {
    membership: LeagueMembership;
    rank: number | null;
    teamsCount: number;
    total: number | null;
    lastWeek: number | null;
    lastWeekScore: number | null;
    picks: Record<Event, number>;
}

export function Home() {
    const { user } = useAuth();
    const { openCreateLeague } = useModals();
    const season = useSeason();
    const [cards, setCards] = useState<LeagueCard[] | null>(null);
    const [greeting] = useState(() => GREETINGS[Math.floor(Math.random() * GREETINGS.length)]);
    const latestLocked = season.phase === 'preseason' ? 0 : season.phase === 'postseason' ? season.lastWeek : season.week - 1;
    const openWeek = season.phase === 'postseason' ? null : season.week;

    useEffect(() => {
        let cancelled = false;
        (async () => {
            const leagues = await api.myLeagues().catch(() => [] as LeagueMembership[]);
            if (cancelled) return;
            const picksByMember = new Map<number, Record<Event, number>>();
            if (leagues.length > 0 && openWeek) {
                const { data } = await supabase
                    .from('lineup_selections')
                    .select('league_member_id, event')
                    .in('league_member_id', leagues.map((l) => l.id))
                    .eq('season_year', season.season)
                    .eq('week_number', openWeek);
                for (const r of data ?? []) {
                    const p = picksByMember.get(r.league_member_id) ?? { vault: 0, bars: 0, beam: 0, floor: 0 };
                    p[r.event as Event] += 1;
                    picksByMember.set(r.league_member_id, p);
                }
            }
            const built = await Promise.all(
                leagues.map(async (m): Promise<LeagueCard> => {
                    let rank: number | null = null;
                    let total: number | null = null;
                    let lastWeekScore: number | null = null;
                    let teamsCount = 0;
                    try {
                        const teams = await fetchLeagueTeams(m.leagueId);
                        teamsCount = teams.length;
                        if (latestLocked >= 1) {
                            const weeks = await fetchTeamWeeks(m.leagueId, season.season);
                            const row = buildStandings(teams, weeks, latestLocked).find((r) => r.team.memberId === m.id);
                            rank = row?.rank ?? null;
                            total = row?.total ?? null;
                            lastWeekScore = row?.week?.total ?? 0;
                        }
                    } catch {
                        // A card with less detail beats no card.
                    }
                    return {
                        membership: m,
                        rank,
                        teamsCount,
                        total,
                        lastWeek: latestLocked >= 1 ? latestLocked : null,
                        lastWeekScore,
                        picks: picksByMember.get(m.id) ?? { vault: 0, bars: 0, beam: 0, floor: 0 }
                    };
                })
            );
            if (!cancelled) setCards(built);
        })();
        return () => {
            cancelled = true;
        };
    }, [season.season, latestLocked, openWeek]);

    const lock = openWeek ? lockAt(season.season, openWeek) : null;
    const msLeft = lock ? lock.getTime() - season.now.getTime() : 0;

    return (
        <main className="page page--wide hm">
            <header className="hm-head">
                <div>
                    <h1 className="hm-title">{greeting}</h1>
                    <p className="hm-sub">
                        {user?.displayName ? `${user.displayName} · ` : ''}
                        {season.phase === 'preseason'
                            ? `Preseason. Week 1 locks ${lock ? formatLock(lock) : ''}.`
                            : season.phase === 'postseason'
                              ? `The ${season.season} season is complete.`
                              : `Week ${season.week} is open.`}
                    </p>
                </div>
                {lock && (
                    <div className={`hm-lock${msLeft < 24 * 3600 * 1000 ? ' hm-lock--soon' : ''}`}>
                        <span className="hm-lock__label">Week {openWeek} locks in</span>
                        <span className="hm-lock__time">{formatCountdown(msLeft)}</span>
                        <span className="hm-lock__when">{formatLock(lock)}</span>
                    </div>
                )}
            </header>

            {cards === null ? (
                <div className="full-page-loader">
                    <LoadingIndicator />
                </div>
            ) : cards.length === 0 ? (
                <section className="hm-empty">
                    <h2>You're not in a league yet</h2>
                    <p>Create one and invite friends with a link, or join with the code someone sent you.</p>
                    <div className="hm-actions">
                        <Link to="/join" className="gds-button gds-button--primary">
                            Join a League
                        </Link>
                        <button type="button" className="gds-button gds-button--secondary" onClick={openCreateLeague}>
                            Create a League
                        </button>
                    </div>
                </section>
            ) : (
                <>
                    <ul className="hm-grid">
                        {cards.map((c) => {
                            const m = c.membership;
                            const up = m.league.upCount;
                            const set = EVENTS.reduce((s, e) => s + Math.min(c.picks[e], up), 0);
                            const full = set === up * 4;
                            const empty = set === 0;
                            return (
                                <li key={m.id} className="hm-card">
                                    <Link to={`/leagues/${m.id}/lineups`} className="hm-card__main">
                                        <span className="hm-card__head">
                                            <LeagueBadge icon={m.league.leagueIcon} color1={m.teamColor1} color2={m.teamColor2} size="md" />
                                            <span className="hm-card__names">
                                                <span className="hm-card__team">{m.teamName}</span>
                                                <span className="hm-card__league">{m.league.name}</span>
                                            </span>
                                        </span>
                                        <span className="hm-card__stats">
                                            <span className="hm-stat">
                                                <span className="hm-stat__v">{c.rank ? ordinal(c.rank) : '—'}</span>
                                                <span className="hm-stat__l">of {c.teamsCount || '—'}</span>
                                            </span>
                                            <span className="hm-stat">
                                                <span className="hm-stat__v">{c.total != null ? fmtScore(c.total) : '—'}</span>
                                                <span className="hm-stat__l">season</span>
                                            </span>
                                            <span className="hm-stat">
                                                <span className="hm-stat__v">{c.lastWeekScore != null ? fmtScore(c.lastWeekScore) : '—'}</span>
                                                <span className="hm-stat__l">{c.lastWeek ? `week ${c.lastWeek}` : 'last week'}</span>
                                            </span>
                                        </span>
                                        {openWeek && (
                                            <span className={`hm-lineup${full ? ' hm-lineup--full' : empty ? ' hm-lineup--empty' : ''}`}>
                                                <span className="hm-lineup__text">
                                                    {full ? `Week ${openWeek} lineup is set` : empty ? `No Week ${openWeek} lineup yet` : `Week ${openWeek} lineup: ${set} of ${up * 4} spots`}
                                                </span>
                                                <span className="hm-lineup__evts">
                                                    {EVENTS.map((e) => (
                                                        <span key={e} className={`hm-evt${c.picks[e] >= up ? ' hm-evt--full' : c.picks[e] > 0 ? ' hm-evt--part' : ''}`}>
                                                            {EVENT_SHORT[e]} {c.picks[e]}/{up}
                                                        </span>
                                                    ))}
                                                </span>
                                            </span>
                                        )}
                                    </Link>
                                    <span className="hm-card__links">
                                        <Link to={`/leagues/${m.id}/leaderboard`}>Standings</Link>
                                        <Link to={`/leagues/${m.id}/trades`}>Trades</Link>
                                        <Link to={`/leagues/${m.id}`}>Roster</Link>
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                    <div className="hm-actions">
                        <Link to="/join" className="gds-button gds-button--secondary">
                            <span className="gds-button__icon">
                                <PlusIcon size={16} />
                            </span>
                            Join a League
                        </Link>
                        <button type="button" className="gds-button gds-button--secondary" onClick={openCreateLeague}>
                            <span className="gds-button__icon">
                                <PlusIcon size={16} />
                            </span>
                            Create a League
                        </button>
                        {user?.role === 'admin' && (
                            <Link to="/admin" className="gds-button gds-button--tertiary">
                                Admin
                            </Link>
                        )}
                    </div>
                </>
            )}
        </main>
    );
}
