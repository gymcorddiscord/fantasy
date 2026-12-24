import { describe, expect, test } from 'vitest';
import type { Gymnast } from '../../frontend/src/lib/api';
import type { ClubHighs } from '../../frontend/src/lib/clubHighs';
import { teamReport } from '../../frontend/src/lib/teamReport';

const gymnast = (id: number, average: number | null, school = id) =>
    ({
        id,
        firstName: 'A',
        lastName: `G${id}`,
        team: { id: school, slug: `s${school}`, shortName: `School ${school}` },
        events: {},
        eventAverages: { vault: average, bars: average, beam: average, floor: average }
    }) as unknown as Gymnast;
const high = (aa: number): ClubHighs => ({ level: '10', events: { vault: null, bars: null, beam: null, floor: null }, aa, sourceUrl: '' });
const labels = (r: ReturnType<typeof teamReport>) => r.highlights.map((h) => h.label);

describe('the picture of a team', () => {
    const rosters = new Map([
        [1, [gymnast(1, 9.8, 1), gymnast(2, 9.7, 1)]],
        [2, [gymnast(3, 9.9)]],
        [3, [gymnast(4, 9.5)]]
    ]);

    test('ranks a team in its league', () => {
        const r = teamReport(rosters, 1, 1, new Map());
        expect(r.total).toMatchObject({ score: 39.2, rank: 2 });
        expect(r.ranked).toBe(true);
        expect(labels(r)).toEqual(['Most gymnasts from', 'Best event', 'Top all-arounder']);
        expect(r.highlights[0].detail).toBe('2 gymnasts');
    });

    test('talks about picks only right after a draft', () => {
        expect(teamReport(rosters, 1, 1, new Map(), { drafted: true }).highlights[0]).toMatchObject({ label: 'Most drafted school', detail: '2 picks' });
    });

    test('has no ranks while no other team has gymnasts', () => {
        const r = teamReport(new Map([[1, rosters.get(1)!]]), 1, 1, new Map());
        expect(r.ranked).toBe(false);
        expect(r.highlights.every((h) => h.rank === undefined)).toBe(true);
    });

    test('without ranks, the best event is the highest score', () => {
        const uneven = (id: number, vault: number, bars: number) => ({ ...gymnast(id, null), eventAverages: { vault, bars, beam: null, floor: null } }) as Gymnast;
        const league = new Map([[1, [uneven(1, 9.7, 9.8)]], [2, [uneven(2, 9.5, 9.9)]]]);
        const best = (ranks: boolean) => teamReport(league, 1, 1, new Map(), { ranks }).highlights.find((h) => h.label === 'Best event');
        expect(best(true)).toMatchObject({ name: 'Vault', rank: 1 });
        expect(best(false)).toMatchObject({ name: 'Bars', rank: undefined });
    });

    test('uses the chosen kind of score, for every team', () => {
        const nqs = (g: Gymnast, v: number | null) => ({ ...g, eventNqs: { vault: v, bars: v, beam: v, floor: v } }) as Gymnast;
        const league = new Map([[1, [nqs(gymnast(1, 9.8), 9.7), nqs(gymnast(2, 9.9), null)]], [2, [nqs(gymnast(3, 9.6), 9.75)]]]);
        expect(teamReport(league, 1, 1, new Map()).total).toMatchObject({ score: 39.6, rank: 1 });
        const r = teamReport(league, 1, 1, new Map(), { score: 'nqs' });
        expect(r.total).toMatchObject({ score: 38.8, rank: 2 });
        expect(r.highlights.find((h) => h.label === 'Top all-arounder')).toMatchObject({ name: 'A G1', detail: '38.80 AA' });
        // Nobody has an NQS: still a team with college scores, so its events stay.
        const none = teamReport(new Map([[1, [nqs(gymnast(1, 9.8), null)]]]), 1, 1, new Map(), { score: 'nqs' });
        expect(none.unscored).toEqual([]);
        expect(none.mine.events.vault).toMatchObject({ score: 0, unscored: 1 });
    });

    test('lists the gymnasts of a team without college scores, best club high first', () => {
        const team = [gymnast(5, null), gymnast(6, null), gymnast(7, null)];
        const r = teamReport(new Map([[1, team]]), 1, 2, new Map([[6, high(38.5)], [7, high(39.4)]]));
        expect(r.unscored.map((g) => `${g.name} ${g.detail}`)).toEqual(['G7 39.40 AA', 'G6 38.50 AA', 'G5 –']);
        expect(teamReport(rosters, 1, 1, new Map()).unscored).toEqual([]);
    });
});
