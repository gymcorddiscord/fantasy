import { describe, expect, test } from 'vitest';
import type { Gymnast, LeagueMembership } from '../../frontend/src/lib/api';
import { computeWeekBreakdown, type Event } from '../../frontend/src/lib/lineups';
import type { LeagueTeam, TeamWeek } from '../../frontend/src/lib/standings';
import { weekReport } from '../../frontend/src/lib/weekReport';

const gymnast = (id: number, average = 9.8) =>
    ({
        id,
        firstName: 'A',
        lastName: `G${id}`,
        team: { id, slug: `s${id}`, shortName: `School ${id}` },
        eventAverages: { vault: average, bars: average, beam: average, floor: average }
    }) as unknown as Gymnast;
const team = (memberId: number) => ({ memberId, teamName: `Team ${memberId}` }) as LeagueTeam;
const played = (total: number, vault = total) =>
    ({ total, byEvent: { vault, bars: 0, beam: 0, floor: 0 }, dropped: 0, counted: 1, scored: 1, selections: 1 }) as TeamWeek;
const league = { name: 'League', format: 'solo', firstWeek: 1, practiceAndDrop: true };

/** Team 1's vault scores that week, and what the other teams got. */
const report = (vault: Record<number, number>, others: number[], { week = 3, live = false, finished = !live, format = 'solo', up = Object.keys(vault).map(Number), average = 9.8, freshmen = [] as number[], roster: ids = up } = {}) => {
    const roster = ids.map((id) => ({ ...gymnast(id, average), classYear: freshmen.includes(id) ? 'FR' : 'SR' }));
    const results = computeWeekBreakdown(ids, new Map(up.map((id) => [id, new Set<Event>(['vault'])])), Object.entries(vault).map(([id, score]) => ({ gymnastId: Number(id), event: 'vault' as Event, score })), 2);
    const totals = [results.total, ...others];
    const weeks = new Map(totals.map((t, i) => [i + 1, new Map([[week - 1, played(20 - i)], [week, played(t)]])]));
    const membership = { id: 1, teamName: 'Team 1', teamColor1: null, teamColor2: null, league: { ...league, format } } as unknown as LeagueMembership;
    return weekReport({ week, live, finished, upCount: 3, countScore: 2, roster, results, pending: () => live }, membership, totals.map((_, i) => team(i + 1)), weeks);
};
const labels = (r: ReturnType<typeof report>) => r.highlights.map((h) => h.label);

describe("the picture of a team's week", () => {
    test('a win says by how much', () => {
        const r = report({ 1: 9.9, 2: 9.8 }, [19.5, 19.55]);
        expect(r.totalName).toBe('Week score');
        expect(r.total).toEqual({ score: '19.700', rank: 1, note: 'Won the week by 0.150' });
    });

    test('a loss, a tie and a week still going only say the place', () => {
        expect(report({ 1: 9.9, 2: 9.8 }, [19.8]).total).toMatchObject({ rank: 2, note: 'of 2 this week' });
        expect(report({ 1: 9.9, 2: 9.8 }, [19.7]).total).toMatchObject({ rank: 1, note: 'of 2 this week' });
        const live = report({ 1: 9.9 }, [9.5], { live: true, up: [1, 2] });
        expect(live).toMatchObject({ totalName: 'Score so far', total: { note: 'of 2 this week' } });
        expect(live.events[0].gymnasts.map((g) => g.detail)).toEqual(['9.900', 'Not yet']);
        expect(labels(live)).toContain('MVP so far');
    });

    test('once every meet is over the score is final, though the next week has not locked', () => {
        const r = report({ 1: 9.9, 2: 9.8 }, [19.5], { live: true, finished: true });
        expect(r).toMatchObject({ totalName: 'Week score', total: { note: 'Won the week by 0.200' } });
        expect(labels(r)).toContain('MVP of the Week');
    });

    test('a practice week says it does not count', () => {
        const r = report({ 1: 9.9 }, [9.5], { week: 1 });
        expect(r.total!.note).toBe("Practice week, doesn't count");
    });

    test('scores of 9.9 and up get the green the site uses', () => {
        const r = report({ 1: 9.9, 2: 9.875 }, [19]);
        expect(r.events[0].gymnasts.map((g) => g.top)).toEqual([true, false]);
        expect(r.highlights[0].topScore).toBe('9.900');
        expect(report({ 1: 9.875, 2: 9.8 }, [19]).highlights[0].topScore).toBeUndefined();
    });

    test('names everyone who tied for the best routine', () => {
        expect(report({ 1: 9.9, 2: 9.9 }, [19]).highlights[0]).toMatchObject({ label: 'Best routine', name: 'G1 and G2', detail: '9.900 on vault' });
        expect(report({ 1: 10, 2: 9.9 }, [19]).highlights[0]).toMatchObject({ label: 'Perfect 10', name: 'A G1' });
    });

    test('a surprise is well above her average, and not the best routine again', () => {
        expect(report({ 1: 9.9, 2: 9.875 }, [19]).highlights.find((h) => h.label === 'Biggest surprise')).toMatchObject({ name: 'A G2', detail: '9.875 on vault, 0.075 above average' });
        expect(labels(report({ 1: 9.9, 2: 9.875 }, [19], { average: 9.85 }))).not.toContain('Biggest surprise');
    });

    test('the MVP and the top freshman are who added the most counted points', () => {
        const r = report({ 1: 9.9, 2: 9.875, 3: 9.8 }, [19], { freshmen: [2, 3] });
        expect(labels(r)).toEqual(['Best routine', 'Lineup accuracy · 3 up, 2 count', 'MVP of the Week', 'Top freshman']);
        expect(r.highlights[2]).toMatchObject({ name: 'A G1', detail: '9.900 on vault' });
        expect(r.highlights[3]).toMatchObject({ name: 'A G2', detail: '9.875 on vault' });
        // Her score didn't count, so she added nothing.
        expect(labels(report({ 1: 9.9, 2: 9.875, 3: 9.8 }, [19], { freshmen: [3] }))).toEqual(['Best routine', 'Lineup accuracy · 3 up, 2 count', 'MVP of the Week', 'Biggest surprise']);
        // Only freshmen: the top one is the MVP already.
        expect(labels(report({ 1: 9.8, 2: 9.8 }, [19], { freshmen: [1, 2] }))).toEqual(['Best routine', 'Lineup accuracy · 3 up, 2 count', 'MVP of the Week']);
    });

    test('lineup accuracy is how many of the best scores were up and counted', () => {
        const rate = (r: ReturnType<typeof report>) => r.highlights.find((h) => h.label === 'Lineup accuracy · 3 up, 2 count');
        expect(rate(report({ 1: 9.9, 2: 9.8, 3: 9.7 }, [19]))).toMatchObject({ name: '100%', detail: '2 of 2 best scores counted' });
        // Gymnast 1 had the best score and wasn't up.
        expect(rate(report({ 1: 9.9, 2: 9.8, 3: 9.7 }, [19], { up: [2, 3], roster: [1, 2, 3] }))).toMatchObject({ name: '50%', detail: '1 of 2 best scores counted' });
        // A tie with someone who wasn't up is just as good.
        expect(rate(report({ 1: 9.8, 2: 9.8, 3: 9.8 }, [19], { up: [2, 3], roster: [1, 2, 3] }))).toMatchObject({ name: '100%' });
        expect(labels(report({ 1: 9.9 }, [9.5], { live: true }))).toContain('Lineup accuracy so far · 3 up, 2 count');
    });

    test('points from several events add up, and beat one higher score', () => {
        const scores = [[1, 'vault', 9.95], [2, 'vault', 9.8], [2, 'bars', 9.7]] as [number, Event, number][];
        const roster = [1, 2].map((id) => gymnast(id));
        const results = computeWeekBreakdown([1, 2], new Map([1, 2].map((id) => [id, new Set<Event>(['vault', 'bars'])])), scores.map(([gymnastId, event, score]) => ({ gymnastId, event, score })), 2);
        const membership = { id: 1, teamName: 'Team 1', teamColor1: null, teamColor2: null, league } as unknown as LeagueMembership;
        const r = weekReport({ week: 3, live: false, finished: true, upCount: 3, countScore: 2, roster, results, pending: () => false }, membership, [team(1)], new Map([[1, new Map([[3, played(results.total)]])]]));
        expect(r.highlights.find((h) => h.label === 'MVP of the Week')).toMatchObject({ name: 'A G2', detail: '19.500 from 2 events', topScore: undefined });
    });

    test('spots without a score stay empty, and a team alone has no places', () => {
        const r = report({ 1: 9.9 }, []);
        expect(r.events[0].gymnasts.map((g) => g.detail)).toEqual(['9.900', 'No score']);
        expect(r.total).toEqual({ score: '9.900', rank: undefined, note: undefined });
    });
});
