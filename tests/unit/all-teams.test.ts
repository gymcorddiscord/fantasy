import { describe, expect, it } from 'vitest';
import { draftHeadline, draftingStats, LOGOS, placeColumns, preseasonHeadline, preseasonPlaces, seasonHeadline, seasonSoFar, type Counted, type Place } from '../../frontend/src/lib/allTeams';
import type { Gymnast, LeagueMembership } from '../../frontend/src/lib/api';
import { LOGO_BOUNDS } from '../../frontend/src/lib/logoBounds';
import { logoCloud } from '../../frontend/src/lib/logoCloud';
import type { TeamWeek } from '../../frontend/src/lib/standings';

const member = (id: number, league: object = {}) =>
    ({ id, leagueId: id, userId: 'me', teamName: `Team ${id}`, isPlaying: true, league: { countScore: 2, firstWeek: 1, practiceAndDrop: false, poolLimit: null, format: 'solo', sideNames: null, placedBy: 'players', ...league } }) as unknown as LeagueMembership;
const school = (name: string, conference = 'SEC') => ({ id: name.length, shortName: name, conference }) as Gymnast['team'];
const all = (v: number | null) => ({ vault: v, bars: v, beam: v, floor: v });
const gymnast = (id: number, team = school('Oak'), average: number | null = 9.8, classYear = 'SO') =>
    ({ id, firstName: 'G', lastName: String(id), classYear, team, eventAverages: all(average), events: { ...all(1), allAround: true }, injuryStatus: 'healthy' }) as unknown as Gymnast;
const week = (total: number, scored = 1): TeamWeek => ({ total, byEvent: { vault: total, bars: 0, beam: 0, floor: 0 }, dropped: 0, counted: 1, scored, selections: 1 });

describe('what you drafted', () => {
    const [oak, elm, ash] = [school('Oak'), school('Elm', 'Big Ten'), school('Ash', 'ACC')];
    it('counts picks for schools, and each gymnast once for the rest', () => {
        const facts = new Map([[1, { state: 'Texas', elite: true, major: 'Biology' }], [2, { state: 'Texas', elite: false, major: null }], [3, { state: null, elite: false, major: 'biology' }]]);
        const d = draftingStats([{ m: member(1), picks: [gymnast(1, oak, 9, 'R-FR'), gymnast(2, elm)] }, { m: member(2), picks: [gymnast(1, oak, 9, 'R-FR'), gymnast(3, oak)] }, { m: member(3), picks: [] }], facts);
        expect(d).toMatchObject({ teams: 2, picks: 4, different: 3, freshmen: 1, elite: 1, states: [{ name: 'Texas', n: 2 }], allStates: [{ name: 'Texas', n: 2 }], major: { name: 'Biology', n: 2 } });
        expect(d.schools.map((x) => [x.team.shortName, x.n])).toEqual([['Oak', 3], ['Elm', 1]]);
        expect(d.conferences).toEqual([{ name: 'SEC', n: 3 }, { name: 'Big Ten', n: 1 }]);
        expect(d.repeated.map((x) => [x.g.id, x.teams.length])).toEqual([[1, 2]]);
        expect(draftHeadline(d)).toEqual({ title: 'You drafted Oak the most', detail: '3 of your 4 picks' });
    });
    const head = (...picks: Gymnast['team'][]) => draftHeadline(draftingStats([{ m: member(1), picks: picks.map((t, i) => gymnast(i + 1, t)) }], new Map()));
    it('names up to two schools, and none when more are level', () => {
        expect(head(oak, oak, elm, elm, ash)).toEqual({ title: 'You drafted Elm and Oak the most', detail: '2 picks each' });
        expect(head(oak, oak, elm, elm, ash, ash)).toEqual({ title: 'You drafted from 3 different schools', detail: 'Never more than 2 picks from one school' });
        expect(head(oak, elm)).toEqual({ title: 'You drafted from 2 different schools', detail: 'One pick from each' });
        expect(head(oak, oak)).toEqual({ title: 'You only drafted Oak', detail: '2 picks' });
    });
    it('keeps every conference when only one would be left over', () => {
        const five = ['A', 'B', 'C', 'D', 'E'].map((c) => school(c, c));
        const stats = (teams: Gymnast['team'][]) => draftingStats([{ m: member(1), picks: teams.map((t, i) => gymnast(i + 1, t)) }], new Map()).conferences.map((c) => c.name);
        expect(stats(five)).toEqual(['A', 'B', 'C', 'D', 'E']);
        expect(stats([...five, school('F', 'F')])).toEqual(['A', 'B', 'C', 'D', 'Others']);
    });
    const withLogo = (slug: string) => ({ ...school(slug), logoUrl: `logos/${slug}.png` });
    const slugs = Object.keys(LOGO_BOUNDS);
    const cloudOf = (picks: number[], width: number, big?: number) => logoCloud(picks.map((n, i) => ({ team: withLogo(slugs[(i * 7) % slugs.length]), n })), width, big);
    it('packs logos without one covering another or leaving the edge', () => {
        for (const [width, big] of [[288, 1], [700, 1], [968, 1.5]])
            for (const picks of [Array.from({ length: 25 }, (_, i) => 20 - Math.floor(i / 2)), Array(25).fill(1), Array(LOGOS).fill(2), [4, 4, 4, 4, 4, 4, 3, 2, 1, 1, 1, 1], [9, 5, 1], [2]]) {
                const { spots, height } = cloudOf(picks, width, big);
                expect(spots).toHaveLength(picks.length);
                // Ties don't make it long.
                if (picks.length <= LOGOS && width > 300) expect(height).toBeLessThanOrEqual(400 * big);
                for (const s of spots) expect(s.x >= -0.01 && s.x + s.size <= width + 0.01).toBe(true);
                const seen = spots.map((s) => s.seen);
                for (const s of seen) expect(s.x >= -0.01 && s.x + s.w <= width + 0.01 && s.y >= -0.01 && s.y + s.h <= height + 0.01).toBe(true);
                seen.forEach((a, i) => seen.slice(i + 1).forEach((b) => expect(a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y).toBe(true)));
            }
    });
    it('makes the most drafted schools clearly bigger, and equal picks about equal', () => {
        const teams = ['minnesota', 'washington', 'lsu', 'stanford', 'iowa'].map(withLogo);
        const { spots } = logoCloud(teams.map((team, i) => ({ team, n: [24, 24, 16, 16, 8][i] })), 328);
        const side = spots.map((s) => Math.sqrt(s.seen.w * s.seen.h));
        expect(Math.abs(side[0] / side[1] - 1)).toBeLessThan(0.1);
        expect(Math.abs(side[2] / side[3] - 1)).toBeLessThan(0.1);
        expect(side[0]).toBeGreaterThan(side[2] * 2);
        expect(side[2]).toBeGreaterThan(side[4] * 1.2);
    });
});

describe('before there are scores', () => {
    const teams = (league: number, ids: number[], group: (number | null)[] = []) => ids.map((id, i) => ({ id, leagueId: league, group: group[i] ?? null }));
    it('ranks by scoring potential, and compares only leagues that count the same number of scores', () => {
        const mine = [member(1), member(2), member(3, { countScore: 1 })];
        const rosters = new Map([[1, [gymnast(1, undefined, 9.9)]], [11, [gymnast(2, undefined, 9.8)]], [2, [gymnast(3, undefined, 9.5)]], [12, [gymnast(4, undefined, 9.6)]], [3, [gymnast(5, undefined, 9.7)]]]);
        const p = preseasonPlaces(mine, [...teams(1, [1, 11]), ...teams(2, [2, 12]), ...teams(3, [3])], rosters, new Map());
        // The third has nobody else in it, so there's no place.
        expect(p.places.map((x) => [x.rank, x.of])).toEqual([[1, 2], [2, 2], [null, 1]]);
        expect(p.strongest.map((x) => [x.place.m.id, x.total])).toEqual([[1, 39.6], [2, 38]]);
        expect(preseasonHeadline(p)).toBe('You have the strongest team in 1 league');
    });
    it('goes by Level 10 highs in a league of freshmen, and by both teams’ sum in Duel and Versus', () => {
        const highs = new Map([[1, { level: '10', events: all(9.5), aa: 38, sourceUrl: '' }], [2, { level: '10', events: all(9.7), aa: 38.8, sourceUrl: '' }]]);
        const one = (id: number) => [gymnast(id, undefined, null)];
        expect(preseasonPlaces([member(1, { poolLimit: 'freshmen' })], teams(1, [1, 11]), new Map([[1, one(1)], [11, one(2)]]), highs)).toMatchObject({ level10: true, strongest: [], places: [{ rank: 2 }] });
        const rosters = new Map([[1, [gymnast(1, undefined, 9)]], [11, [gymnast(2, undefined, 9.9)]], [12, [gymnast(3, undefined, 9.4)]], [13, [gymnast(4, undefined, 9.4)]]]);
        const placed = (format: string, groups: number[]) => preseasonPlaces([member(1, { format })], teams(1, [1, 11, 12, 13], groups), rosters, new Map()).places[0];
        expect(placed('versus', [1, 1, 2, 2])).toMatchObject({ rank: null, side: 'ahead' });
        expect(placed('duel', [1, 2, 1, 2])).toMatchObject({ rank: 2, of: 2, pair: true });
    });
});

describe('the season so far', () => {
    const at = { week: 3, finished: 3, standingsLive: false, over: false };
    const weeks = (x: Record<number, number[]>) => new Map(Object.entries(x).map(([id, t]) => [Number(id), new Map(t.map((n, i) => [i + 1, week(n, n ? 1 : 0)]))]));
    const two = (league: number) => [{ id: league, leagueId: league, group: null }, { id: league + 10, leagueId: league, group: null }];
    const counted = (x: Partial<Counted>): Counted => ({ memberId: 1, week: 2, event: 'vault', gymnastId: 1, score: 9.9, ...x });
    it('is nothing until someone has a score', () => {
        expect(seasonSoFar([member(1)], two(1), weeks({ 1: [0], 11: [0] }), [], at)).toBeNull();
    });
    it('follows the Leaderboard: practice and the dropped week don’t count', () => {
        const mine = [member(1, { practiceAndDrop: true }), member(2)];
        const x = seasonSoFar(mine, [...two(1), ...two(2)], weeks({ 1: [90, 5, 20], 11: [10, 15, 15], 2: [30, 30, 30], 12: [40, 20, 31] }), [], at)!;
        // League 1: 20 against 15. League 2: 90 against 91, and one week each way counts as a win.
        expect(x.places.map((p) => p.rank)).toEqual([1, 2]);
        expect(x.wins).toBe(1 + 1);
        expect(x.practice).toBe(0);
        expect(seasonHeadline(x).title).toBe('You’re in 1st place in 1 league');
        expect(seasonHeadline({ ...x, over: true }, 'I').title).toBe('I finished 1st in 1 of my 2 leagues');
    });
    it('finds the best finished week among leagues that count the same number of scores', () => {
        const mine = [member(1), member(2), member(3, { countScore: 5 })];
        const x = seasonSoFar(mine, [...two(1), ...two(2), ...two(3)], weeks({ 1: [10, 30, 90], 2: [20, 0, 5], 3: [200, 200, 200] }), [], { ...at, finished: 2 })!;
        expect(x.live).toBe(true);
        expect(x.best).toMatchObject({ week: 2, total: 30, countScore: 2, weeks: [{ week: 1, team: 10, average: 15 }, { week: 2, team: 30, average: 30 }] });
        expect(x.best!.m.id).toBe(1);
    });
    it('never picks a practice week as the best one', () => {
        const mine = [member(1, { practiceAndDrop: true }), member(2)];
        const sums = weeks({ 1: [90, 20], 2: [30, 10] });
        const x = seasonSoFar(mine, [...two(1), ...two(2)], sums, [], { ...at, week: 2, finished: 2 })!;
        expect(x.best).toMatchObject({ week: 1, total: 30, weeks: [{ week: 1, team: 30, average: 30 }, { week: 2, team: 10, average: 15 }] });
        expect(x.best!.m.id).toBe(2);
        expect(seasonSoFar([mine[0]], two(1), sums, [], { ...at, week: 1, finished: 1 })!.best).toBeNull();
    });
    it('adds a gymnast up across teams, and counts a 10 once', () => {
        const mine = [member(1, { practiceAndDrop: true }), member(2)];
        const rows = [counted({ week: 1, gymnastId: 9, score: 10 }), counted({ score: 10 }), counted({ memberId: 2, score: 10 }), counted({ event: 'beam' }), counted({ gymnastId: 2 })];
        const x = seasonSoFar(mine, [...two(1), ...two(2)], weeks({ 1: [1, 1, 1], 2: [1, 1, 1] }), rows, at)!;
        // Practice adds no points, but a 10 is a 10.
        expect(x.scorers).toEqual([{ gymnastId: 1, points: 29.9, teams: 2 }, { gymnastId: 2, points: 9.9, teams: 1 }]);
        expect(x.tens).toBe(2);
    });
    it('compares sides in Versus, and doesn’t lead with a place in the bottom half', () => {
        const four = [1, 1, 2, 2].map((group, i) => ({ id: [1, 11, 12, 13][i], leagueId: 1, group }));
        const side = seasonSoFar([member(1, { format: 'versus' })], four, weeks({ 1: [1], 11: [9], 12: [4], 13: [4] }), [], { ...at, week: 1, finished: 1 })!;
        expect(side.places[0]).toMatchObject({ rank: null, side: 'ahead' });
        expect(seasonHeadline(side).title).toBe('Your side is ahead in 1 league');
        const last = seasonSoFar([member(1)], [...two(1), { id: 12, leagueId: 1, group: null }], weeks({ 1: [1], 11: [9], 12: [4] }), [], { ...at, week: 1, finished: 1 })!;
        expect(seasonHeadline(last)).toEqual({ title: 'Your best week so far is 1.000', detail: 'Team 1, Week 1', best: true });
    });
});

it('puts places in up to six columns, from your best one', () => {
    const place = (id: number, rank: number | null) => ({ m: member(id), rank, of: 12, pair: false, side: null }) as Place;
    expect(placeColumns([place(1, 3), place(2, 9), place(3, 4), place(4, null), place(5, 8), place(6, 3)]).map((c) => [c.label, c.leagues.length])).toEqual([['3rd', 2], ['4th', 1], ['5th', 0], ['6th', 0], ['7th', 0], ['8th+', 2]]);
    expect(placeColumns([place(1, 1), place(2, 2)]).map((c) => c.label)).toEqual(['1st', '2nd']);
});
