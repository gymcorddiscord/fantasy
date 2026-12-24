import { describe, expect, it } from 'vitest';
import type { Gymnast } from '../../frontend/src/lib/api';
import type { ClubHighs } from '../../frontend/src/lib/clubHighs';
import { compareStats, rowStats, type SeasonStats, type StatSort } from '../../frontend/src/lib/poolStats';

const events = (vault: number | null, bars = vault, beam = vault, floor = vault) => ({ vault, bars, beam, floor });
const gymnast = (id: number, nqs = events(null)) => ({ id, eventNqs: nqs }) as Gymnast;
const club = (level: string, aa: number | null, e = events(null)): ClubHighs => ({ level, aa, events: e, sourceUrl: '' });
const order = (gymnasts: Gymnast[], sort: StatSort, event: 'all' | 'vault', season = {}, highs = new Map<number, ClubHighs>()) =>
    [...gymnasts].sort((a, b) => compareStats(a, b, sort, event, season as SeasonStats, highs)).map((g) => g.id);

describe('sorting the live draft’s pool', () => {
    it('adds up NQS over the events, or uses the one that’s picked', () => {
        const pool = [gymnast(1), gymnast(2, events(9.95, null, null, null)), gymnast(3, events(9.8))];
        expect(order(pool, 'nqs', 'all')).toEqual([3, 2, 1]);
        expect(order(pool, 'nqs', 'vault')).toEqual([2, 3, 1]);
    });
    it('sorts by median, and by nothing for someone without one', () => {
        expect(order([gymnast(1), gymnast(2), gymnast(3)], 'median', 'vault', { 2: { vault: { median: 9.7 } }, 3: { vault: { median: 9.9 } } })).toEqual([3, 2, 1]);
    });
    it('puts Level 9 after Level 10, and no club scores last', () => {
        const highs = new Map([[2, club('9', 39.5)], [3, club('10', null, events(9.9, null, null, null))], [4, club('10', 38.1)]]);
        expect(order([gymnast(1), gymnast(2), gymnast(3), gymnast(4)], 'club', 'all', {}, highs)).toEqual([4, 3, 2, 1]);
    });
    it('shows the score it sorts by', () => {
        const g = gymnast(1, events(9.8));
        expect(rowStats(g, 'nqs', 'all', null, undefined, true)?.aa).toBeCloseTo(39.2);
        expect(rowStats(g, 'nqs', 'all', null, undefined, false)).toBeUndefined();
        expect(rowStats(g, 'club', 'all', null, club('9', 39.5), false)?.single).toEqual({ score: '39.50 AA', label: 'Level 9 high' });
        const ten = rowStats(g, 'club', 'all', null, club('10', 38.1), false);
        expect([ten?.aa, ten?.single]).toEqual([38.1, undefined]);
        expect(rowStats(g, 'club', 'all', null, undefined, true)?.none).toBe('No Level 10 high');
    });
});
