import { describe, expect, it } from 'vitest';
import type { Gymnast } from '../../frontend/src/lib/api';
import { fillSpots, KIND_GROUPS, kindOf, missing, oneOfEach, shortAfter, teamsWithOneEach, turnOf, type EveryTeam } from '../../frontend/src/lib/everyTeam';

const g = (id: number, extra = {}) => ({ id, firstName: 'G', lastName: String(id), classYear: 'SR', injuryStatus: null, team: { id: 1, shortName: 'Utah', division: 'Div I', conference: 'Big 12' }, ...extra }) as unknown as Gymnast;
const pool = (n: number) => Array.from({ length: n }, (_, i) => g(i + 1));
const league = (kinds: string[], fits: Record<number, number>): EveryTeam => ({ kinds, fits: new Map(Object.entries(fits).map(([k, v]) => [Number(k), v])) });
const SENIOR = 1, TRANSFER = 2;

describe('one of each', () => {
    const et = league(['class:SR', 'transfers'], { 1: 3, 2: 1, 3: 2, 4: 2 });
    it('moves a gymnast to the other spot when that fills more of them', () => {
        const by = fillSpots([g(1), g(2)], (x) => et.fits.get(x.id) ?? 0, 2);
        expect([by.get(0)!.id, by.get(1)!.id]).toEqual([2, 1]);
        expect(missing(et, [g(1)])).toEqual(['transfers']);
    });
    it('says what a trade would leave a team without', () => {
        expect(shortAfter(et, [g(1), g(2)], [g(2), g(9)], 2)).toBe('a transfer');
        expect(shortAfter(et, [g(1), g(2)], [g(2), g(9)], 3)).toBeNull();
        expect(shortAfter(null, [], [], 2)).toBeNull();
        // Two short before, one short after: that's a step forward.
        expect(shortAfter(et, [g(8), g(9)], [g(2), g(9)], 2)).toBeNull();
        // Everyone who's added has to help.
        expect(shortAfter(et, [g(7), g(8), g(9)], [g(2), g(5), g(6)], 3)).toBe('a transfer');
    });
    it('reads as a sentence', () => {
        expect(oneOfEach(['class:SR', 'transfers', 'events:4'])).toBe('a senior, a transfer and an all-arounder');
        for (const k of KIND_GROUPS.flatMap((x) => x.kinds)) expect(kindOf(k.id)).toBe(k);
    });
});

describe('whose turn', () => {
    it('leaves anyone open until the last picks', () => {
        const fits = Object.fromEntries(pool(20).map((x) => [x.id, x.id <= 8 ? SENIOR : x.id <= 16 ? TRANSFER : 0]));
        const et = league(['class:SR', 'transfers'], fits);
        expect(turnOf(et, pool(20), new Set(), [[], []], [], 4)).toBeNull();
        // One pick left and no transfer yet.
        const turn = turnOf(et, pool(20), new Set([1, 2, 17]), [[1, 2, 17], []], [1, 2, 17], 4)!;
        expect(turn.forced).toBe(true);
        expect([3, 9, 18].map(turn.ok)).toEqual([false, true, false]);
        expect(turn.why(18)).toBe('This team still needs a transfer, and has one pick left.');
    });
    it('holds the last ones for teams that need one', () => {
        const et = league(['transfers'], { 1: 1, 2: 1 });
        const turn = turnOf(et, pool(10), new Set([1]), [[1], []], [1], 5)!;
        expect([turn.ok(2), turn.ok(3)]).toEqual([false, true]);
        expect(turn.why(2)).toBe('The transfers left are being held for teams that still need one.');
        expect(turnOf(et, pool(10), new Set([1]), [[1], []], [], 5)?.ok(2) ?? true).toBe(true);
    });
    it('lets go when nobody who fits is left, not counting anyone out for the season', () => {
        const et = league(['transfers'], { 1: 1 });
        expect(turnOf(et, [g(1, { injuryStatus: 'long_term' }), g(2), g(3)], new Set(), [[], []], [], 1)).toBeNull();
    });
});

it('counts how many teams there are enough gymnasts for', () => {
    const everyone = pool(40);
    // Five who are both: they can only fill one spot each, so five teams' worth of two spots isn't there.
    expect(teamsWithOneEach(['class:SR', 'transfers'], { 'class:SR': [1, 2, 3, 4, 5], transfers: [1, 2, 3, 4, 5] }, everyone, null)).toBe(2);
    expect(teamsWithOneEach(['class:SR'], { 'class:SR': everyone.map((x) => x.id) }, everyone, null)).toBe(40);
});
