import { ReactNode, useMemo, useState } from 'react';
import { WeekLineChart } from './WeekLineChart';
import { TeamBadge } from './TeamBadge';
import { SchoolLogo } from './SchoolLogo';
import { oneOf, useKept } from '../lib/kept';
import { Gymnast, GYMNAST_SELECT, League, toGymnast } from '../lib/api';
import { Event, EVENT_LONG, EVENTS, fmtScore, ordinal } from '../lib/lineups';
import { groupEvents, Groups, groupStandings, groupWeek, Weeks } from '../lib/groups';
import { buildStandings, LeagueTeam } from '../lib/standings';
import { useLoad } from '../lib/refresh';
import { supabase } from '../lib/supabase';
import '../styles/groups.css';

export interface GroupGymnast {
    id: number;
    name: string;
    /** Null for the made-up gymnasts in the example, who have no school. */
    team: Gymnast['team'] | null;
    memberId: number;
    points: number;
    counted: number;
}

/** The gymnasts whose scores counted the most for this team's side or pair. */
async function fetchTopGymnasts(memberId: number, season: number, week: number): Promise<GroupGymnast[]> {
    const { data, error } = await supabase.rpc('group_top_gymnasts', { p_member: memberId, p_season: season, p_week: week });
    if (error) throw error;
    const rows = (data ?? []) as { gymnast_id: number; league_member_id: number; points: number; counted: number }[];
    if (rows.length === 0) return [];
    const { data: found, error: e } = await supabase.from('gymnasts').select(GYMNAST_SELECT).in('id', rows.map((r) => r.gymnast_id));
    if (e) throw e;
    const byId = new Map((found ?? []).map((x) => toGymnast(x)).map((x) => [x.id, x]));
    return rows.flatMap((r) => {
        const gymnast = byId.get(r.gymnast_id);
        return gymnast ? [{ id: gymnast.id, name: `${gymnast.firstName} ${gymnast.lastName}`, team: gymnast.team, memberId: r.league_member_id, points: Number(r.points), counted: Number(r.counted) }] : [];
    });
}

const Tile = ({ label, value, sub }: { label: string; value: string; sub: string }) => (
    <div className="an-tile">
        <span className="an-tile__label">{label}</span>
        <span className="an-tile__value">{value}</span>
        <span className="an-tile__sub">{sub}</span>
    </div>
);
const listed = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** A card's heading. In the example each one is tagged, so nobody takes the numbers for theirs. */
export const CardTitle = ({ example, children }: { example?: boolean; children: ReactNode }) =>
    example ? (
        <div className="an-ex__title">
            <h3 className="an-h2">{children}</h3>
            <span className="an-ex__tag">Example</span>
        </div>
    ) : (
        <h2 className="an-h2">{children}</h2>
    );

/**
 * Analytics for your side (Versus), or for you and your partner (Duel). Only for a team that has one.
 * With `example`, its made-up gymnasts are shown and nothing is loaded.
 */
export function GroupAnalytics({ g, league, teams, weeks, week, season, live, me, example }: { g: Groups; league: Pick<League, 'firstWeek' | 'practiceAndDrop'>; teams: LeagueTeam[]; weeks: Weeks; week: number; season: number; live: boolean; me: number; example?: GroupGymnast[] }) {
    const [view, setView] = useKept<Event | 'all'>('group-event', 'all', oneOf('all', ...EVENTS));
    const [gymnasts, setGymnasts] = useState<GroupGymnast[] | null>(example ?? null);
    useLoad(async (run) => {
        if (example) return;
        try {
            const top = await fetchTopGymnasts(me, season, week);
            if (!run.stale) setGymnasts(top);
        } catch (e) {
            if (run.refresh) throw e;
        }
    }, [me, season, week]);

    const { firstWeek, practiceAndDrop } = league;
    const practice = practiceAndDrop && week === firstWeek;
    const rows = useMemo(
        () => groupStandings(g, buildStandings(teams, weeks, week, { firstWeek, practiceAndDrop, live }), [], practice),
        [g, teams, weeks, week, firstWeek, practiceAndDrop, live, practice]
    );
    const versus = g.format === 'versus';
    const weekNums = Array.from({ length: Math.max(0, week - firstWeek + 1) }, (_, i) => firstWeek + i);
    const firstCounted = firstWeek + (practiceAndDrop ? 1 : 0);
    const mine = rows.find((r) => r.group.id === g.of[me])!;
    const you = mine.members.find((m) => m.team.memberId === me)!;
    /** A side's or pair's score each week, for the event picked above the chart. */
    const line = (id: number) => weekNums.map((w) => groupWeek(g, teams, weeks, id, w, view) || null);
    const score = (m: typeof you) => (practice ? (m.week?.total ?? 0) : m.total);

    const eventToggle = (
        <div className="an-chart-opts">
            <div className="pill-toggle an-events-pick" role="group" aria-label="Event">
                {(['all', ...EVENTS] as const).map((e) => (
                    <button key={e} type="button" className={view === e ? 'active' : ''} aria-pressed={view === e} onClick={() => setView(e)}>
                        {e === 'all' ? 'Total' : EVENT_LONG[e]}
                    </button>
                ))}
            </div>
        </div>
    );
    const byEvent = (names: [string, string], scores: (e: Event) => [number, number], sub: string) => (
        <section className="an-card">
            <CardTitle example={!!example}>By event</CardTitle>
            <p className="an-sub">{sub}</p>
            <table className="gr-cmp">
                <thead>
                    <tr>
                        <th>Event</th>
                        <th>{names[0]}</th>
                        <th>{names[1]}</th>
                    </tr>
                </thead>
                <tbody>
                    {EVENTS.map((e) => {
                        const [a, b] = scores(e);
                        return (
                            <tr key={e}>
                                <td>{EVENT_LONG[e]}</td>
                                <td className={a > b ? 'is-ahead' : undefined}>{fmtScore(a)}</td>
                                <td className={b > a ? 'is-ahead' : undefined}>{fmtScore(b)}</td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
            <p className="an-fine">Every week so far{practiceAndDrop ? ', including practice and dropped weeks' : ''}.</p>
        </section>
    );
    const maxPoints = gymnasts?.[0]?.points || 1;
    const topGymnasts = (
        <section className={`an-card${versus ? ' gr-wide' : ''}`}>
            <CardTitle example={!!example}>Top gymnasts</CardTitle>
            <p className="an-sub">{gymnasts?.length === 0 ? 'No scores yet.' : 'The gymnasts whose scores counted the most.'}</p>
            <ol className="an-contrib">
                {(gymnasts ?? []).map((c) => (
                    <li key={`${c.id} ${c.memberId}`}>
                        {c.team && <SchoolLogo team={c.team} size={24} />}
                        <span className="an-contrib__name">
                            <span className="an-contrib__who">{c.name}</span>
                            <span className="an-fine">
                                {c.memberId === me ? 'You' : teams.find((t) => t.memberId === c.memberId)?.ownerName} · {c.counted} {c.counted === 1 ? 'score' : 'scores'}
                            </span>
                        </span>
                        <span className="an-contrib__bar" aria-hidden="true">
                            <span style={{ width: `${(c.points / maxPoints) * 100}%` }} />
                        </span>
                        <span className="an-contrib__pts">{fmtScore(c.points)}</span>
                    </li>
                ))}
            </ol>
        </section>
    );

    if (versus) {
        const other = rows.find((r) => r !== mine)!;
        const gap = mine.total - other.total;
        const margins = weekNums.map((w) => ({ w, by: groupWeek(g, teams, weeks, mine.group.id, w) - groupWeek(g, teams, weeks, other.group.id, w) }));
        const played = margins.filter((m) => m.w >= firstCounted && !(live && m.w === week));
        const won = played.filter((m) => m.by > 0).length;
        const ours = groupEvents(g, teams, weeks, mine.group.id, weekNums);
        const theirs = groupEvents(g, teams, weeks, other.group.id, weekNums);
        const aheadOn = EVENTS.filter((e) => ours[e] > theirs[e]);
        const average = mine.members.reduce((s, m) => s + score(m), 0) / mine.members.length;
        const outcome = (m: { w: number; by: number }) =>
            practiceAndDrop && m.w === firstWeek ? 'Practice' : m.by === 0 ? 'Tied' : live && m.w === week ? (m.by > 0 ? 'Ahead' : 'Behind') : m.by > 0 ? 'Won' : 'Lost';
        return (
            <>
                <section className="an-tiles gr-tiles" aria-label="Your side">
                    <Tile label={practice ? 'Practice score' : 'Season score'} value={gap === 0 ? 'Tied' : `${gap > 0 ? '+' : '−'}${fmtScore(Math.abs(gap))}`} sub={`${gap === 0 ? 'with' : gap > 0 ? 'ahead of' : 'behind'} ${other.group.name}`} />
                    <Tile label="Weeks won" value={`${won} of ${played.length}`} sub={practiceAndDrop ? 'finished weeks after practice' : 'finished weeks'} />
                </section>
                <section className="an-card">
                    <CardTitle example={!!example}>Week by week</CardTitle>
                    {eventToggle}
                    <WeekLineChart
                        weeks={weekNums}
                        series={[
                            { key: 'a', label: mine.group.name, className: 'wlc-s1', values: line(mine.group.id) },
                            { key: 'b', label: other.group.name, className: 'wlc-s2', values: line(other.group.id) }
                        ]}
                    />
                    <ul className="gr-weeks" aria-label="Who won each week">
                        {margins.map((m) => (
                            <li key={m.w} className={m.by > 0 && played.includes(m) ? 'is-won' : undefined}>
                                <span>Week {m.w}</span>
                                <strong>{outcome(m)}</strong>
                                <span className="lb-num">
                                    {m.by === 0 ? '' : m.by > 0 ? '+' : '−'}
                                    {fmtScore(Math.abs(m.by))}
                                </span>
                            </li>
                        ))}
                    </ul>
                </section>
                <div className="an-two">
                    {byEvent(
                        [mine.group.name, other.group.name],
                        (e) => [ours[e], theirs[e]],
                        aheadOn.length === EVENTS.length ? 'Your side is ahead on all four events.' : aheadOn.length ? `Your side is ahead on ${listed(aheadOn.map((e) => EVENT_LONG[e].toLowerCase()))}.` : 'Each side’s scores added up.'
                    )}
                    <section className="an-card">
                        <CardTitle example={!!example}>Who scores for your side</CardTitle>
                        <p className="an-sub">{practice ? 'Practice scores' : 'Season totals'}, compared with your side’s average team.</p>
                        <ol className="gr-share">
                            {mine.members.map((m) => (
                                <li key={m.team.memberId}>
                                    <TeamBadge color1={m.team.color1} color2={m.team.color2} size="sm" />
                                    <span className="gr-who">
                                        <span className="gr-who__name">{m.team.teamName}</span>
                                        <span className="gr-who__sub">
                                            {m.team.ownerName} {m.team.memberId === me && <span className="lb-you">You</span>}
                                        </span>
                                    </span>
                                    <span className="gr-share__r">
                                        <span className="lb-num">{fmtScore(score(m))}</span>
                                        <span className="an-fine">
                                            {fmtScore(Math.abs(score(m) - average))} {score(m) >= average ? 'above' : 'below'} average
                                        </span>
                                    </span>
                                </li>
                            ))}
                        </ol>
                    </section>
                    {topGymnasts}
                </div>
            </>
        );
    }

    const mate = mine.members.find((m) => m !== you)!;
    const rival = rows.find((r) => r !== mine);
    const gap = rival ? Math.abs(mine.total - rival.total) : 0;
    const own = (id: number, e: Event) => weekNums.reduce((s, w) => s + (weeks.get(id)?.get(w)?.byEvent[e] ?? 0), 0);
    const pairLines = rows.map((r) => line(r.group.id));
    const average = weekNums.map((_, i) => {
        const scores = pairLines.map((v) => v[i]).filter((v): v is number => v !== null);
        return scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
    });
    return (
        <>
            <section className="an-tiles gr-tiles" aria-label="Your pair">
                <Tile label="Pair place" value={ordinal(mine.rank)} sub={`of ${rows.length} ${rows.length === 1 ? 'pair' : 'pairs'}`} />
                <Tile label={practice ? 'Practice score' : 'Pair total'} value={fmtScore(mine.total)} sub={!rival ? 'both of you together' : mine.rank === 1 ? `${fmtScore(gap)} ahead of 2nd` : `${fmtScore(mine.behind)} behind 1st`} />
            </section>
            <section className="an-card">
                <CardTitle example={!!example}>Week by week</CardTitle>
                <p className="an-sub">You and {mate.team.ownerName} added up, next to the average pair.</p>
                {eventToggle}
                <WeekLineChart
                    weeks={weekNums}
                    series={[
                        { key: 'pair', label: 'Your pair', className: 'wlc-s1', values: line(mine.group.id) },
                        { key: 'avg', label: 'Average pair', className: 'wlc-s2', values: average }
                    ]}
                />
            </section>
            <div className="an-two">
                {byEvent(['You', mate.team.ownerName], (e) => [own(me, e), own(mate.team.memberId, e)], 'Who scores more on each event.')}
                {topGymnasts}
            </div>
        </>
    );
}
