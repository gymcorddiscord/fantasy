import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { LoadingIndicator } from 'gymcord-design-system';
import { api, Gymnast, GYMNAST_SELECT, LeagueMembership, toGymnast } from '../lib/api';
import { supabase } from '../lib/supabase';
import { useSeason } from '../lib/SeasonContext';
import { formatLock, lockAt } from '../lib/season';
import { buildStandings, fetchLeagueTeams, fetchTeamWeeks, LeagueTeam, TeamWeek } from '../lib/standings';
import { Event, EVENT_LONG, EVENTS, fmtScore, ordinal } from '../lib/lineups';
import { WeekLineChart } from '../components/WeekLineChart';
import { SchoolLogo } from '../components/SchoolLogo';
import '../styles/analytics.css';

interface Contributor {
    gymnast: Gymnast;
    points: number;
    counted: number;
    dropped: number;
}

export function Analytics() {
    const { membershipId } = useParams<{ membershipId: string }>();
    const navigate = useNavigate();
    const season = useSeason();
    const [membership, setMembership] = useState<LeagueMembership | null>(null);
    const [teams, setTeams] = useState<LeagueTeam[]>([]);
    const [weeks, setWeeks] = useState<Map<number, Map<number, TeamWeek>>>(new Map());
    const [contributors, setContributors] = useState<Contributor[]>([]);
    const [bestPossible, setBestPossible] = useState<Map<number, number>>(new Map());
    const [loading, setLoading] = useState(true);

    const latestLocked = season.phase === 'preseason' ? 0 : season.phase === 'postseason' ? season.lastWeek : season.week - 1;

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
            setMembership(m);
            if (latestLocked < 1) {
                setLoading(false);
                return;
            }
            const [t, w, picks, roster] = await Promise.all([
                fetchLeagueTeams(m.leagueId),
                fetchTeamWeeks(m.leagueId, season.season),
                supabase
                    .from('team_week_event_results')
                    .select('gymnast_id, week_number, event, score, counted')
                    .eq('league_member_id', m.id)
                    .eq('season_year', season.season)
                    .lte('week_number', latestLocked),
                api.rosterForMember(m.id)
            ]);
            if (cancelled) return;
            setTeams(t);
            setWeeks(w);

            // Who scored the counted points.
            const agg = new Map<number, { points: number; counted: number; dropped: number }>();
            for (const r of picks.data ?? []) {
                if (r.score == null) continue;
                const a = agg.get(r.gymnast_id) ?? { points: 0, counted: 0, dropped: 0 };
                if (r.counted) {
                    a.points += Number(r.score);
                    a.counted += 1;
                } else a.dropped += 1;
                agg.set(r.gymnast_id, a);
            }
            const ids = Array.from(agg.keys());
            const gyms = new Map<number, Gymnast>(roster.map((r) => [r.gymnastId, r.gymnast]));
            const missing = ids.filter((id) => !gyms.has(id));
            if (missing.length > 0) {
                const { data } = await supabase.from('gymnasts').select(GYMNAST_SELECT).in('id', missing);
                for (const g of data ?? []) gyms.set((g as any).id, toGymnast(g));
            }
            setContributors(
                ids
                    .filter((id) => gyms.has(id))
                    .map((id) => ({ gymnast: gyms.get(id)!, ...agg.get(id)! }))
                    .sort((a, b) => b.points - a.points)
            );

            // Best lineup the current roster could have fielded each week.
            const rosterIds = roster.map((r) => r.gymnastId);
            if (rosterIds.length > 0) {
                const { data: sc } = await supabase
                    .from('gymnast_event_week_scores')
                    .select('gymnast_id, week_number, event, score')
                    .eq('season_year', season.season)
                    .lte('week_number', latestLocked)
                    .in('gymnast_id', rosterIds);
                const byWeekEvent = new Map<string, number[]>();
                for (const s of sc ?? []) {
                    const k = `${s.week_number}|${s.event}`;
                    byWeekEvent.set(k, [...(byWeekEvent.get(k) ?? []), Number(s.score)]);
                }
                const best = new Map<number, number>();
                for (const [k, arr] of byWeekEvent) {
                    const wk = Number(k.split('|')[0]);
                    const top = arr
                        .sort((a, b) => b - a)
                        .slice(0, m.league.countScore)
                        .reduce((x, y) => x + y, 0);
                    best.set(wk, (best.get(wk) ?? 0) + top);
                }
                if (!cancelled) setBestPossible(best);
            }
            if (!cancelled) setLoading(false);
        })();
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [membershipId, season.season, latestLocked]);

    const data = useMemo(() => {
        if (!membership || latestLocked < 1 || teams.length === 0) return null;
        const weekNums = Array.from({ length: latestLocked }, (_, i) => i + 1);
        const mine = weeks.get(membership.id) ?? new Map<number, TeamWeek>();
        const myWeekly = weekNums.map((w) => mine.get(w)?.total ?? 0);
        const leagueAvg = weekNums.map((w) => teams.reduce((s, t) => s + (weeks.get(t.memberId)?.get(w)?.total ?? 0), 0) / teams.length);
        const standings = buildStandings(teams, weeks, latestLocked);
        const me = standings.find((r) => r.team.memberId === membership.id) ?? standings[0];
        const bestIdx = myWeekly.indexOf(Math.max(...myWeekly));
        const byEvent = Object.fromEntries(
            EVENTS.map((e) => {
                const mineE = weekNums.reduce((s, w) => s + (mine.get(w)?.byEvent[e] ?? 0), 0);
                const avgE =
                    teams.reduce((s, t) => s + weekNums.reduce((x, w) => x + (weeks.get(t.memberId)?.get(w)?.byEvent[e] ?? 0), 0), 0) / teams.length;
                return [e, { mine: mineE, avg: avgE }];
            })
        ) as Record<Event, { mine: number; avg: number }>;
        const dropped = weekNums.reduce((s, w) => s + (mine.get(w)?.dropped ?? 0), 0);
        const eff = weekNums.map((w) => ({ w, actual: mine.get(w)?.total ?? 0, best: bestPossible.get(w) ?? 0 })).filter((x) => x.best > 0);
        const left = eff.reduce((s, x) => s + Math.max(0, x.best - x.actual), 0);
        return { weekNums, myWeekly, leagueAvg, me, bestIdx, byEvent, dropped, eff, left };
    }, [membership, teams, weeks, latestLocked, bestPossible]);

    if (loading || !membership) {
        return (
            <div className="full-page-loader">
                <LoadingIndicator />
            </div>
        );
    }

    if (latestLocked < 1 || !data) {
        return (
            <main className="page page--wide an">
                <h1 className="an-title">Analytics</h1>
                <section className="an-card an-empty">
                    <h2>Your numbers start after Week 1</h2>
                    <p>
                        Once Week 1 locks ({formatLock(lockAt(season.season, 1))}) and scores come in, this page tracks your weekly totals against the
                        league, which events carry your team, who scores your points, and how many points sat on your bench.
                    </p>
                    <Link className="an-cta" to={`/leagues/${membership.id}/lineups`}>
                        Set your lineup
                    </Link>
                </section>
            </main>
        );
    }

    const { weekNums, myWeekly, leagueAvg, me, bestIdx, byEvent, dropped, eff, left } = data;
    const avgWeek = myWeekly.reduce((a, b) => a + b, 0) / Math.max(1, weekNums.length);
    const effTotalBest = eff.reduce((s, x) => s + x.best, 0);
    const effPct = eff.length && effTotalBest > 0 ? (eff.reduce((s, x) => s + x.actual, 0) / effTotalBest) * 100 : null;
    const maxContribution = contributors[0]?.points || 1;

    return (
        <main className="page page--wide an">
            <header className="an-head">
                <h1 className="an-title">Analytics</h1>
                <p className="an-meta">
                    {membership.teamName} · through Week {latestLocked}
                </p>
            </header>

            <section className="an-tiles" aria-label="Season summary">
                <div className="an-tile">
                    <span className="an-tile__label">Place</span>
                    <span className="an-tile__value">{ordinal(me.rank)}</span>
                    <span className="an-tile__sub">of {teams.length}</span>
                </div>
                <div className="an-tile">
                    <span className="an-tile__label">Season total</span>
                    <span className="an-tile__value">{fmtScore(me.total)}</span>
                    <span className="an-tile__sub">{me.behind > 0 ? `${fmtScore(me.behind)} behind 1st` : 'leading the league'}</span>
                </div>
                <div className="an-tile">
                    <span className="an-tile__label">Average week</span>
                    <span className="an-tile__value">{fmtScore(avgWeek)}</span>
                    <span className="an-tile__sub">
                        best: Week {weekNums[bestIdx]}, {fmtScore(myWeekly[bestIdx])}
                    </span>
                </div>
                <div className="an-tile">
                    <span className="an-tile__label">Lineup efficiency</span>
                    <span className="an-tile__value">{effPct == null ? '—' : `${effPct.toFixed(1)}%`}</span>
                    <span className="an-tile__sub">{effPct == null ? 'needs scores' : `${fmtScore(left)} pts left on the bench`}</span>
                </div>
            </section>

            <section className="an-card">
                <h2 className="an-h2">Week by week</h2>
                <p className="an-sub">Your weekly total against the league average.</p>
                <WeekLineChart
                    weeks={weekNums}
                    series={[
                        { key: 'you', label: 'You', className: 'wlc-s1', values: myWeekly },
                        { key: 'avg', label: 'League avg', className: 'wlc-s2', values: leagueAvg }
                    ]}
                />
            </section>

            <div className="an-two">
                <section className="an-card">
                    <h2 className="an-h2">By event</h2>
                    <p className="an-sub">Season points per event, against the league average.</p>
                    <ul className="an-events">
                        {EVENTS.map((e) => {
                            const d = byEvent[e].mine - byEvent[e].avg;
                            return (
                                <li key={e}>
                                    <span className="an-events__name">{EVENT_LONG[e]}</span>
                                    <span className="an-events__val">{fmtScore(byEvent[e].mine)}</span>
                                    <span className={`an-delta an-delta--${d >= 0 ? 'up' : 'down'}`}>
                                        {d >= 0 ? '▲' : '▼'} {fmtScore(Math.abs(d))} vs avg
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                    <p className="an-fine">{fmtScore(dropped)} points came from gymnasts you had up whose scores were dropped.</p>
                </section>

                <section className="an-card">
                    <h2 className="an-h2">Who scores your points</h2>
                    <p className="an-sub">Counted points this season, by gymnast.</p>
                    {contributors.length === 0 ? (
                        <p className="an-fine">No counted scores yet.</p>
                    ) : (
                        <ol className="an-contrib">
                            {contributors.slice(0, 10).map((c) => (
                                <li key={c.gymnast.id}>
                                    <SchoolLogo team={c.gymnast.team} size={24} />
                                    <span className="an-contrib__name">
                                        <span className="an-contrib__who">
                                            {c.gymnast.firstName} {c.gymnast.lastName}
                                        </span>
                                        <span className="an-fine">
                                            counted {c.counted}×{c.dropped ? `, dropped ${c.dropped}×` : ''}
                                        </span>
                                    </span>
                                    <span className="an-contrib__bar" aria-hidden="true">
                                        <span style={{ width: `${(c.points / maxContribution) * 100}%` }} />
                                    </span>
                                    <span className="an-contrib__pts">{fmtScore(c.points)}</span>
                                </li>
                            ))}
                        </ol>
                    )}
                </section>
            </div>

            {eff.length > 0 && (
                <section className="an-card">
                    <h2 className="an-h2">Points left on the bench</h2>
                    <p className="an-sub">Your score each week against the best lineup your current roster could have set.</p>
                    <ul className="an-eff">
                        {eff.map((x) => {
                            const pct = (x.actual / x.best) * 100;
                            return (
                                <li key={x.w}>
                                    <span className="an-eff__wk">W{x.w}</span>
                                    <span className="an-eff__track" aria-hidden="true">
                                        <span className="an-eff__fill" style={{ width: `${Math.min(100, pct)}%` }} />
                                    </span>
                                    <span className="an-eff__num">
                                        {fmtScore(x.actual)} / {fmtScore(x.best)}
                                    </span>
                                    <span className="an-eff__pct">{pct >= 99.95 ? '100' : pct.toFixed(1)}%</span>
                                </li>
                            );
                        })}
                    </ul>
                    <p className="an-fine">Uses today's roster, so weeks before a roster move compare against gymnasts you have now.</p>
                </section>
            )}
        </main>
    );
}
