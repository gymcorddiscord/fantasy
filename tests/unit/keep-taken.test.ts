import { expect, it } from 'vitest';
import { keepTaken } from '../../frontend/src/lib/useSharedDraft';

const view = (...taken: number[]) => ({ picks: taken.map((g) => [1, g, false] as [number, number, boolean]) });

it('drafted gymnasts keep their place in the saved list when the rest changes', () => {
    expect(keepTaken([1, 2, 3, 4], [1, 3, 4, 5], view(2))).toEqual([1, 2, 3, 4, 5]);
    expect(keepTaken([1, 2, 3, 4], [4, 3], view(1, 2))).toEqual([1, 2, 4, 3]);
    expect(keepTaken([1, 2, 3], [3, 1], view(2))).toEqual([3, 1, 2]);
});
it('taking someone off or clearing the list still works', () => {
    expect(keepTaken([1, 2, 3], [1], view(2))).toEqual([1, 2]);
    expect(keepTaken([1, 2, 3], [], view(2))).toEqual([]);
    expect(keepTaken([1, 2], [2, 1], null)).toEqual([2, 1]);
});
