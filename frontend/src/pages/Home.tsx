import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LoadingIndicator } from 'gymcord-design-system';
import { api, LeagueMembership } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { useModals } from '../lib/ModalsContext';
import { useSeason } from '../lib/SeasonContext';
import { supabase } from '../lib/supabase';
import { formatCountdown, formatLock, lockAt, weekStatus } from '../lib/season';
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
                            const row = buildStandings(teams, weeks, latestLocked, {
                                firstWeek: m.league.firstWeek,
                                practiceAndDrop: m.league.practiceAndDrop,
                                live: weekStatus(season.season, latestLocked, season.now) === 'live'
                            }).find((r) => r.team.memberId === m.id);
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

    const doneCount = (cards ?? []).filter((c) => EVENTS.every((e) => c.picks[e] >= c.membership.league.upCount)).length;
    const firstName = user?.displayName?.split(' ')[0];

    const sideLinks = (
        <aside className="hm-side">
            <Link to="/gymnasts" className="hm-side__link">
                <span className="hm-side__t">Gymnast stats</span>
                <span className="hm-side__s">Averages and NQS for every gymnast</span>
            </Link>
            <Link to="/join" className="hm-side__link">
                <span className="hm-side__t">Join a league</span>
                <span className="hm-side__s">Use an invite link or code</span>
            </Link>
            <button type="button" className="hm-side__link" onClick={openCreateLeague}>
                <span className="hm-side__t">Create a league</span>
                <span className="hm-side__s">Host your own and invite friends</span>
            </button>
            {user?.role === 'admin' && (
                <Link to="/admin" className="hm-side__link">
                    <span className="hm-side__t">Admin</span>
                </Link>
            )}
            {user?.role === 'scorer' && (
                <Link to="/scores" className="hm-side__link">
                    <span className="hm-side__t">Type in scores</span>
                </Link>
            )}
        </aside>
    );

    return (
        <main className="page page--wide hm">
            <header className="hm-head">
                <p className="hm-hello">{firstName ? `Hi, ${firstName}` : 'Welcome back'}</p>
                <h1 className="hm-title">{greeting}</h1>
            </header>

            {lock && cards && cards.length > 0 && (
                <section className={`hm-lock${msLeft < 24 * 3600 * 1000 ? ' hm-lock--soon' : ''}`}>
                    <div className="hm-lock__left">
                        <span className="hm-lock__label">
                            {season.phase === 'preseason' ? 'Season starts soon' : `Week ${openWeek} is open`}
                        </span>
                        <span className="hm-lock__line">
                            Lineups lock in <strong className="hm-lock__time">{formatCountdown(msLeft)}</strong>
                        </span>
                        <span className="hm-lock__when">{formatLock(lock)}</span>
                    </div>
                    {cards && cards.length > 0 && (
                        <div className="hm-lock__right">
                            <span className="hm-lock__count">
                                {doneCount}/{cards.length}
                            </span>
                            <span className="hm-lock__countl">lineups set</span>
                        </div>
                    )}
                </section>
            )}
            {!lock && season.phase === 'postseason' && <p className="hm-sub">The {season.season} season is over. See you next year.</p>}

            {cards === null ? (
                <div className="full-page-loader">
                    <LoadingIndicator />
                </div>
            ) : cards.length === 0 ? (
                <section className="hm-start">
                    <h2 className="hm-start__title">Get into a league</h2>
                    <p className="hm-start__sub">Join a league you've been invited to, or host your own.</p>
                    <div className="hm-start__grid">
                        <Link to="/join" className="hm-opt">
                            <span className="hm-opt__t">Join a league</span>
                            <span className="hm-opt__s">Use the invite link or code your league host sent you.</span>
                            <span className="gds-button gds-button--primary hm-opt__btn">Enter code</span>
                        </Link>
                        <button type="button" className="hm-opt" onClick={openCreateLeague}>
                            <span className="hm-opt__t">Create a league</span>
                            <span className="hm-opt__s">Set the rules, then share an invite link with your players.</span>
                            <span className="gds-button gds-button--secondary hm-opt__btn">Create league</span>
                        </button>
                    </div>
                    <Link to="/gymnasts" className="hm-start__more">Browse gymnast stats</Link>
                </section>
            ) : (
                <div className="hm-layout">
                    <section>
                        <h2 className="hm-h2">Your leagues</h2>
                        <ul className="hm-list">
                            {cards.map((c) => {
                                const m = c.membership;
                                const up = m.league.upCount;
                                const set = EVENTS.reduce((s, e) => s + Math.min(c.picks[e], up), 0);
                                const full = set === up * 4;
                                return (
                                    <li key={m.id} className="hm-card">
                                        <div className="hm-card__top">
                                            <Link to={`/leagues/${m.id}`} className="hm-card__id">
                                                <span className="hm-badge">
                                                    <LeagueBadge icon={m.league.leagueIcon} color1={m.teamColor1} color2={m.teamColor2} size="md" />
                                                </span>
                                                <span className="hm-card__names">
                                                    <span className="hm-card__team">{m.teamName}</span>
                                                    <span className="hm-card__league">{m.league.name}</span>
                                                </span>
                                            </Link>
                                            <span className="hm-rank">
                                                <span className="hm-rank__v">{c.rank ? ordinal(c.rank) : '—'}</span>
                                                <span className="hm-rank__l">of {c.teamsCount || '—'}</span>
                                            </span>
                                        </div>
                                        <div className="hm-card__stats">
                                            <span className="hm-stat">
                                                <span className="hm-stat__l">Season</span>
                                                <span className="hm-stat__v">{c.total != null ? fmtScore(c.total) : '—'}</span>
                                            </span>
                                            <span className="hm-stat">
                                                <span className="hm-stat__l">{c.lastWeek ? `Week ${c.lastWeek}` : 'Last week'}</span>
                                                <span className="hm-stat__v">{c.lastWeekScore != null ? fmtScore(c.lastWeekScore) : '—'}</span>
                                            </span>
                                        </div>
                                        {openWeek && (
                                            <div className="hm-lineup">
                                                <div className="hm-lineup__head">
                                                    <span className="hm-lineup__title">Week {openWeek} lineup</span>
                                                    <span className={`hm-lineup__state${full ? ' is-full' : set === 0 ? ' is-empty' : ''}`}>
                                                        {full ? 'Set' : set === 0 ? 'Not started' : `${set} of ${up * 4}`}
                                                    </span>
                                                </div>
                                                <div className="hm-bars">
                                                    {EVENTS.map((e) => {
                                                        const n = Math.min(c.picks[e], up);
                                                        return (
                                                            <span key={e} className="hm-bar">
                                                                <span className="hm-bar__track">
                                                                    <span className={`hm-bar__fill${n >= up ? ' is-full' : ''}`} style={{ width: `${(n / up) * 100}%` }} />
                                                                </span>
                                                                <span className="hm-bar__l">
                                                                    {EVENT_SHORT[e]} <span className="hm-bar__n">{n}/{up}</span>
                                                                </span>
                                                            </span>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}
                                        <div className="hm-card__foot">
                                            <Link
                                                to={`/leagues/${m.id}/lineups`}
                                                className={`gds-button ${full ? 'gds-button--secondary' : 'gds-button--primary'} hm-card__cta`}
                                            >
                                                {full ? 'Review lineup' : 'Set lineup'}
                                            </Link>
                                            <span className="hm-card__links">
                                                <Link to={`/leagues/${m.id}/leaderboard`}>Standings</Link>
                                                <Link to={`/leagues/${m.id}/trades`}>Trades</Link>
                                            </span>
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                    {sideLinks}
                </div>
            )}
        </main>
    );
}
