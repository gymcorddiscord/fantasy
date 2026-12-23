import { expect, it } from 'vitest';
import type { Gymnast } from '../../frontend/src/lib/api';
import { checkPool, conferenceLimit, FRESHMEN, inPool, ONE_PER_SCHOOL, schoolClash } from '../../frontend/src/lib/draftPool';

let id = 0;
const g = (school: number, classYear = 'SO') =>
    ({ id: ++id, firstName: 'Gymnast', lastName: String(id), classYear, events: {}, team: { id: school, shortName: `School ${school}`, conference: school < 3 ? 'SEC' : null } }) as unknown as Gymnast;

it('knows who is in each kind of draft pool', () => {
    expect([g(1, 'FR'), g(1, 'R-FR'), g(1, 'JR')].map((x) => inPool(x, FRESHMEN))).toEqual([true, true, false]);
    expect([g(1), g(9)].map((x) => inPool(x, conferenceLimit('SEC')))).toEqual([true, false]);
    expect([g(1, 'FR'), g(9)].every((x) => inPool(x, ONE_PER_SCHOOL) && inPool(x, null))).toBe(true);
});

it('one per school: says who clashes, and only then', () => {
    const [a, b, c] = [g(1), g(1), g(2)];
    expect(schoolClash(ONE_PER_SCHOOL, [a], [c])).toBeNull();
    expect(schoolClash(null, [a], [b])).toBeNull();
    expect(schoolClash(ONE_PER_SCHOOL, [a, c], [b])).toMatch(/both from School 1/);
    expect(schoolClash(ONE_PER_SCHOOL, [], [a, b])).toMatch(/both from School 1/);
});

it('one per school: room for as many teams as the smallest school they’d need has gymnasts', () => {
    // Schools of 4, 3, 3 and 1.
    const everyone = [1, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4].map((s) => g(s));
    const check = (rosterSize: number, teams = 0) => checkPool(ONE_PER_SCHOOL, everyone, { rosterSize, countScore: 1, teams });
    expect(check(3).text).toMatch(/Enough schools for 3 teams of 3/);
    expect(check(3, 4).ok).toBe(false);
    expect(check(4).ok).toBe(false);
    expect(check(5).ok).toBe(false);
});
