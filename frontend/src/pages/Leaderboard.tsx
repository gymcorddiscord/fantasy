import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { LoadingIndicator, TrophyIcon } from 'gymcord-design-system';
import { api, LeagueMembership } from '../lib/api';
import { draftWhen, isPreDraft } from '../lib/predraft';
import { useSeason } from '../lib/SeasonContext';
import { formatCountdown, formatLock, lockAt, weekRangeLabel, weekStatus } from '../lib/season';
import { buildStandings, fetchLeagueTeams, fetchTeamWeeks, LeagueTeam, TeamWeek } from '../lib/standings';
import { EVENT_SHORT, EVENTS, fmtScore, ordinal } from '../lib/lineups';
import { TeamBadge } from '../components/TeamBadge';
import { MOBILE_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import '../styles/leaderboard.css';
import { BoardView, PairsTop, PairsList, SidesList, VersusScore, ViewToggle, YourPlaces } from '../components/GroupBoard';
import { formatName, groupLabel, groupStandings, leagueGroups, weeksWon } from '../lib/groups';
import { useInactiveTeams } from '../lib/inactiveTeams';
import { TRADE_CHOICE_LABEL, tradeChoice } from '../lib/trades';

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
    const [view, setView] = useState<BoardView>('groups');
    const inactive = useInactiveTeams(membership);
    const removed = (memberId: number) => Boolean(inactive.of(memberId)?.removed);

    // Newest week that has locked: standings only exist for locked weeks.
    const latestLocked = season.phase === 'preseason' ? 0 : season.phase === 'postseason' ? season.lastWeek : season.week - 1;
    const requested = Number(params.get('week'));
    const hasRequest = params.get('week') !== null && Number.isFinite(requested) && requested >= 1;
    const week = hasRequest ? Math.min(requested, latestLocked) : latestLocked;
    const status = week >= 1 ? weekStatus(season.season, week, season.now) : 'open';

    useEffect(() => {
        if (!membershipId) return;
        let cancelled = false;
        setLoading(true);
        (async () => {
            try {
                const m = await api.getMembershipById(Number(membershipId));
                if (cancelled) return;
                if (!m) {
                    navigate('/home');
                    return;
                }
                const [t, w] = await Promise.all([fetchLeagueTeams(m.leagueId), fetchTeamWeeks(m.leagueId, season.season)]);
                if (cancelled) return;
                setMembership(m);
                setTeams(t);
                setWeeks(w);
                setError(null);
            } catch (e) {
                if (!cancelled) setError("Couldn't load the standings. Check your connection and try again.");
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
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
    const standings = useMemo(() => (week >= 1 ? buildStandings(teams, weeks, week, { firstWeek, practiceAndDrop, live: status === 'live' }) : []), [teams, weeks, week, firstWeek, practiceAndDrop, status]);

    if (loading || !membership) {
        return (
            <div className="full-page-loader">
                {error ? <p className="lb-error">{error}</p> : <LoadingIndicator />}
            </div>
        );
    }

    const league = membership.league;
    const configLine = `${league.rosterSize} gymnasts · ${league.upCount} up · ${league.countScore} count`;
    const tradeLine = TRADE_CHOICE_LABEL[tradeChoice(league)];
    const viewTeamHref = (memberId: number) =>
        memberId === membership.id ? `/leagues/${membership.id}/lineups/${week}` : `/leagues/${membership.id}/lineups/${week}?team=${memberId}`;

    if (week < 1) {
        return (
            <PreseasonBoard
                membership={membership}
                teams={teams}
                configLine={configLine}
                tradeLine={tradeLine}
                lock={lockAt(season.season, 1)}
                now={season.now}
            />
        );
    }

    const seasonOver = season.phase === 'postseason' && week === season.lastWeek;
    const champion = seasonOver ? standings.find((r) => r.rank === 1) ?? null : null;
    const you = standings.find((r) => r.team.memberId === membership.id) ?? null;
    const topWeek = [...standings].filter((r) => (r.week?.total ?? 0) > 0).sort((a, b) => a.weekRank - b.weekRank)[0] ?? null;
    const anyScores = standings.some((r) => (r.week?.scored ?? 0) > 0);
    const practice = practiceAndDrop && week === firstWeek;
    const second = standings.find((r) => r.rank > 1) ?? null;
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
        <main className="page page--wide lb">
            <header className="lb-head">
                <div>
                    <h1 className="lb-title">{league.name}</h1>
                    <p className="lb-meta">
                        {g.format !== 'solo' && (
                            <>
                                <span>{formatName(g.format)}</span>
                                <span aria-hidden="true">·</span>
                            </>
                        )}
                        <span>{configLine}</span>
                        <span aria-hidden="true">·</span>
                        <span>{tradeLine}</span>
                        <span aria-hidden="true">·</span>
                        <span>{teams.length} teams</span>
                    </p>
                </div>
                {!isMobile && <WeekStepper membershipId={membership.id} week={week} latestLocked={latestLocked} />}
            </header>

            <section className={`lb-board${grouped && g.format === 'versus' ? ' lb-board--versus' : ''}`} aria-label={`Week ${week} summary`}>
                <div className="lb-board__week">
                    <span className={`lb-status lb-status--${status}`}>
                        {status === 'live' ? (
                            <>
                                <span className="lb-status__dot" aria-hidden="true" /> Live
                            </>
                        ) : (
                            'Final'
                        )}
                    </span>
                    <span className="lb-board__label">{seasonOver ? 'Final standings' : `Week ${week}`}</span>
                    <span className="lb-board__range">{weekRangeLabel(season.season, week)}</span>
                    {status === 'live' && <span className="lb-board__hint">Totals change as scores come in.</span>}
                </div>
                {grouped && g.format === 'versus' && <VersusScore rows={gRows} mine={myGroup?.group.id ?? null} week={week} wins={wins} state={seasonOver ? 'over' : live ? 'live' : 'final'} practice={practice} />}
                {g.format === 'duel' && myGroup && (
                    <div className="lb-board__you">
                        <div className="lb-board__stat"><span className="lb-board__big">{ordinal(myGroup.rank)}</span><span className="lb-board__cap">{practice ? 'your pair, in practice' : 'your pair'}</span></div>
                    </div>
                )}
                {!grouped && you && (
                    <div className="lb-board__you">
                        <div className="lb-board__stat">
                            <span className="lb-board__big">{ordinal(you.rank)}</span>
                            <span className="lb-board__cap">{practice ? 'in practice' : 'your place'}</span>
                        </div>
                        <div className="lb-board__stat">
                            <span className="lb-board__big">{fmtScore(practice ? you.week?.total ?? 0 : you.total)}</span>
                            <span className="lb-board__cap">{practice ? 'practice score' : 'season total'}</span>
                        </div>
                        {!practice && <div className="lb-board__stat">
                            <span className="lb-board__big lb-board__big--sm">
                                {you.rank === 1 && second
                                    ? `+${fmtScore(you.total - second.total)}`
                                    : you.behind > 0
                                      ? `−${fmtScore(you.behind)}`
                                      : '—'}
                            </span>
                            <span className="lb-board__cap">{you.rank === 1 ? 'lead' : 'behind 1st'}</span>
                        </div>}
                    </div>
                )}
                {!grouped && champion && champion.total > 0 && (
                    <div className="lb-board__top">
                        <TrophyIcon size={18} />
                        <span>
                            <strong>{champion.team.memberId === membership.id ? 'You' : champion.team.teamName}</strong> won the {season.season} season with{' '}
                            <span className="lb-num">{fmtScore(champion.total)}</span>
                        </span>
                    </div>
                )}
                {grouped && g.format === 'duel' && <PairsTop live={live} rows={gRows} week={week} season={seasonOver ? season.season : null} />}
                {!grouped && !champion && topWeek && (
                    <div className="lb-board__top">
                        <TrophyIcon size={18} />
                        <span>
                            <strong>{topWeek.team.teamName}</strong> {status === 'live' ? 'leads' : 'won'} Week {week} with{' '}
                            <span className="lb-num">{fmtScore(topWeek.week!.total)}</span>
                        </span>
                    </div>
                )}
            </section>

            {!anyScores && (
                <p className="lb-note">
                    {status === 'live'
                        ? `Week ${week} is locked. Scores show up here after meets finish.`
                        : `No scores were recorded for Week ${week}.`}
                </p>
            )}

            {practice && <p className="lb-note">Week {week} is practice. These scores don’t count toward the season total, which starts with Week {week + 1}.</p>}

            {grouped && (
                <div className="gr-bar">
                    <ViewToggle value={view} onChange={setView} options={[['groups', g.format === 'versus' ? 'Sides' : 'Pairs'], ['all', 'Individual']]} />
                    {you && myGroup && !practice && g.format === 'versus' && <YourPlaces row={you} side={{ place: myGroup.members.indexOf(you) + 1, name: myGroup.group.name }} />}
                    {you && !practice && g.format === 'duel' && <p className="gr-places">On your own, you’re <strong>{ordinal(you.rank)}</strong> of {teams.length}.</p>}
                </div>
            )}
            {isMobile && <p className="lb-hint">Tap a team to see its lineup.</p>}
            {grouped && view === 'groups' ? (
                <>
                    {g.format === 'versus' ? (
                        <SidesList rows={gRows} me={membership.id} week={week} href={viewTeamHref} removed={removed} />
                    ) : (
                        <PairsList
                            rows={gRows}
                            me={membership.id}
                            week={week}
                            href={viewTeamHref}
                            removed={removed}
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
                        <li key={row.team.memberId}>
                            <Link to={viewTeamHref(row.team.memberId)} className={`lb-card${row.team.memberId === membership.id ? ' lb-card--you' : ''}`}>
                                <RankMark rank={row.rank} />
                                <span className="lb-card__team">
                                    <span className="lb-card__name">
                                        <TeamBadge color1={row.team.color1} color2={row.team.color2} size="sm" />
                                        <span className="lb-ellipsis">{row.team.teamName}</span>
                                        {removed(row.team.memberId) && <span className="lb-you">Removed</span>}
                                    </span>
                                    {grouped && <span className="lb-card__sub">{row.team.ownerName} · {groupName(row.team.memberId)}</span>}
                                    <span className="lb-card__sub">
                                        {!grouped && `${row.team.ownerName} · `}Week {week} <span className="lb-num">{row.week ? fmtScore(row.week.total) : '0.000'}</span>
                                    </span>
                                    {row.droppedWeek !== null && <span className="lb-card__sub">Drops Week {row.droppedWeek}</span>}
                                </span>
                                <span className="lb-card__right">
                                    <span className="lb-num lb-card__total">{fmtScore(row.total)}</span>
                                    <Movement by={row.prevRank === null ? 0 : row.movement} />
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
                                <th className="lb-col-num lb-col-total">Total</th>
                                <th className="lb-col-move">Change</th>
                                <th className="lb-col-view">
                                    <span className="sr-only">View team</span>
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {standings.map((row) => {
                                const mine = row.team.memberId === membership.id;
                                return (
                                    <tr key={row.team.memberId} className={mine ? 'lb-row--you' : undefined}>
                                        <td className="lb-col-rank">
                                            <RankMark rank={row.rank} />
                                        </td>
                                        <td className="lb-col-team">
                                            <span className="lb-team">
                                                <TeamBadge color1={row.team.color1} color2={row.team.color2} size="sm" />
                                                <span className="lb-team__text">
                                                    <span className="lb-team__name">
                                                        {row.team.teamName}
                                                        {mine && <span className="lb-you">You</span>}
                                                        {removed(row.team.memberId) && <span className="lb-you">Removed</span>}
                                                    </span>
                                                    <span className="lb-team__owner">
                                                        {row.team.ownerName}{grouped && ` · ${groupName(row.team.memberId)}`}
                                                        {row.weeklyWins > 0 && ` · ${row.weeklyWins} weekly win${row.weeklyWins === 1 ? '' : 's'}`}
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
                                            {row.weekRank === 1 && (row.week?.total ?? 0) > 0 && (
                                                <span className="lb-weekwin" title={`Top score of Week ${week}`}>
                                                    <TrophyIcon size={13} />
                                                </span>
                                            )}
                                        </td>
                                        <td className="lb-col-num lb-col-total lb-num">{fmtScore(row.total)}</td>
                                        <td className="lb-col-move">
                                            <Movement by={row.prevRank === null ? 0 : row.movement} />
                                        </td>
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
            <p className="lb-foot">If teams tie, the one with more weekly wins ranks higher, then the one with the better score in the latest week.</p>
        </main>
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

function WeekStepper({ membershipId, week, latestLocked }: { membershipId: number; week: number; latestLocked: number }) {
    const base = `/leagues/${membershipId}/leaderboard?week=`;
    return (
        <nav className="lb-stepper" aria-label="Choose week">
            {week > 1 ? (
                <Link to={base + (week - 1)} className="lb-stepper__btn" aria-label={`Week ${week - 1}`}>
                    ‹
                </Link>
            ) : (
                <span className="lb-stepper__btn lb-stepper__btn--off" aria-hidden="true">
                    ‹
                </span>
            )}
            <span className="lb-stepper__label">Through Week {week}</span>
            {week < latestLocked ? (
                <Link to={base + (week + 1)} className="lb-stepper__btn" aria-label={`Week ${week + 1}`}>
                    ›
                </Link>
            ) : (
                <span className="lb-stepper__btn lb-stepper__btn--off" aria-hidden="true">
                    ›
                </span>
            )}
        </nav>
    );
}

function PreseasonBoard({
    membership,
    teams,
    configLine,
    tradeLine,
    lock,
    now
}: {
    membership: LeagueMembership;
    teams: LeagueTeam[];
    configLine: string;
    tradeLine: string;
    lock: Date;
    now: Date;
}) {
    const g = leagueGroups(membership.league, teams);
    return (
        <main className="page page--wide lb">
            <header className="lb-head">
                <div>
                    <h1 className="lb-title">{membership.league.name}</h1>
                    <p className="lb-meta">
                        {g.format !== 'solo' && (
                            <>
                                <span>{formatName(g.format)}</span>
                                <span aria-hidden="true">·</span>
                            </>
                        )}
                        <span>{configLine}</span>
                        <span aria-hidden="true">·</span>
                        <span>{tradeLine}</span>
                    </p>
                </div>
            </header>
            <section className="lb-board lb-board--pre">
                <div className="lb-board__week">
                    <span className="lb-status lb-status--open">Preseason</span>
                    <span className="lb-board__label">Standings start after Week 1 locks</span>
                    <span className="lb-board__range">
                        {formatLock(lock)} · in {formatCountdown(lock.getTime() - now.getTime())}
                    </span>
                    {isPreDraft(membership.league) && <span className="lb-board__range">{draftWhen(membership.league, now)}</span>}
                </div>
                {!membership.isPlaying ? null : isPreDraft(membership.league) ? (
                    <Link to={`/leagues/${membership.id}`} className="lb-cta">
                        Go to my draft list
                    </Link>
                ) : (
                    <Link to={`/leagues/${membership.id}/lineups/1`} className="lb-cta">
                        Set your Week 1 lineup
                    </Link>
                )}
            </section>
            <h2 className="lb-subhead">
                {teams.length === 0 ? 'No teams have joined yet' : `${teams.length} team${teams.length === 1 ? '' : 's'} in the league`}
            </h2>
            <ul className="lb-pre-list">
                {teams.map((t) => (
                    <li key={t.memberId} className={t.memberId === membership.id ? 'lb-pre--you' : undefined}>
                        <TeamBadge color1={t.color1} color2={t.color2} size="sm" />
                        <span className="lb-team__text">
                            <span className="lb-team__name">
                                {t.teamName}
                                {t.memberId === membership.id && <span className="lb-you">You</span>}
                            </span>
                            <span className="lb-team__owner">
                                {t.ownerName}
                                {groupLabel(g, teams, t.memberId) && ` · ${groupLabel(g, teams, t.memberId)}`}
                            </span>
                        </span>
                    </li>
                ))}
            </ul>
        </main>
    );
}
