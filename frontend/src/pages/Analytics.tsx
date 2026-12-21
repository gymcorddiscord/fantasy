import { useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { LoadingIndicator, Text } from 'gymcord-design-system';
import { api, Gymnast, LeagueMembership } from '../lib/api';
import { CURRENT_WEEK, SEASON_YEAR, Event } from '../lib/lineups';
import { ANALYTICS_EVENTS, EVENT_LABEL, buildMockLeagueLeaders, buildMockRosterMetrics, buildMockStandings } from '../lib/mockSeasonData';

interface RosterRow {
    gymnastId: number;
    gymnast: Gymnast;
}

function trendDirection(scores: number[]): 'up' | 'down' | 'flat' {
    if (scores.length < 2) return 'flat';
    const diff = scores[scores.length - 1] - scores[scores.length - 2];
    if (diff > 0.03) return 'up';
    if (diff < -0.03) return 'down';
    return 'flat';
}

const TREND_ICON: Record<'up' | 'down' | 'flat', string> = { up: '↗', down: '↘', flat: '→' };

export function Analytics() {
    const { membershipId } = useParams<{ membershipId: string }>();
    const navigate = useNavigate();
    const [membership, setMembership] = useState<LeagueMembership | null>(null);
    const [memberCount, setMemberCount] = useState(0);
    const [roster, setRoster] = useState<RosterRow[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (!membershipId) return;
        let cancelled = false;
        (async () => {
            const m = await api.getMembershipById(Number(membershipId));
            if (cancelled) return;
            if (!m) {
                navigate('/home');
                return;
            }
            const [count, rosterRows] = await Promise.all([api.leagueMemberCount(m.leagueId), api.rosterForMember(m.id)]);
            if (cancelled) return;
            setMembership(m);
            setMemberCount(count);
            setRoster(rosterRows);
            setLoading(false);
        })();
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [membershipId]);

    const standings = useMemo(() => (membership ? buildMockStandings(membership, memberCount) : []), [membership, memberCount]);
    const leagueLeaders = useMemo(() => buildMockLeagueLeaders(), []);
    const rosterMetrics = useMemo(() => buildMockRosterMetrics(roster), [roster]);

    const apparatusAverages = useMemo(() => {
        const result: Partial<Record<Event, { average: number; trend: 'up' | 'down' | 'flat' }>> = {};
        for (const event of ANALYTICS_EVENTS) {
            const weekTotals = Array.from({ length: CURRENT_WEEK }, () => 0);
            const counts = Array.from({ length: CURRENT_WEEK }, () => 0);
            let sum = 0;
            let n = 0;
            for (const row of roster) {
                const metric = rosterMetrics[row.gymnastId]?.[event];
                if (!metric) continue;
                sum += metric.average;
                n++;
                metric.weekScores.forEach((s, i) => {
                    weekTotals[i] += s;
                    counts[i]++;
                });
            }
            if (n === 0) continue;
            const weeklyAverages = weekTotals.map((total, i) => (counts[i] > 0 ? total / counts[i] : 0)).filter((_, i) => counts[i] > 0);
            result[event] = { average: sum / n, trend: trendDirection(weeklyAverages) };
        }
        return result;
    }, [roster, rosterMetrics]);

    if (loading || !membership) {
        return (
            <div className="full-page-loader">
                <LoadingIndicator />
            </div>
        );
    }

    const yourStanding = standings.find((r) => r.isYou);
    const leagueAvgPerWeek = standings.length > 0 ? standings.reduce((sum, t) => sum + t.total, 0) / standings.length / CURRENT_WEEK : 0;
    const bestApparatus = (Object.entries(apparatusAverages) as [Event, { average: number; trend: 'up' | 'down' | 'flat' }][]).sort(
        (a, b) => b[1].average - a[1].average
    )[0];

    const trendValues = standings.flatMap((t) => t.weekScores);
    const trendMin = trendValues.length > 0 ? Math.min(...trendValues) * 0.97 : 0;
    const trendMax = trendValues.length > 0 ? Math.max(...trendValues) * 1.02 : 1;
    const barPct = (v: number) => Math.max(6, Math.min(100, ((v - trendMin) / (trendMax - trendMin)) * 100));
    const leagueAvgByWeek = Array.from({ length: CURRENT_WEEK }, (_, i) =>
        standings.length > 0 ? standings.reduce((sum, t) => sum + t.weekScores[i], 0) / standings.length : 0
    );

    return (
        <main className="page page--wide">
            <h1 className="page-title">{membership.league.name} Analytics</h1>
            <p className="page-subtitle">
                A look at how {membership.teamName} stacks up through Week {CURRENT_WEEK} of the {SEASON_YEAR} season.
                Mock data for now — real analytics arrive once a full season of scores is in.
            </p>

            <div className="stat-tile-row">
                <div className="stat-tile">
                    <div className="stat-tile__value stat-figure">{yourStanding ? `#${yourStanding.rank}` : '—'}</div>
                    <div className="stat-tile__label">League Rank</div>
                </div>
                <div className="stat-tile">
                    <div className="stat-tile__value stat-figure">{leagueAvgPerWeek.toFixed(2)}</div>
                    <div className="stat-tile__label">League Avg / Week</div>
                </div>
                <div className="stat-tile">
                    <div className="stat-tile__value stat-figure">{bestApparatus ? EVENT_LABEL[bestApparatus[0]] : '—'}</div>
                    <div className="stat-tile__label">Your Best Apparatus</div>
                </div>
                <div className="stat-tile">
                    <div className="stat-tile__value stat-figure">{leagueLeaders[0]?.average.toFixed(3) ?? '—'}</div>
                    <div className="stat-tile__label">Top Score, {leagueLeaders[0]?.name ?? 'League'}</div>
                </div>
            </div>

            <div className="analytics-grid">
                <div className="card analytics-card">
                    <h3 className="analytics-card__title">Team Score Trend</h3>
                    <Text tone="secondary">Your weekly total vs. the league average, {SEASON_YEAR} season.</Text>
                    <div className="trend-chart">
                        {Array.from({ length: CURRENT_WEEK }, (_, i) => (
                            <div className="trend-chart__col" key={i}>
                                <div className="trend-chart__bars">
                                    <div
                                        className="trend-chart__bar trend-chart__bar--you"
                                        style={{ height: `${barPct(yourStanding?.weekScores[i] ?? 0)}%` }}
                                        title={`Week ${i + 1}: ${(yourStanding?.weekScores[i] ?? 0).toFixed(2)}`}
                                    />
                                    <div
                                        className="trend-chart__bar trend-chart__bar--league"
                                        style={{ height: `${barPct(leagueAvgByWeek[i])}%` }}
                                        title={`Week ${i + 1} league avg: ${leagueAvgByWeek[i].toFixed(2)}`}
                                    />
                                </div>
                                <div className="trend-chart__label">W{i + 1}</div>
                            </div>
                        ))}
                    </div>
                    <div className="trend-chart__legend">
                        <span className="trend-chart__legend-item">
                            <span className="trend-chart__swatch trend-chart__swatch--you" /> {membership.teamName}
                        </span>
                        <span className="trend-chart__legend-item">
                            <span className="trend-chart__swatch trend-chart__swatch--league" /> League Avg
                        </span>
                    </div>
                </div>

                <div className="card analytics-card">
                    <h3 className="analytics-card__title">Your Roster by Apparatus</h3>
                    <Text tone="secondary">Average score across your roster's gymnasts on each event.</Text>
                    {roster.length === 0 ? (
                        <Text tone="tertiary">Add gymnasts to your roster to see this breakdown.</Text>
                    ) : (
                        <div className="event-bar-list">
                            {ANALYTICS_EVENTS.map((event) => {
                                const stat = apparatusAverages[event];
                                return (
                                    <div className="event-bar-row" key={event}>
                                        <div className="event-bar-row__label">{EVENT_LABEL[event]}</div>
                                        <div className="event-bar-row__track">
                                            {stat ? (
                                                <div
                                                    className="apparatus-bar-fill"
                                                    style={{ width: `${Math.max(4, Math.min(100, ((stat.average - 9) / 1) * 100))}%` }}
                                                />
                                            ) : (
                                                <span className="event-bar-row__no-data">No one on this event</span>
                                            )}
                                        </div>
                                        <div className="event-bar-row__value">
                                            {stat ? (
                                                <>
                                                    <span className={`event-bar-row__trend event-bar-row__trend--${stat.trend}`}>
                                                        {TREND_ICON[stat.trend]}
                                                    </span>
                                                    {stat.average.toFixed(3)}
                                                </>
                                            ) : (
                                                '—'
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                <div className="card analytics-card analytics-card--wide">
                    <h3 className="analytics-card__title">League Leaders</h3>
                    <Text tone="secondary">Top averages across the league so far this season.</Text>
                    <div className="roster-table-wrap">
                        <table className="roster-table leaderboard-table">
                            <thead>
                                <tr>
                                    <th>Rank</th>
                                    <th>Gymnast</th>
                                    <th>School</th>
                                    <th>Best Event</th>
                                    <th>Average</th>
                                </tr>
                            </thead>
                            <tbody>
                                {leagueLeaders.map((leader, i) => (
                                    <tr key={`${leader.name}-${i}`}>
                                        <td className="stat-figure leaderboard-table__rank-plain">#{i + 1}</td>
                                        <td>{leader.name}</td>
                                        <td>{leader.school}</td>
                                        <td>{EVENT_LABEL[leader.bestEvent]}</td>
                                        <td className="stat-figure leaderboard-table__score">{leader.average.toFixed(3)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </main>
    );
}
