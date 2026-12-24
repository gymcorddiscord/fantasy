import { describe, expect, it } from 'vitest';
import type { Gymnast } from '../../frontend/src/lib/api';
import { draftTable, type DraftResultPick } from '../../frontend/src/lib/draftResults';
import { eventScores, teamTotals } from '../../frontend/src/lib/potential';

const gymnast = (id: number, v: number | null) => ({ id, eventAverages: { vault: v, bars: v, beam: v, floor: v }, events: {}, injuryStatus: 'healthy' }) as unknown as Gymnast;

describe('every team’s scoring potential', () => {
    const rosters: Record<number, Gymnast[]> = { 1: [gymnast(1, 9.8), gymnast(2, 9.7)], 2: [gymnast(3, 9.9)], 3: [gymnast(4, 9.8)], 4: [gymnast(5, null)] };
    const totals = (done: boolean) => teamTotals([1, 2, 3, 4], (id) => rosters[id], 1, eventScores('average'), done);
    it('has no places until the draft is over', () => {
        expect([...totals(false).values()].map((t) => t.place)).toEqual([null, null, null, null]);
        expect(totals(false).get(1)).toMatchObject({ total: 39.2, picks: 2 });
    });
    it('shares a place when level, and gives none for no scores', () => {
        expect([...totals(true).values()].map((t) => t.place)).toEqual([2, 1, 2, null]);
    });
});

describe('the draft as a table', () => {
    const pick = (overall: number, round: number, memberId: number | null, teamName: string): DraftResultPick => ({ overall, round, memberId, teamName, gymnast: gymnast(overall, 9.8) });
    // A snake: 7, a team that left, 5. In round 2 nobody was left for 7.
    const table = draftTable([pick(1, 1, 7, 'Old name'), pick(2, 1, null, 'Gone'), pick(3, 1, 5, 'Five'), pick(4, 2, 5, 'Five'), pick(5, 2, null, 'Gone')], [
        { memberId: 5, teamName: 'Five', color1: '#111111', color2: null },
        { memberId: 7, teamName: 'New name', color1: null, color2: null }
    ]);
    it('keeps the order teams picked in, and a team that left', () => {
        expect(table.teams.map((t) => t.name)).toEqual(['New name', 'Gone', 'Five']);
        expect(table.teams[1].id).toBeLessThan(0);
        expect(table.rounds).toBe(2);
    });
    it('puts each pick with its team and round', () => {
        const gone = table.teams[1].id;
        expect([7, gone, 5].map((id) => table.pick(1, id)?.overall)).toEqual([undefined, 5, 4]);
        expect(table.roster(gone).map((g) => g.id)).toEqual([2, 5]);
    });
});
