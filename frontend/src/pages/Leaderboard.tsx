import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { LoadingIndicator, RankTierBadge, type RankTier } from 'gymcord-design-system';
import { api, LeagueMembership } from '../lib/api';
import { CURRENT_WEEK, SEASON_YEAR } from '../lib/lineups';
import { buildMockStandings } from '../lib/mockSeasonData';
import { TeamBadge } from '../components/TeamBadge';

// Top 4 ranks get a tier badge instead of a plain number — prismatic for
// first place is a deliberate step up from gold, matching the tier's
// "above gold" position in the design system's own badge scale.
const RANK_TIERS: RankTier[] = ['prismatic', 'gold', 'silver', 'bronze'];

export function Leaderboard() {
    const { membershipId } = useParams<{ membershipId: string }>();
    const navigate = useNavigate();
    const [membership, setMembership] = useState<LeagueMembership | null>(null);
    const [memberCount, setMemberCount] = useState(0);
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
            const count = await api.leagueMemberCount(m.leagueId);
            if (cancelled) return;
            setMembership(m);
            setMemberCount(count);
            setLoading(false);
        })();
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [membershipId]);

    if (loading || !membership) {
        return (
            <div className="full-page-loader">
                <LoadingIndicator />
            </div>
        );
    }

    const standings = buildMockStandings(membership, memberCount);
    const yourRow = standings.find((r) => r.isYou)!;

    return (
        <main className="page page--wide">
            <h1 className="page-title">{membership.league.name} Leaderboard</h1>
            <p className="page-subtitle">
                Standings through Week {CURRENT_WEEK} of the {SEASON_YEAR} season. Mock data for now — real standings
                go live once every team's weekly totals are tracked.
            </p>

            <div className="stat-tile-row">
                <div className="stat-tile">
                    <div className="stat-tile__value stat-figure">#{yourRow.rank}</div>
                    <div className="stat-tile__label">Your Rank</div>
                </div>
                <div className="stat-tile">
                    <div className="stat-tile__value stat-figure">{yourRow.total.toFixed(2)}</div>
                    <div className="stat-tile__label">Your Total</div>
                </div>
                <div className="stat-tile">
                    <div className="stat-tile__value stat-figure">{standings.length}</div>
                    <div className="stat-tile__label">Teams</div>
                </div>
                <div className="stat-tile">
                    <div className="stat-tile__value stat-figure">Wk {CURRENT_WEEK}</div>
                    <div className="stat-tile__label">Current Week</div>
                </div>
            </div>

            <div className="roster-table-wrap">
                <table className="roster-table leaderboard-table">
                    <thead>
                        <tr>
                            <th>Rank</th>
                            <th>Team</th>
                            {Array.from({ length: CURRENT_WEEK }, (_, i) => (
                                <th key={i}>W{i + 1}</th>
                            ))}
                            <th>Total</th>
                            <th>Move</th>
                        </tr>
                    </thead>
                    <tbody>
                        {standings.map((row) => (
                            <tr key={row.key} className={row.isYou ? 'leaderboard-table__row--you' : undefined}>
                                <td>
                                    {row.rank <= 4 ? (
                                        <RankTierBadge tier={RANK_TIERS[row.rank - 1]} label={`#${row.rank}`} />
                                    ) : (
                                        <span className="leaderboard-table__rank-plain stat-figure">#{row.rank}</span>
                                    )}
                                </td>
                                <td>
                                    <span className="leaderboard-table__team">
                                        <TeamBadge color1={row.color1} color2={row.color2} teamName={row.teamName} size="sm" />
                                        {row.isYou && <span className="leaderboard-table__you-tag">You</span>}
                                    </span>
                                </td>
                                {row.weekScores.map((score, i) => (
                                    <td key={i} className="stat-figure leaderboard-table__score">
                                        {score.toFixed(2)}
                                    </td>
                                ))}
                                <td className="stat-figure leaderboard-table__total">{row.total.toFixed(2)}</td>
                                <td>
                                    {row.rankDelta === 0 ? (
                                        <span className="leaderboard-table__delta leaderboard-table__delta--flat">—</span>
                                    ) : row.rankDelta > 0 ? (
                                        <span className="leaderboard-table__delta leaderboard-table__delta--up">▲ {row.rankDelta}</span>
                                    ) : (
                                        <span className="leaderboard-table__delta leaderboard-table__delta--down">▼ {Math.abs(row.rankDelta)}</span>
                                    )}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </main>
    );
}
