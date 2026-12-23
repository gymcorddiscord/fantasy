import { describe, expect, it } from 'vitest';
import { picksOn, topPicks, withEventPicks, type SelectionMap } from '../../frontend/src/lib/lineups';

const list = (values: (number | null)[]) => values.map((value, i) => ({ gymnastId: i + 1, value }));
const plain = (m: SelectionMap) => Object.fromEntries([...m].map(([id, events]) => [id, [...events].sort()]));

describe('Select top', () => {
    it('takes the highest scores, best first, and stops at the limit', () => {
        expect(topPicks(list([9.7, 9.9, 9.8, 9.6]), 2)).toEqual([2, 3]);
    });

    it('leaves out anyone without a score, even when there is room', () => {
        expect(topPicks(list([null, 9.5, null]), 3)).toEqual([2]);
        expect(topPicks(list([null]), 3)).toEqual([]);
    });

    it('keeps the team’s order for a tie', () => {
        expect(topPicks(list([9.8, 9.9, 9.8, 9.8]), 3)).toEqual([2, 1, 3]);
    });

    it('replaces only the events it was asked to', () => {
        const before: SelectionMap = new Map([[1, new Set(['vault', 'bars'] as const)], [2, new Set(['vault'] as const)]]);
        const after = withEventPicks(before, { vault: [1, 3] });
        expect(plain(after)).toEqual({ 1: ['bars', 'vault'], 3: ['vault'] });
        expect(plain(before)).toEqual({ 1: ['bars', 'vault'], 2: ['vault'] });
        expect(plain(withEventPicks(after, { vault: picksOn(before, 'vault') }))).toEqual(plain(before));
    });
});
