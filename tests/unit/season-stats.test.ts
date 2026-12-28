import { expect, it, vi } from 'vitest';
import type { Gymnast } from '../../frontend/src/lib/api';
import type { GymnastSeason } from '../../frontend/src/lib/seasonStats';

vi.mock('../../frontend/src/lib/supabase', () => ({ supabase: {} }));
const { buildRows, sortRows } = await import('../../frontend/src/lib/seasonStats');
const { hits, last3, summarizeScores } = await import('../../frontend/src/lib/gymnastScores');

const gymnast = (id: number, nqs: number | null = null) => ({ id, firstName: 'G', lastName: String.fromCharCode(64 + id), team: { id: id === 5 ? 2 : 1 }, eventNqs: { vault: nqs, bars: null, beam: null, floor: null } }) as Gymnast;
const season = (events: number[][], days = 4, teamMeets: number | null = 5): GymnastSeason => ({ events: events.map(summarizeScores), nqs: [null, null, null, null], days, teamMeets });
const club = { level: '10', season: 2026, sourceUrl: '', events: Object.fromEntries(['vault', 'bars', 'beam', 'floor'].map((e) => [e, { nqs: null, average: 9.99, last: 9.9, meets: 3 }])) } as any;

const people = [1, 2, 3, 4, 5].map((id) => gymnast(id));
const stats = new Map([
    [1, season([[9.9, 9.95], [9.8], [9.8], [9.8]])],
    [2, season([[9.95, 9.9], [9.7], [9.9], [9.8]])],
    [3, season([[10, 10, 10], [], [], []], 3, null)]
]);
const build = (training = new Map<number, (number | null)[]>(), who = people, year = 2026) => buildRows(who, year, { gymnasts: stats, training }, new Map([[1, club], [4, club]]), new Map());
const order = (sort: Parameters<typeof sortRows>[1], rows = build()) => sortRows([...rows.values()], sort).map((r) => r.g.id);

it('counts the big scores and works out the share of meets', () => {
    const one = build().get(1)!;
    expect([one.values.n99[0], one.values.n995[0], one.values.n99[1], one.all.n99]).toEqual([2, 1, 0, 2]);
    expect([one.values.meets[0], one.all.meets]).toEqual([40, 80]);
    expect(build().get(3)!.values.meets).toEqual([null, null, null, null]);
    expect(build().get(3)!.all.average).toBeNull();
});

it('ranks by average, shares ties, and leaves club scores out', () => {
    const rows = build();
    expect([1, 2, 3, 4, 5].map((id) => rows.get(id)!.values.rank[0])).toEqual([2, 2, 1, null, null]);
    // 9.925 + 9.8 × 3 and 9.925 + 9.7 + 9.9 + 9.8 are the same all-around.
    expect([rows.get(1)!.all.rank, rows.get(2)!.all.rank, rows.get(3)!.all.rank]).toEqual([1, 1, null]);
});

it('shows club scores only for someone without college ones', () => {
    const rows = build();
    expect(rows.get(1)!.club).toBeUndefined();
    expect(rows.get(4)!.values.average[0]).toBe(9.99);
    // A saved 2026 NQS counts as college, but not in another season.
    const four = [gymnast(4, 9.8)];
    expect(build(undefined, four).get(4)!.club).toBeUndefined();
    expect(build(undefined, four, 2027).get(4)!.club).toBe(club);
});

it('sorts college before club and nobody last, both ways', () => {
    expect(order({ stat: 'average', event: 0, dir: 'desc' })).toEqual([3, 1, 2, 4, 5]);
    expect(order({ stat: 'average', event: 0, dir: 'asc' })).toEqual([1, 2, 3, 4, 5]);
    // All-around: everyone with four events comes before a higher single event.
    expect(order({ stat: 'average', event: 'all', dir: 'desc' })).toEqual([1, 2, 3, 4, 5]);
    expect(order({ stat: 'n99', event: 'all', dir: 'desc' })).toEqual([2, 3, 1, 5, 4]);
    expect(order({ stat: 'name', event: 'all', dir: 'desc' })).toEqual([5, 4, 3, 2, 1]);
});

it('puts January after December when sorting by training', () => {
    const rows = build(new Map([[1, [12, null, null, null]], [2, [1, null, null, null]], [5, [9, 9, null, null]]]));
    expect(order({ stat: 'training', event: 0, dir: 'desc' }, rows).slice(0, 3)).toEqual([2, 1, 5]);
    expect(order({ stat: 'training', event: 'all', dir: 'desc' }, rows).slice(0, 3)).toEqual([5, 2, 1]);
});

it('ranks each school on its own, from 3 scores up', () => {
    const scores = (...xs: number[]) => season([xs, [], [], []]);
    const who = [1, 2, 3, 4, 5].map((id) => gymnast(id));
    const by = new Map([[1, scores(9.8, 9.8, 9.8)], [2, scores(9.9, 9.9, 9.9)], [3, scores(10, 10)], [5, scores(9.7, 9.7, 9.7)]]);
    const rows = buildRows(who, 2026, { gymnasts: by, training: new Map() }, new Map(), new Map());
    // 3 has the best average but only two scores, and 5 is alone at her school.
    expect([1, 2, 3, 4, 5].map((id) => rows.get(id)!.values.teamRank[0])).toEqual([2, 1, null, null, 1]);
    // The best place comes first.
    expect(order({ stat: 'teamRank', event: 0, dir: 'desc' }, rows).slice(0, 3)).toEqual([2, 5, 1]);
});

it('shows how much she improved, and only a dash if she didn\u2019t', () => {
    const by = new Map([[1, season([[9.7, 9.7, 9.9, 9.9], [9.9, 9.9, 9.7, 9.7], [9.8, 9.8, 9.8, 9.8], [9.9]])]]);
    const one = buildRows([gymnast(1)], 2026, { gymnasts: by, training: new Map() }, new Map(), new Map()).get(1)!;
    expect(one.values.improving[0]).toBeCloseTo(0.2);
    expect(one.values.improving.slice(1)).toEqual([null, 0, null]);
    expect(one.all.improving).toBe(1);
});

it('adds up the best three, two and one events, and only for someone with that many', () => {
    const rows = build();
    expect(rows.get(1)!.values.best).toEqual([29.525, 19.725, 9.925]);
    expect(rows.get(3)!.values.best).toEqual([null, null, 10]);
    expect(rows.get(5)!.values.best).toEqual([null, null, null]);
    // Gymnast 2 has the best three. Gymnast 3 has one event: after the full totals, before club scores.
    expect(order({ stat: 'best', event: 0, dir: 'desc' })).toEqual([2, 1, 3, 4, 5]);
    expect(order({ stat: 'best', event: 2, dir: 'desc' })).toEqual([3, 1, 2, 4, 5]);
});

it('counts a hit from 0.15 under her own median, and needs five scores', () => {
    // Median 9.8: exactly 0.15 under is a hit, a little more isn't, and a great score is.
    expect(hits([9.8, 9.65, 9.6475, 10, 9.8])).toBe(4);
    // Between 9.7875 and 9.8 the median is 9.79375, so 9.6425 misses by a hair.
    expect(hits([9.7875, 9.8, 9.9, 9.9, 9.6425, 9.645])).toBe(5);
    expect(hits([9.8, 9.8, 9.8, 9.8])).toBeNull();
    const rows = buildRows([gymnast(1)], 2026, { gymnasts: new Map([[1, season([[9.8, 9.8, 9.8, 9.8, 9.2], [9.9, 9.9, 9.9, 9.9, 9.9], [9.9], []])]]), training: new Map() }, new Map(), new Map());
    expect(rows.get(1)!.values.hit).toEqual([80, 100, null, null]);
    expect(rows.get(1)!.all.hit).toBe(90);
});

it('averages the last three scores, like the database does for Lineups', () => {
    expect(last3([9.1, 9.8, 9.85, 9.9])).toBe(9.85);
    // 9.8125 rounds up, as in the database.
    expect(last3([9.8, 9.825])).toBe(9.813);
    expect(last3([])).toBeNull();
});
