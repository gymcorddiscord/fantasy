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

    test('adds Level 10 highs for freshmen only when asked, on every team', () => {
        const events = (v: number) => ({ vault: v, bars: v, beam: v, floor: v });
        const club = new Map<number, ClubHighs>([
            [1, { ...high(39.6), events: events(9.9) }], // Has college scores, so those count.
            [5, { ...high(39.2), events: events(9.8) }],
            [6, { ...high(39.6), events: events(9.9) }],
            [7, { ...high(39.6), level: '9', events: events(9.95) }]
        ]);
        const league = new Map([[1, [gymnast(1, 9.7), gymnast(5, null), gymnast(7, null)]], [2, [gymnast(3, 9.6), gymnast(6, null)]]]);
        expect(teamReport(league, 1, 2, club).total).toMatchObject({ score: 38.8, rank: 1 });
        const r = teamReport(league, 1, 2, club, { addClubHighs: true });
        expect(r.total).toMatchObject({ score: 78, rank: 1 });
        expect(teamReport(league, 2, 2, club, { addClubHighs: true }).total).toMatchObject({ score: 78, rank: 1 });
        expect([...r.fromClub].map((g) => g.id)).toEqual([5]);
        // Four club highs added up aren't an all-around score.
        expect(r.highlights.find((h) => h.label === 'Top all-arounder')).toMatchObject({ name: 'A G1' });
        // A team of only freshmen gets a total from it.
        expect(teamReport(new Map([[1, [gymnast(5, null)]]]), 1, 1, club, { addClubHighs: true })).toMatchObject({ unscored: [], total: { score: 39.2 } });
    });

    test('a freshman league goes by Level 10 highs', () => {
        const events = (v: number) => ({ vault: v, bars: v, beam: v, floor: v });
        const club = new Map([
            [5, { ...high(39.1), events: events(9.8) }],
            [6, { ...high(39.4), events: events(9.9) }],
            [7, { ...high(39.9), level: '9', events: events(9.95) }]
        ]);
        const freshmen = new Map([
            [1, [gymnast(5, null), gymnast(7, null), gymnast(8, null)]],
            [2, [gymnast(6, null)]]
        ]);
        const r = teamReport(freshmen, 1, 2, club, { score: 'club' });
        // Her highs at different meets add up for the team, but the Level 9 ones don't count.
        expect(r.total).toMatchObject({ score: 39.2, rank: 2 });
        expect(r.mine.events.vault).toMatchObject({ up: 1, unscored: 1, short: 0 });
        expect(r.unscored).toEqual([]);
        expect(r.highlights.find((h) => h.label === 'Top all-arounder')?.detail).toBe('39.10 AA');
        expect(labels(r)).not.toContain('Top freshman');
        // Nobody with a Level 10 high: their names, not twenty empty spots.
        expect(teamReport(new Map([[1, [gymnast(8, null)]]]), 1, 2, club, { score: 'club' }).unscored).toHaveLength(1);
    });
});
