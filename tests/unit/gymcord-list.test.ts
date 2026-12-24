import { describe, expect, it } from 'vitest';
import { GYMCORD_LIST_SIZE, GYMCORD_RANKING, gymcordList } from '../../frontend/src/lib/gymcordList';

describe('the Gymcord list', () => {
    it('has 200 gymnasts, each once, in ranking order', () => {
        expect(new Set(GYMCORD_RANKING).size).toBe(GYMCORD_RANKING.length);
        expect(gymcordList(() => true)).toEqual(GYMCORD_RANKING.slice(0, GYMCORD_LIST_SIZE));
    });

    it('fills up to 200 from further down when someone is left out', () => {
        const hurt = GYMCORD_RANKING[3];
        const list = gymcordList((id) => id !== hurt);
        expect(list).toHaveLength(200);
        expect(list).not.toContain(hurt);
        expect(list[199]).toBe(GYMCORD_RANKING[200]);
    });

    it('is shorter when a league can draft only a few of them', () => {
        const few = new Set([GYMCORD_RANKING[400], GYMCORD_RANKING[10]]);
        expect(gymcordList((id) => few.has(id))).toEqual([GYMCORD_RANKING[10], GYMCORD_RANKING[400]]);
    });
});
