import { expect, it } from 'vitest';
import { watchWait } from '../../frontend/src/lib/useWatchedDraft';

const wait = (next_ms: number | null, ends_at: number | null, failures = 0, random = 0) => watchWait({ next_ms, ends_at }, failures, 1_000_000, random);

it('waits as long as the database says, and stops when the draft is over', () => {
    expect(wait(10_000, null)).toBe(10_000);
    expect(wait(60_000, null)).toBe(60_000);
    expect(wait(null, null)).toBeNull();
    // Not everyone at the same moment.
    expect(wait(10_000, null, 0, 1)).toBe(12_000);
});

it('looks just after the clock runs out', () => {
    expect(wait(10_000, 1_004_000)).toBe(6500);
    expect(wait(10_000, 1_000_100)).toBe(3000);
    expect(wait(10_000, 1_040_000)).toBe(10_000);
    expect(wait(10_000, 999_000)).toBe(10_000);
});

it('waits longer after each error, up to two minutes', () => {
    expect([1, 2, 3, 9].map((n) => wait(10_000, 1_001_000, n))).toEqual([10_000, 20_000, 40_000, 120_000]);
    expect(watchWait(null, 1, 0, 0)).toBe(10_000);
});
