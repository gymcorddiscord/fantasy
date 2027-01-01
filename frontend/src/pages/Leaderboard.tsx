import { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CloseIcon, LoadingIndicator, TrophyIcon } from 'gymcord-design-system';
import { oneOf, useKept } from '../lib/kept';
import { api, LeagueMembership } from '../lib/api';
import { isPreDraft } from '../lib/predraft';
import { markTipSeen, tipSeen } from '../lib/seenTips';
import { useLoad } from '../lib/refresh';
import { useGlideOnce } from '../lib/motion';
import { useSeason } from '../lib/SeasonContext';
import { weekScored, weekStatus } from '../lib/season';
import { anyScored, buildStandings, fetchLeagueTeams, fetchTeamWeeks, LeagueTeam, TeamWeek } from '../lib/standings';
import { EVENT_SHORT, EVENTS, fmtScore, ordinal } from '../lib/lineups';
import { PreseasonCard } from '../components/PreseasonCard';
import { TeamBadge } from '../components/TeamBadge';
import { MOBILE_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import '../styles/leaderboard.css';
import { BoardView, PairsChampion, PairsList, SidesList, VersusScore, ViewToggle } from '../components/GroupBoard';
import { groupLabel, groupStandings, leagueGroups, weeksWon } from '../lib/groups';
import { useInactiveTeams } from '../lib/inactiveTeams';
import { useLineupsMissing } from '../lib/lineupsMissing';
import { LineupsMissingNote, NoLineupMark } from '../components/LineupsMissing';

/** Every whole number from a to b. Empty when b is smaller. */
const range = (a: number, b: number) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);

export function Leaderboard() {
    const { membershipId } = useParams<{ membershipId: string }>();
    const [params] = useSearchParams();
    const navigate = useNavigate();
    const season = useSeason();
    const isMobile = useMediaQuery(MOBILE_QUERY);
    const [membership, setMembership] = useState<LeagueMembership | null>(null);
    const [teams, setTeams] = useState<LeagueTeam[]>([]);
    const [weeks, setWeeks] = useState<Map<number, Map<number, TeamWeek>>>(new Map());
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const g = useMemo(() => leagueGroups(membership?.league, teams), [membership, teams]);
    const [view, setView] = useKept<BoardView>('view', 'groups', oneOf('groups', 'all'));
    const inactive = useInactiveTeams(membership);
    const removed = (memberId: number) => Boolean(inactive.of(memberId)?.removed);

    const missing = useLineupsMissing(season.phase === 'postseason' ? undefined : membership?.leagueId, season.week);
    const missingNote = membership && <LineupsMissingNote count={missing.size} mine={missing.has(membership.id)} week={season.week} lock={season.lockAt} me={membership.id} />;

    // Newest week that has locked: standings only exist for locked weeks.
    const latestLocked = season.phase === 'preseason' ? 0 : season.phase === 'postseason' ? season.lastWeek : season.week - 1;
    const requested = Number(params.get('week'));
    const hasRequest = params.get('week') !== null && Number.isFinite(requested) && requested >= 1;
    const week = hasRequest ? Math.min(requested, latestLocked) : latestLocked;
    const status = week >= 1 ? weekStatus(season.season, week, season.now) : 'open';

    useLoad(async (run) => {
        if (!membershipId) return;
        if (!run.refresh) setLoading(true);
        try {
            const m = await api.getMembershipById(Number(membershipId));
            if (run.stale) return;
            if (!m) {
                navigate('/home');
                return;
            }
            const [t, w] = await Promise.all([fetchLeagueTeams(m.leagueId), fetchTeamWeeks(m.leagueId, season.season)]);
            if (run.stale) return;
            setMembership(m);
            setTeams(t);
            setWeeks(w);
            setError(null);
        } catch (e) {
            if (run.refresh) throw e;
            if (!run.stale) setError("Couldn't load the standings. Check your connection and try again.");
        } finally {
            if (!run.stale) setLoading(false);
        }
    }, [membershipId, season.season]);

    // While a week is live, scores land in batches through the weekend — refresh every 2 minutes.
    useEffect(() => {
        if (status !== 'live' || !membership) return;
        const id = window.setInterval(() => {
            fetchTeamWeeks(membership.leagueId, season.season).then(setWeeks).catch(() => {});
        }, 120000);
        return () => window.clearInterval(id);
    }, [status, membership, season.season]);

    const practiceAndDrop = membership?.league.practiceAndDrop ?? true;
    const firstWeek = membership?.league.firstWeek ?? 1;
    const practice = practiceAndDrop && week === firstWeek;
    const standings = useMemo(() => {
        const rows = week >= 1 ? buildStandings(teams, weeks, week, { firstWeek, practiceAndDrop, live: status === 'live' }) : [];
        // Nothing counts toward the season yet, so the practice week shows its own scores instead of a list of zeros.
        return practice && g.format !== 'duel' ? rows.map((r) => ({ ...r, total: r.week?.total ?? 0 })) : rows;
    }, [teams, weeks, week, firstWeek, practiceAndDrop, status, practice, g.format]);

    // The first look after a week's scores are in: teams glide from last week's places to this week's.
    const board = useRef<HTMLElement>(null);
    useGlideOnce(board, `standings:${Number(membershipId)}-${week}`, !loading && membership !== null && week >= 1 && week === latestLocked && weekScored(season.season, week, season.now));

    if (loading || !membership) {
        return (
            <div className="full-page-loader">
                {error ? <p className="lb-error">{error}</p> : <LoadingIndicator />}
            </div>
        );
    }

    const league = membership.league;
    const viewTeamHref = (memberId: number) =>
        memberId === membership.id ? `/leagues/${membership.id}/lineups/${week}` : `/leagues/${membership.id}/lineups/${week}?team=${memberId}`;

    // Week 1 can be locked for hours before its first meet has scores. Until then there are no standings.
    if (week < 1 || (latestLocked === 1 && !anyScored(weeks))) {
        return (
            <PreseasonBoard
                membership={membership}
                teams={teams}
                practice={practiceAndDrop}
                missing={missing}
                note={missingNote}
            />
        );
    }

    const seasonOver = season.phase === 'postseason' && week === season.lastWeek;
    const champion = seasonOver ? standings.find((r) => r.rank === 1) ?? null : null;
    const anyScores = standings.some((r) => (r.week?.scored ?? 0) > 0);
    // A league with a format but nobody in a side or pair yet shows the usual board.
    const grouped = Object.keys(g.of).length > 0;
    const live = status === 'live';
    const gRows = grouped ? groupStandings(g, standings, week > firstWeek ? buildStandings(teams, weeks, week - 1, { firstWeek, practiceAndDrop, live: false }) : [], practice) : [];
    const myGroup = gRows.find((r) => r.group.id === g.of[membership.id]);
    const firstCounted = firstWeek + (practiceAndDrop ? 1 : 0);
    const wins = grouped && g.format === 'versus' ? weeksWon(g, teams, weeks, range(firstCounted, live ? week - 1 : week)) : new Map<number, number>();
    /** A team's side or partner, after its owner's name. */
    const groupName = (id: number) => groupLabel(g, teams, id) ?? (g.format === 'versus' ? 'no side' : 'no partner');

    return (
        <main className="page page--wide lb" ref={board}>
            <h1 className="sr-only">Leaderboard, {league.name}</h1>
            {practice && <PracticeNote week={week} />}

            {/* The two sides' score. Everyone else has it all in the list, and the week is in the header. */}
            {grouped && g.format === 'versus' && (
                <section className="lb-board" aria-label={seasonOver ? 'Final score' : `Score through Week ${week}`}>
                    <VersusScore rows={gRows} mine={myGroup?.group.id ?? null} week={week} wins={wins} state={seasonOver ? 'over' : live ? 'live' : 'final'} practice={practice} />
                </section>
            )}
            {grouped && g.format === 'duel' && seasonOver && <PairsChampion rows={gRows} season={season.season} />}
            {!grouped && champion && champion.total > 0 && (
                <p className="lb-champion">
                    <TrophyIcon size={18} />
                    <span>
                        <strong>{champion.team.memberId === membership.id ? 'You' : champion.team.teamName}</strong> won the {season.season} season with{' '}
                        <span className="lb-num">{fmtScore(champion.total)}</span>
                    </span>
                </p>
            )}

            {!anyScores && (
                <p className="lb-note">
                    {status === 'live'
                        ? `Week ${week} is locked. Scores show up here after meets finish.`
                        : `No scores were recorded for Week ${week}.`}
                </p>
            )}

            {grouped && <ViewToggle value={view} onChange={setView} options={[['groups', g.format === 'versus' ? 'Sides' : 'Pairs'], ['all', 'Individual']]} />}
            {missingNote}
            {isMobile && <TeamHint />}
            {grouped && view === 'groups' ? (
                <>
                    {g.format === 'versus' ? (
                        <SidesList rows={gRows} me={membership.id} week={week} practice={practice} href={viewTeamHref} removed={removed} missing={missing} />
                    ) : (
                        <PairsList
                            rows={gRows}
                            me={membership.id}
                            week={week}
                            href={viewTeamHref}
                            removed={removed}
                            missing={missing}
                            mark={(rank) => <RankMark rank={rank} />}
                            move={(r) => <Movement by={r.movement} />}
                        />
                    )}
                    {g.alone.length > 0 && (
                        <p className="lb-foot">
                            {g.format === 'versus' ? 'Not on a side: ' : 'No partner: '}
                            {g.alone.map((t) => t.teamName).join(', ')}. {g.alone.length === 1 ? 'It’s' : 'They’re'} on the Individual list.
                        </p>
                    )}
                </>
            ) : isMobile ? (
                <ol className="lb-list">
                    {standings.map((row) => (
                        <li key={row.team.memberId} data-from={practice ? row.rank : row.rank + row.movement}>
                            <Link to={viewTeamHref(row.team.memberId)} className={`lb-card${row.team.memberId === membership.id ? ' lb-card--you' : ''}`}>
                                <RankMark rank={row.rank} />
                                <span className="lb-card__team">
                                    <span className="lb-card__name">
                                        <TeamBadge color1={row.team.color1} color2={row.team.color2} size="sm" />
                                        <span className="lb-ellipsis">{row.team.teamName}<NoLineupMark show={missing.has(row.team.memberId)} you={row.team.memberId === membership.id} /></span>
                                    </span>
                                    {removed(row.team.memberId) && <span className="lb-you lb-card__gone">Removed</span>}
                                    {grouped && <span className="lb-card__sub">{row.team.ownerName} · {groupName(row.team.memberId)}</span>}
                                    <span className="lb-card__sub dotted">
                                        {!grouped && <span>{row.team.ownerName}</span>}
                                        {!practice && (
                                            <span className="keep">
                                                Week {week} <span className="lb-num">{row.week ? fmtScore(row.week.total) : '0.000'}</span>
                                            </span>
                                        )}
                                    </span>
                                    {row.droppedWeek !== null && <span className="lb-card__sub">Drops Week {row.droppedWeek}</span>}
                                </span>
                                <span className="lb-card__right">
                                    <span className="lb-num lb-card__total">{fmtScore(row.total)}</span>
                                    {!practice && <Movement by={row.prevRank === null ? 0 : row.movement} />}
                                </span>
                            </Link>
                        </li>
                    ))}
                </ol>
            ) : (
                <div className="lb-table-wrap">
                    <table className="lb-table">
                        <thead>
                            <tr>
                                <th className="lb-col-rank">Rank</th>
                                <th className="lb-col-team">Team</th>
                                {EVENTS.map((e) => (
                                    <th key={e} className="lb-col-evt" title={`Week ${week} ${e} total`}>
                                        {EVENT_SHORT[e]}
                                    </th>
                                ))}
                                <th className="lb-col-num">Week {week}</th>
                                {!practice && <th className="lb-col-num lb-col-total">Total</th>}
                                {!practice && <th className="lb-col-move">Change</th>}
                                <th className="lb-col-view">
                                    <span className="sr-only">View team</span>
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {standings.map((row) => {
                                const mine = row.team.memberId === membership.id;
                                return (
                                    <tr key={row.team.memberId} data-from={practice ? row.rank : row.rank + row.movement} className={mine ? 'lb-row--you' : undefined}>
                                        <td className="lb-col-rank">
                                            <RankMark rank={row.rank} />
                                        </td>
                                        <td className="lb-col-team">
                                            <span className="lb-team">
                                                <TeamBadge color1={row.team.color1} color2={row.team.color2} size="sm" />
                                                <span className="lb-team__text">
                                                    <span className="lb-team__name">
                                                        <span>{row.team.teamName}<NoLineupMark show={missing.has(row.team.memberId)} you={row.team.memberId === membership.id} /></span>
                                                        {mine && <span className="lb-you">You</span>}
                                                        {removed(row.team.memberId) && <span className="lb-you">Removed</span>}
                                                    </span>
                                                    <span className="lb-team__owner">
                                                        {row.team.ownerName}{grouped && ` · ${groupName(row.team.memberId)}`}
                                                        {row.weeklyWins > 0 && teams.length > 1 && ` · ${row.weeklyWins} weekly win${row.weeklyWins === 1 ? '' : 's'}`}
                                                        {row.droppedWeek !== null && ` · drops Week ${row.droppedWeek}`}
                                                    </span>
                                                </span>
                                            </span>
                                        </td>
                                        {EVENTS.map((e) => (
                                            <td key={e} className="lb-col-evt lb-num">
                                                {row.week && row.week.byEvent[e] > 0 ? fmtScore(row.week.byEvent[e]) : <span className="muted">—</span>}
                                            </td>
                                        ))}
                                        <td className="lb-col-num lb-num">
                                            {row.week ? fmtScore(row.week.total) : <span className="muted">0.000</span>}
                                            {row.weekRank === 1 && teams.length > 1 && (row.week?.total ?? 0) > 0 && (
                                                <span className="lb-weekwin" title={`Top score of Week ${week}`}>
                                                    <TrophyIcon size={13} />
                                                </span>
                                            )}
                                        </td>
                                        {!practice && <td className="lb-col-num lb-col-total lb-num">{fmtScore(row.total)}</td>}
                                        {!practice && (
                                            <td className="lb-col-move">
                                                <Movement by={row.prevRank === null ? 0 : row.movement} />
                                            </td>
                                        )}
                                        <td className="lb-col-view">
                                            <Link to={viewTeamHref(row.team.memberId)} className="lb-view">
                                                {mine ? 'Your lineup' : 'View lineup'}
                                            </Link>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
            {standings.some((r) => removed(r.team.memberId)) && (
                <p className="lb-foot">Removed teams had no lineup 3 weeks in a row, or the league host removed them. They keep the points they earned.</p>
            )}
            {grouped && <p className="lb-foot">{g.format === 'versus' ? 'A side’s score is its teams’ season totals added up.' : 'A pair’s score is both partners’ season totals added up.'}</p>}
            {practiceAndDrop && !practice && (
                <p className="lb-foot">
                    Totals leave out Week {firstWeek} (practice) and each team’s lowest week after that.
                    {week === firstWeek + 1 || (week === firstWeek + 2 && status === 'live')
                        ? ` Dropping starts when Week ${firstWeek + 2} ends.`
                        : status === 'live' && ` Week ${week} can be dropped once it ends.`}
                </p>
            )}
            {teams.length > 1 && <p className="lb-foot">If teams tie, the one with more weekly wins ranks higher, then the one with the better score in the latest week.</p>}
        </main>
    );
}

/** Phones only: the rows on a computer have their own "View lineup" link. Its X hides it for good, on every device. */
function TeamHint() {
    const [open, setOpen] = useState(() => !tipSeen('team-lineup-hint'));
    if (!open) return null;
    return (
        <div className="lb-hint">
            <p>Tap a team to see its lineup.</p>
            <button
                type="button"
                className="lb-hint__close"
                aria-label="Close this tip"
                onClick={() => {
                    markTipSeen('team-lineup-hint');
                    setOpen(false);
                }}
            >
                <CloseIcon />
            </button>
        </div>
    );
}

function RankMark({ rank }: { rank: number }) {
    return (
        <span className={`lb-rank${rank <= 3 ? ` lb-rank--${rank}` : ''}`} aria-label={`${ordinal(rank)} place`}>
            {rank}
        </span>
    );
}

function Movement({ by }: { by: number }) {
    if (by === 0) {
        return (
            <span className="lb-move lb-move--flat" aria-label="No change">
                –
            </span>
        );
    }
    const up = by > 0;
    return (
        <span className={`lb-move lb-move--${up ? 'up' : 'down'}`} aria-label={`${up ? 'Up' : 'Down'} ${Math.abs(by)} from last week`}>
            {up ? '▲' : '▼'} {Math.abs(by)}
        </span>
    );
}

/** Its X hides it for good, in every league. */
function PracticeNote({ week }: { week: number }) {
    const [open, setOpen] = useState(() => !tipSeen('practice-week'));
    if (!open) return null;
    return (
        <div className="lb-note lb-note--close">
            <p>Week {week} is practice. These scores don’t count toward the season total.</p>
            <button
                type="button"
                aria-label="Don’t show this again"
                onClick={() => {
                    markTipSeen('practice-week');
                    setOpen(false);
                }}
            >
                <CloseIcon />
            </button>
        </div>
    );
}

function PreseasonBoard({
    membership,
    teams,
    practice,
    missing,
    note
}: {
    membership: LeagueMembership;
    teams: LeagueTeam[];
    practice: boolean;
    missing: Set<number>;
    note: ReactNode;
}) {
    const g = leagueGroups(membership.league, teams);
    const drafted = !isPreDraft(membership.league);
    return (
        <main className="page page--wide lb">
            <h1 className="sr-only">Leaderboard</h1>
            <PreseasonCard membership={membership} title="Standings start when meet data comes in">
                {practice && 'Week 1 is practice. You’ll see its standings here, but they don’t count toward the season total.'}
            </PreseasonCard>
            {note}
            {g.format === 'versus' ? (
                <div className="pre-sides">
                    {g.groups.map((side) => (
                        <TeamsBefore key={side.id} name={side.name} teams={teams.filter((t) => g.of[t.memberId] === side.id)} me={membership.id} missing={missing} linked={drafted} />
                    ))}
                    {g.alone.length > 0 && <TeamsBefore name="No side yet" teams={g.alone} me={membership.id} missing={missing} linked={drafted} />}
                </div>
            ) : g.groups.length > 0 ? (
                <>
                    <section className="pre-side">
                        <h3>Pairs</h3>
                        <div className="pre-pairs">
                            {g.groups.map((pair) => (
                                <TeamsBefore key={pair.id} pair teams={teams.filter((t) => g.of[t.memberId] === pair.id)} me={membership.id} missing={missing} linked={drafted} />
                            ))}
                        </div>
                    </section>
                    {g.alone.length > 0 && <TeamsBefore name="No partner yet" wide teams={g.alone} me={membership.id} missing={missing} linked={drafted} />}
                </>
            ) : (
                teams.length > 0 && <TeamsBefore teams={teams} me={membership.id} missing={missing} linked={drafted} />
            )}
        </main>
    );
}

/** Teams before there are standings: the whole league, one side of it under its name, or one pair. */
function TeamsBefore({ name, pair, wide = !name && !pair, teams, me, missing, linked }: { name?: string; pair?: boolean; wide?: boolean; teams: LeagueTeam[]; me: number; missing: Set<number>; linked: boolean }) {
    const list = (
        <ul className={`pre-teams${wide ? ' pre-teams--wide' : ''}${pair && teams.some((t) => t.memberId === me) ? ' pre-teams--you' : ''}`} aria-label={pair ? `Pair: ${teams.map((t) => t.ownerName).join(' and ')}` : undefined}>
            {teams.map((t) => {
                const row = (
                    <>
                        <TeamBadge color1={t.color1} color2={t.color2} size="sm" />
                        <span className="lb-team__text">
                            <span className="lb-team__name">
                                <span>{t.teamName}<NoLineupMark show={missing.has(t.memberId)} you={t.memberId === me} /></span>
                            </span>
                            <span className="lb-team__owner">{t.ownerName}</span>
                        </span>
                        {t.memberId === me && <span className="lb-you">You</span>}
                    </>
                );
                const look = `pre-team${t.memberId === me ? ' pre-team--you' : ''}`;
                return (
                    <li key={t.memberId}>
                        {linked ? (
                            <Link className={look} to={`/leagues/${me}/lineups/1${t.memberId === me ? '' : `?team=${t.memberId}`}`}>
                                {row}
                                <span className="pre-team__go" aria-hidden="true">›</span>
                            </Link>
                        ) : (
                            <div className={look}>{row}</div>
                        )}
                    </li>
                );
            })}
        </ul>
    );
    if (!name) return list;
    return (
        <section className="pre-side">
            <h3>
                {name} <span>{teams.length} team{teams.length === 1 ? '' : 's'}</span>
            </h3>
            {teams.length > 0 && list}
        </section>
    );
}
