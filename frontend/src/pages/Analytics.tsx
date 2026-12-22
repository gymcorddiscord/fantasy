import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronDownIcon, LoadingIndicator } from 'gymcord-design-system';
import { api, Gymnast, GYMNAST_SELECT, LeagueMembership, toGymnast } from '../lib/api';
import { isPreDraft } from '../lib/predraft';
import { HostOnlyNotice } from '../components/HostOnlyNotice';
import { supabase } from '../lib/supabase';
import { useSeason } from '../lib/SeasonContext';
import { formatLock, lockAt, weekStatus } from '../lib/season';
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
    const [eventContrib, setEventContrib] = useState<Partial<Record<Event, { gymnast: Gymnast; points: number; counted: number }[]>>>({});
    const [openEvent, setOpenEvent] = useState<Event | null>(null);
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
            const perEvent = new Map<string, Map<number, { points: number; counted: number }>>();
            for (const r of picks.data ?? []) {
                if (r.score == null) continue;
                if (r.counted) {
                    const em = perEvent.get(r.event) ?? new Map<number, { points: number; counted: number }>();
                    const e = em.get(r.gymnast_id) ?? { points: 0, counted: 0 };
                    e.points += Number(r.score);
                    e.counted += 1;
                    em.set(r.gymnast_id, e);
                    perEvent.set(r.event, em);
                }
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

            setEventContrib(
                Object.fromEntries(
                    Array.from(perEvent.entries()).map(([ev, em]) => [
                        ev,
                        Array.from(em.entries())
                            .filter(([id]) => gyms.has(id))
                            .map(([id, v]) => ({ gymnast: gyms.get(id)!, ...v }))
                            .sort((a, b) => b.points - a.points)
                    ])
                )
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

    const latestLive = latestLocked >= 1 && weekStatus(season.season, latestLocked, season.now) === 'live';
    const data = useMemo(() => {
        if (!membership || latestLocked < 1 || teams.length === 0) return null;
        const weekNums = Array.from({ length: latestLocked }, (_, i) => i + 1);
        const mine = weeks.get(membership.id) ?? new Map<number, TeamWeek>();
        const myWeekly = weekNums.map((w) => mine.get(w)?.total ?? 0);
        const leagueAvg = weekNums.map((w) => teams.reduce((s, t) => s + (weeks.get(t.memberId)?.get(w)?.total ?? 0), 0) / teams.length);
        const standings = buildStandings(teams, weeks, latestLocked, {
            firstWeek: membership.league.firstWeek,
            practiceAndDrop: membership.league.practiceAndDrop,
            live: latestLive
        });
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
    }, [membership, teams, weeks, latestLocked, latestLive, bestPossible]);

    if (loading || !membership) {
        return (
            <div className="full-page-loader">
                <LoadingIndicator />
            </div>
        );
    }

    if (!membership.isPlaying) {
        return (
            <main className="page page--wide an">
                <h1 className="an-title">Analytics</h1>
                <HostOnlyNotice membership={membership} what="Analytics are about your own team, so there's nothing to show here." />
            </main>
        );
    }

    if (latestLocked < 1 || !data) {
        return (
            <main className="page page--wide an">
                <h1 className="an-title">Analytics</h1>
                <section className="an-card an-empty">
                    <h2>Your numbers start after Week 1</h2>
                    <p>
                        Week 1 locks {formatLock(lockAt(season.season, 1))}. Once scores come in, you'll see how you compare with the league each
                        week, who scores your points, and how many you left in the dungeon (good scores from gymnasts you didn't put up).
                    </p>
                    {isPreDraft(membership.league) ? (
                        <Link className="an-cta" to={`/leagues/${membership.id}`}>
                            Go to my draft list
                        </Link>
                    ) : (
                        <Link className="an-cta" to={`/leagues/${membership.id}/lineups`}>
                            Set your Week 1 lineup
                        </Link>
                    )}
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
                    {membership.teamName} · Weeks 1 to {latestLocked}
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
                    <span className="an-tile__sub">{me.behind > 0 ? `${fmtScore(me.behind)} behind 1st` : '1st place'}</span>
                </div>
                <div className="an-tile">
                    <span className="an-tile__label">Average week</span>
                    <span className="an-tile__value">{fmtScore(avgWeek)}</span>
                    <span className="an-tile__sub">
                        best: Week {weekNums[bestIdx]}, {fmtScore(myWeekly[bestIdx])}
                    </span>
                </div>
                <div className="an-tile">
                    <span className="an-tile__label">Best possible score reached</span>
                    <span className="an-tile__value">{effPct == null ? '—' : `${effPct.toFixed(1)}%`}</span>
                    <span className="an-tile__sub">{effPct == null ? 'no scores yet' : `${fmtScore(left)} points in the dungeon`}</span>
                </div>
            </section>
            {membership.league.practiceAndDrop && (
                <p className="an-fine">
                    Your season total leaves out Week {membership.league.firstWeek} (practice){me.droppedWeek !== null && ` and Week ${me.droppedWeek}, your lowest week`}. Everything else on this page
                    includes every week.
                </p>
            )}

            <section className="an-card">
                <h2 className="an-h2">Week by week</h2>
                <p className="an-sub">Your score compared with the league average.</p>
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
                    <p className="an-sub">Your points compared with the league average. Tap an event to see who scored them.</p>
                    <ul className="an-events">
                        {EVENTS.map((e) => {
                            const d = byEvent[e].mine - byEvent[e].avg;
                            const open = openEvent === e;
                            const who = eventContrib[e] ?? [];
                            return (
                                <li key={e} className={open ? 'is-open' : undefined}>
                                    <button
                                        type="button"
                                        className="an-events__row"
                                        aria-expanded={open}
                                        onClick={() => setOpenEvent(open ? null : e)}
                                    >
                                        <span className="an-events__name">{EVENT_LONG[e]}</span>
                                        <span className="an-events__val">{fmtScore(byEvent[e].mine)}</span>
                                        <span className={`an-delta an-delta--${d >= 0 ? 'up' : 'down'}`}>
                                            {fmtScore(Math.abs(d))} {d >= 0 ? 'above' : 'below'} average
                                        </span>
                                        <ChevronDownIcon size={14} className="an-events__caret" />
                                    </button>
                                    {open && (
                                        <ol className="an-events__who">
                                            {who.length === 0 ? (
                                                <li className="an-fine">No counted {EVENT_LONG[e].toLowerCase()} scores yet.</li>
                                            ) : (
                                                who.slice(0, 5).map((c) => (
                                                    <li key={c.gymnast.id}>
                                                        <SchoolLogo team={c.gymnast.team} size={20} />
                                                        <span className="an-events__who-name">
                                                            {c.gymnast.firstName} {c.gymnast.lastName}
                                                            <span className="an-fine"> · {c.counted} score{c.counted === 1 ? '' : 's'}</span>
                                                        </span>
                                                        <span className="an-events__who-pts">{fmtScore(c.points)}</span>
                                                    </li>
                                                ))
                                            )}
                                        </ol>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                    <p className="an-fine">Another {fmtScore(dropped)} points came from gymnasts you had up whose scores weren't high enough to count.</p>
                </section>

                <section className="an-card">
                    <h2 className="an-h2">Who scores your points</h2>
                    <p className="an-sub">The gymnasts whose scores counted for you.</p>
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
                                            {c.counted} score{c.counted === 1 ? '' : 's'} counted{c.dropped ? `, ${c.dropped} didn't` : ''}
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
                    <h2 className="an-h2">Points left in the dungeon</h2>
                    <p className="an-sub">Your score each week, and the best you could have scored with the gymnasts on your roster.</p>
                    <ul className="an-eff">
                        {eff.map((x) => {
                            const pct = (x.actual / x.best) * 100;
                            return (
                                <li key={x.w}>
                                    <span className="an-eff__wk">Week {x.w}</span>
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
                    <h3 className="an-h3">Week to week</h3>
                    <WeekLineChart
                        weeks={eff.map((x) => x.w)}
                        series={[{ key: 'eff', label: 'Percent of best possible', className: 'wlc-s1', values: eff.map((x) => (x.actual / x.best) * 100) }]}
                        format={(n) => `${n.toFixed(1)}%`}
                        height={170}
                    />
                    <p className="an-fine">This uses today's roster for every week, even weeks before a roster change.</p>
                </section>
            )}
        </main>
    );
}
