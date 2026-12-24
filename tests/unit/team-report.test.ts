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
        expect(teamReport(rosters, 1, 1, new Map(), true).highlights[0]).toMatchObject({ label: 'Most drafted school', detail: '2 picks' });
    });

    test('has no ranks while no other team has gymnasts', () => {
        const r = teamReport(new Map([[1, rosters.get(1)!]]), 1, 1, new Map());
        expect(r.ranked).toBe(false);
        expect(labels(r)).toEqual(['Most gymnasts from', 'Top all-arounder']);
    });

    test('lists the gymnasts of a team without college scores, best club high first', () => {
        const team = [gymnast(5, null), gymnast(6, null), gymnast(7, null)];
        const r = teamReport(new Map([[1, team]]), 1, 2, new Map([[6, high(38.5)], [7, high(39.4)]]));
        expect(r.unscored.map((g) => `${g.name} ${g.score}`)).toEqual(['G7 39.40 AA', 'G6 38.50 AA', 'G5 –']);
        expect(teamReport(rosters, 1, 1, new Map()).unscored).toEqual([]);
    });
});
