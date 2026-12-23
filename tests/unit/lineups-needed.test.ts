import { expect, it } from 'vitest';
import { lineupNotSet } from '../../frontend/src/lib/lineupsNeeded';
import { lockAt } from '../../frontend/src/lib/season';

const at = (week: number, daysBefore: number) => ({ week, lockAt: lockAt(2027, week), now: new Date(lockAt(2027, week).getTime() - daysBefore * 86400000) });
const up = (n: number) => ['vault', 'bars', 'beam', 'floor'].flatMap((e) => Array(n).fill(e));

it('Week 1 needs every event full, however early it is', () => {
    expect(lineupNotSet([], 3, at(1, 30))).toBe(true);
    expect(lineupNotSet(up(3).slice(1), 3, at(1, 30))).toBe(true);
    expect(lineupNotSet(up(3), 3, at(1, 1))).toBe(false);
});

it('later weeks need someone up, once the lock is within 7 days', () => {
    expect(lineupNotSet([], 3, at(4, 7))).toBe(true);
    expect(lineupNotSet([], 3, at(4, 8))).toBe(false);
    expect(lineupNotSet(['vault'], 3, at(4, 2))).toBe(false);
});
