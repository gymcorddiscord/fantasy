import { useMemo, useState, type CSSProperties } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, LoadingIndicator } from 'gymcord-design-system';
import { aliasNames, AliasNamesProvider, fetchAliasPool, type Alias } from '../lib/aliases';
import { api, type Gymnast, type LeagueMembership } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { launchConfetti } from '../lib/confetti';
import { useLoad } from '../lib/refresh';
import { useSeason } from '../lib/SeasonContext';
import { markTipSeen, tipSeen } from '../lib/seenTips';
import { fetchLeagueTeams, type LeagueTeam } from '../lib/standings';
import { GymnastSheet } from '../components/GymnastSheet';
import { SchoolLogo } from '../components/SchoolLogo';
import { TeamBadge } from '../components/TeamBadge';
import '../styles/league.css';
import '../styles/trades.css';
import '../styles/aliases.css';

interface Data {
    membership: LeagueMembership;
    /** What was drafted, with who it is. */
    aliases: (Alias & { name: string; gymnast: Gymnast })[];
    teams: LeagueTeam[];
}

/** Cards turned so far, so leaving half way doesn't start over. */
const keyOf = (member: number) => `alias-cards:${member}`;
function turnedBefore(member: number): number[] {
    try {
        return JSON.parse(sessionStorage.getItem(keyOf(member)) ?? '[]') as number[];
    } catch {
        return [];
    }
}

/** After the draft in a league with aliases: turn over your cards to see who you drafted. Everyone lands here first, until every card is turned. */
export function Reveal() {
    const { membershipId } = useParams<{ membershipId: string }>();
    const { user, loading: authLoading } = useAuth();
    const navigate = useNavigate();
    const { season } = useSeason();
    const [data, setData] = useState<Data | null>(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [turned, setTurned] = useState<ReadonlySet<number>>(new Set());
    /** "Show all" turns them one after another, in this order. */
    const [inTurn, setInTurn] = useState<number[]>([]);
    const [sheet, setSheet] = useState<Gymnast | null>(null);

    useLoad(async (run) => {
        if (authLoading) return;
        if (!run.refresh) {
            setData(null);
            setFailed(false);
        }
        try {
            const [membership, { gymnasts }] = await Promise.all([api.getMembershipById(Number(membershipId)), api.gymnasts({})]);
            if (run.stale) return;
            if (!membership || membership.userId !== user?.id) return navigate('/home', { replace: true });
            const { aliasMode, autodraftCompletedAt } = membership.league;
            if (!aliasMode || !autodraftCompletedAt) return navigate(`/leagues/${membership.id}`, { replace: true });
            const [pool, teams] = await Promise.all([fetchAliasPool(membership.leagueId), fetchLeagueTeams(membership.leagueId)]);
            if (run.stale) return;
            const byId = new Map(gymnasts.map((g) => [g.id, g]));
            const aliases = pool.aliases.flatMap((a) => {
                const gymnast = a.gymnastId ? byId.get(a.gymnastId) : undefined;
                return a.name && a.pickedBy && gymnast ? [{ ...a, name: a.name, gymnast }] : [];
            });
            const mine = aliases.filter((a) => a.pickedBy === membership.id);
            // Nothing to turn over: they joined later, or the draft gave them nobody.
            if (mine.length === 0) markTipSeen(`alias-reveal:${membership.id}`);
            else if (tipSeen(`alias-reveal:${membership.id}`)) setTurned(new Set(mine.map((a) => a.id)));
            else setTurned(new Set(turnedBefore(membership.id)));
            setData({ membership, aliases, teams });
        } catch (e) {
            if (run.refresh) throw e;
            if (!run.stale) setFailed(true);
        }
    }, [membershipId, authLoading, user?.id, attempt]);

    const names = useMemo(() => aliasNames(data && { revealed: true, waitsFor: null, aliases: data.aliases }), [data]);

    if (failed)
        return (
            <main className="page al" data-load-failed>
                <h1 className="tr-title">Meet your team</h1>
                <p className="tr-error">Your team didn’t load. Check your connection and try again.</p>
                <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
                    Try again
                </Button>
            </main>
        );
    if (!data)
        return (
            <div className="full-page-loader">
                <LoadingIndicator />
            </div>
        );

    const { membership, aliases, teams } = data;
    const mine = aliases.filter((a) => a.pickedBy === membership.id);
    const done = mine.every((a) => turned.has(a.id));
    function turn(ids: number[], one = false) {
        setInTurn(one ? mine.filter((a) => !turned.has(a.id)).map((a) => a.id) : []);
        const next = new Set([...turned, ...ids]);
        setTurned(next);
        if (!mine.every((a) => next.has(a.id))) {
            try {
                sessionStorage.setItem(keyOf(membership.id), JSON.stringify([...next]));
            } catch {
                // They start over next time.
            }
            return;
        }
        markTipSeen(`alias-reveal:${membership.id}`);
        try {
            sessionStorage.removeItem(keyOf(membership.id));
        } catch {
            // Nothing was kept.
        }
        const me = teams.find((t) => t.memberId === membership.id);
        launchConfetti({ colors: ['#ffffff', me?.color1, me?.color2].filter((c): c is string => Boolean(c)), duration: 1500 }).catch(() => {});
    }
    const others = teams.map((team) => ({ team, picks: aliases.filter((a) => a.pickedBy === team.memberId) })).filter((x) => x.team.memberId !== membership.id && x.picks.length > 0);

    return (
        <AliasNamesProvider value={names}>
            <main className="page al">
                {mine.length > 0 && (
                    <section className="tr-card">
                        <h1 className="tr-title">Meet your team</h1>
                        {!done && (
                            <div className="al-tap">
                                <p className="tr-meta">Tap a card to see who it is.</p>
                                <button type="button" className="dl-link" onClick={() => turn(mine.map((a) => a.id), true)}>
                                    Show all
                                </button>
                            </div>
                        )}
                        <ul className="al-cards">
                            {mine.map((a) => (
                                <li key={a.id}>
                                    {turned.has(a.id) ? (
                                        <button type="button" className="al-card al-card--open" style={{ '--at': Math.max(0, inTurn.indexOf(a.id)) } as CSSProperties} onClick={() => setSheet(a.gymnast)}>
                                            <SchoolLogo team={a.gymnast.team} size={40} />
                                            <strong>
                                                {a.gymnast.firstName} {a.gymnast.lastName}
                                            </strong>
                                            <small>{a.name}</small>
                                        </button>
                                    ) : (
                                        <button type="button" className="al-card" aria-label={`See who ${a.name} is`} onClick={() => turn([a.id])}>
                                            <span className="al-q" aria-hidden="true">
                                                ?
                                            </span>
                                            <strong>{a.name}</strong>
                                        </button>
                                    )}
                                </li>
                            ))}
                        </ul>
                        {done && (
                            <Link to={`/leagues/${membership.id}/lineups`} className="gds-button gds-button--primary">
                                Set your lineup
                            </Link>
                        )}
                    </section>
                )}
                {(done || mine.length === 0) && others.length > 0 && (
                    <details className="tr-card ld-fold al-teams" open={mine.length === 0}>
                        <summary>
                            <h2 className="tr-h2">{mine.length > 0 ? 'Everyone else’s teams' : 'Who everyone drafted'}</h2>
                        </summary>
                        {others.map(({ team, picks }) => (
                            <section key={team.memberId}>
                                <h3>
                                    <TeamBadge color1={team.color1} color2={team.color2} size="sm" />
                                    {team.teamName}
                                </h3>
                                {picks.map((a) => (
                                    <button key={a.id} type="button" className="al-row" onClick={() => setSheet(a.gymnast)}>
                                        <span className="al-name">{a.name}</span>
                                        <span className="al-who">
                                            <SchoolLogo team={a.gymnast.team} size={22} />
                                            <span>
                                                {a.gymnast.firstName} {a.gymnast.lastName}
                                            </span>
                                        </span>
                                    </button>
                                ))}
                            </section>
                        ))}
                    </details>
                )}
                <GymnastSheet gymnast={sheet} season={season} onClose={() => setSheet(null)} />
            </main>
        </AliasNamesProvider>
    );
}
