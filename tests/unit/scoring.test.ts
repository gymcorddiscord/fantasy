import { describe, expect, it } from 'vitest';
import { cellKey, computeWeekBreakdown, isTopScore, lineupWriteErrorMessage, ordinal, type Event, type SelectionMap } from '../../frontend/src/lib/lineups';
import { buildStandings, type LeagueTeam, type TeamWeek } from '../../frontend/src/lib/standings';

const up = (picks: Record<number, Event[]>): SelectionMap => new Map(Object.entries(picks).map(([id, e]) => [Number(id), new Set(e)]));
const vault = (scores: Record<number, number>) => Object.entries(scores).map(([id, score]) => ({ gymnastId: Number(id), event: 'vault' as Event, score }));

describe('a week’s lineup', () => {
    it('counts only the best scores on an event', () => {
        const r = computeWeekBreakdown([1, 2, 3], up({ 1: ['vault'], 2: ['vault'], 3: ['vault'] }), vault({ 1: 9.8, 2: 9.9, 3: 9.7 }), 2);
        expect(r.total).toBeCloseTo(19.7, 3);
        expect(r.events.vault).toMatchObject({ counted: [9.9, 9.8], dropped: [9.7], up: 3 });
        expect(r.cells.get(cellKey(3, 'vault'))).toMatchObject({ state: 'dropped', rank: 3 });
    });

    it('points out a benched score that would have counted', () => {
        const r = computeWeekBreakdown([1, 2, 3, 4], up({ 1: ['vault'], 2: ['vault'] }), vault({ 1: 9.8, 2: 9.5, 3: 9.9, 4: 9.1 }), 2);
        expect(r.cells.get(cellKey(3, 'vault'))).toEqual({ state: 'missed', score: 9.9 });
        expect(r.cells.get(cellKey(4, 'vault'))?.state).toBe('bench');
        expect(r.events.vault.best).toBeCloseTo(19.7, 3);
    });

    it('gives nothing for a gymnast who didn’t compete', () => {
        const r = computeWeekBreakdown([1, 2], up({ 1: ['vault'], 2: ['vault'] }), vault({ 1: 9.8 }), 2);
        expect(r.total).toBeCloseTo(9.8, 3);
        expect(r.cells.has(cellKey(2, 'vault'))).toBe(false);
    });

    it('ignores someone who has left the roster', () => {
        expect(computeWeekBreakdown([1], up({ 1: ['vault'], 9: ['vault'] }), vault({ 1: 9.8, 9: 10 }), 5).total).toBeCloseTo(9.8, 3);
    });

    it('explains a refused change', () => {
        expect(lineupWriteErrorMessage({ code: '42501' })).toMatch(/week is locked/);
        expect(lineupWriteErrorMessage({ code: '23514', message: 'Only 10 gymnasts can be up on vault each week' })).toMatch(/Only 10/);
        expect(lineupWriteErrorMessage(new Error('fetch failed'))).toMatch(/connection/);
    });
});

const team = (memberId: number): LeagueTeam => ({ memberId, userId: '', teamName: `Team ${memberId}`, color1: null, color2: null, ownerName: '', draftPosition: null, group: null, ask: null });
const week = (total: number, dropped = 0): TeamWeek => ({ total, dropped, byEvent: { vault: 0, bars: 0, beam: 0, floor: 0 }, counted: 0, scored: 0, selections: 0 });
const table = (weeks: Record<number, TeamWeek[]>, through: number) =>
    buildStandings(Object.keys(weeks).map((id) => team(Number(id))), new Map(Object.entries(weeks).map(([id, w]) => [Number(id), new Map(w.map((x, i) => [i + 1, x]))])), through);

describe('standings', () => {
    it('rank by season total, with points behind and movement', () => {
        const rows = table({ 1: [week(190), week(180)], 2: [week(185), week(195)] }, 2);
        expect(rows.map((r) => [r.team.memberId, r.rank, r.movement, r.behind])).toEqual([[2, 1, 1, 0], [1, 2, -1, 10]]);
    });

    it('break a tied total by weekly wins, then by the latest week', () => {
        const wins = table({ 1: [week(100), week(100), week(70)], 2: [week(90), week(90), week(90)] }, 3);
        expect(wins.map((r) => [r.team.memberId, r.weeklyWins])).toEqual([[1, 2], [2, 1]]);
        const latest = table({ 1: [week(100), week(90)], 2: [week(90), week(100)] }, 2);
        expect(latest[0].team.memberId).toBe(2);
    });

    it('share a place when everything is equal', () => {
        expect(table({ 1: [week(100)], 2: [week(100)], 3: [week(90)] }, 1).map((r) => r.rank)).toEqual([1, 1, 3]);
    });

    it('break a tied week by the dropped scores', () => {
        const rows = table({ 1: [week(100, 9)], 2: [week(100, 18)] }, 1);
        expect(rows.find((r) => r.team.memberId === 2)?.weekRank).toBe(1);
        expect(rows.find((r) => r.team.memberId === 1)?.weekRank).toBe(2);
    });

    it('aren’t fooled by tiny rounding differences', () => {
        expect(table({ 1: [week(0.1 + 0.2)], 2: [week(0.3)] }, 1).map((r) => r.rank)).toEqual([1, 1]);
    });

    it('show no movement before there are scores, and cope with no teams', () => {
        expect(table({ 1: [], 2: [] }, 2).every((r) => r.prevRank === null && r.movement === 0)).toBe(true);
        expect(buildStandings([], new Map(), 1)).toEqual([]);
    });
});

it('writes places', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 102].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '102nd']);
});

describe('the scores that turn green', () => {
    it('starts at 9.9, or 9.95 for a season high', () => {
        expect([9.899, 9.9, 9.95].map((s) => isTopScore(s))).toEqual([false, true, true]);
        expect([9.9, 9.949, 9.95].map((s) => isTopScore(s, true))).toEqual([false, false, true]);
    });
});
