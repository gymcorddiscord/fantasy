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
const report = (vault: Record<number, number>, others: number[], { week = 3, live = false, format = 'solo', up = Object.keys(vault).map(Number), average = 9.8 } = {}) => {
    const roster = up.map((id) => gymnast(id, average));
    const results = computeWeekBreakdown(up, new Map(up.map((id) => [id, new Set<Event>(['vault'])])), Object.entries(vault).map(([id, score]) => ({ gymnastId: Number(id), event: 'vault' as Event, score })), 2);
    const totals = [results.total, ...others];
    const weeks = new Map(totals.map((t, i) => [i + 1, new Map([[week - 1, played(20 - i)], [week, played(t)]])]));
    const membership = { id: 1, teamName: 'Team 1', teamColor1: null, teamColor2: null, league: { ...league, format } } as unknown as LeagueMembership;
    return weekReport({ week, live, countScore: 2, roster, results, pending: () => live }, membership, totals.map((_, i) => team(i + 1)), weeks);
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
        expect(labels(live)).toContain('Season standing so far');
    });

    test('a practice week says it does not count', () => {
        const r = report({ 1: 9.9 }, [9.5], { week: 1 });
        expect(r.total!.note).toBe("Practice week, doesn't count");
        expect(labels(r)).not.toContain('Season standing');
    });

    test('names everyone who tied for the best routine', () => {
        expect(report({ 1: 9.9, 2: 9.9 }, [19]).highlights[0]).toMatchObject({ label: 'Best routine', name: 'G1 and G2', detail: '9.900 on vault' });
        expect(report({ 1: 10, 2: 9.9 }, [19]).highlights[0]).toMatchObject({ label: 'Perfect 10', name: 'A G1' });
    });

    test('a surprise is well above her average, and not the best routine again', () => {
        expect(report({ 1: 9.9, 2: 9.875 }, [19]).highlights.find((h) => h.label === 'Biggest surprise')).toMatchObject({ name: 'A G2', detail: '9.875 on vault, 0.075 above average' });
        expect(labels(report({ 1: 9.9, 2: 9.875 }, [19], { average: 9.85 }))).not.toContain('Biggest surprise');
    });

    test('season standing: first week that counts, moves, and none in sides or pairs', () => {
        const standing = (r: ReturnType<typeof report>) => r.highlights.find((h) => h.label === 'Season standing')?.detail;
        expect(standing(report({ 1: 9.9 }, [9.5], { week: 2 }))).toBe('First week that counts');
        expect(standing(report({ 1: 9.9 }, [9.5]))).toBe('Same as last week');
        expect(standing(report({ 1: 9 }, [20.5]))).toBe('Down 1 from last week');
        expect(standing(report({ 1: 9.9 }, [9.5], { format: 'versus' }))).toBeUndefined();
    });

    test('spots without a score stay empty, and a team alone has no places', () => {
        const r = report({ 1: 9.9 }, []);
        expect(r.events[0].gymnasts.map((g) => g.detail)).toEqual(['9.900', 'No score']);
        expect(r.total).toEqual({ score: '9.900', rank: undefined, note: undefined });
        expect(labels(r)).not.toContain('Season standing');
    });
});
