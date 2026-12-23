import { describe, expect, it } from 'vitest';
import { buildStandings, type LeagueTeam, type SeasonRules, type TeamWeek } from '../../frontend/src/lib/standings';

const team = (memberId: number): LeagueTeam => ({ memberId, userId: '', teamName: `Team ${memberId}`, color1: null, color2: null, ownerName: '', draftPosition: null, group: null, ask: null });
const week = (total: number): TeamWeek => ({ total, dropped: 0, byEvent: { vault: 0, bars: 0, beam: 0, floor: 0 }, counted: 0, scored: 0, selections: 0 });
/** Scores from Week 1 on. Undefined is a week with no lineup. */
function table(scores: Record<number, (number | undefined)[]>, through: number, rules: Partial<SeasonRules> = {}) {
    const weeks = new Map(Object.entries(scores).map(([id, s]) => [Number(id), new Map(s.flatMap((x, i) => (x === undefined ? [] : [[i + 1, week(x)] as [number, TeamWeek]])))]));
    const rows = buildStandings(Object.keys(scores).map((id) => team(Number(id))), weeks, through, { firstWeek: 1, practiceAndDrop: true, live: false, ...rules });
    return (id: number) => rows.find((r) => r.team.memberId === id)!;
}

describe('practice week and dropped lowest week', () => {
    it('adds nothing for the practice week, not even a weekly win', () => {
        const at = table({ 1: [190], 2: [180] }, 1);
        expect([at(1), at(2)].map((r) => [r.rank, r.total, r.weeklyWins, r.behind])).toEqual([[1, 0, 0, 0], [2, 0, 0, 0]]);
        const next = table({ 1: [190, 100], 2: [180, 101] }, 2);
        expect([next(2).rank, next(2).total, next(2).movement, next(1).weeklyWins]).toEqual([1, 101, 0, 0]);
    });

    it('drops the lowest finished week once there are two', () => {
        expect(table({ 1: [10, 100] }, 2)(1)).toMatchObject({ total: 100, droppedWeek: null });
        expect(table({ 1: [10, 100, 90] }, 3)(1)).toMatchObject({ total: 100, droppedWeek: 3 });
        expect(table({ 1: [10, 100, 90, 95] }, 4)(1)).toMatchObject({ total: 195, droppedWeek: 3 });
    });

    it('never drops the week being played, so its scores count as they come in', () => {
        expect(table({ 1: [10, 100, 5] }, 3, { live: true })(1)).toMatchObject({ total: 105, droppedWeek: null });
        expect(table({ 1: [10, 100, 90, 5] }, 4, { live: true })(1)).toMatchObject({ total: 105, droppedWeek: 3 });
        expect(table({ 1: [10, 100, 90, 5] }, 4)(1)).toMatchObject({ total: 190, droppedWeek: 4 });
    });

    it('counts a missed week as 0', () => {
        expect(table({ 1: [10, 100, undefined, 90] }, 4)(1)).toMatchObject({ total: 190, droppedWeek: 3 });
    });

    it('starts from the league’s own first week', () => {
        expect(table({ 1: [50, 60, 70, 100, 90, 95] }, 6, { firstWeek: 3 })(1)).toMatchObject({ total: 195, droppedWeek: 5 });
        expect(table({ 1: [50, 60, 70, 100] }, 4, { firstWeek: 3, practiceAndDrop: false })(1)).toMatchObject({ total: 170, droppedWeek: null });
    });

    it('counts every week when turned off', () => {
        expect(table({ 1: [10, 100, 90] }, 3, { practiceAndDrop: false })(1)).toMatchObject({ total: 200, droppedWeek: null, weeklyWins: 3 });
    });
});
