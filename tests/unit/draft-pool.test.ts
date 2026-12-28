import { expect, it } from 'vitest';
import type { Gymnast } from '../../frontend/src/lib/api';
import { checkPool, inPool, joinParts, partsOf, poolLabel, poolLimitReason, poolRule, poolShort, poolWords, schoolClash, schoolsOf, siteChoice, without } from '../../frontend/src/lib/draftPool';

const FRESHMEN = 'freshmen';
const ONE_PER_SCHOOL = 'one_per_school';
const ALL = 'freshmen+division:II+conference:SEC+one_per_school';

let id = 0;
const g = (school: number, classYear = 'SO') =>
    ({ id: ++id, firstName: 'Gymnast', lastName: String(id), classYear, events: {}, team: { id: school, shortName: `School ${school}`, conference: school < 3 ? 'SEC' : null, division: school === 9 ? 'Div II' : 'Div I' } }) as unknown as Gymnast;

it('knows who is in each kind of draft pool', () => {
    expect([g(1, 'FR'), g(1, 'R-FR'), g(1, 'JR')].map((x) => inPool(x, FRESHMEN))).toEqual([true, true, false]);
    expect([g(1), g(9)].map((x) => inPool(x, 'conference:SEC'))).toEqual([true, false]);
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

it('parts narrow by class and add up by school', () => {
    expect([g(1, 'FR'), g(9, 'FR'), g(5, 'FR'), g(1)].map((x) => inPool(x, ALL))).toEqual([true, true, false, false]);
    expect([g(1), g(9), g(5)].map((x) => inPool(x, 'conference:SEC+division:II'))).toEqual([true, true, false]);
    expect([null, FRESHMEN, 'conference:Big Ten', ALL].map((l) => joinParts(partsOf(l)))).toEqual([null, FRESHMEN, 'conference:Big Ten', ALL]);
});

it('says every kind of limit in plain words', () => {
    expect([null, FRESHMEN, 'conference:SEC', ONE_PER_SCHOOL, 'freshmen+conference:Big Ten+conference:SEC', ALL].map(poolLabel)).toEqual([
        'Everyone',
        'Freshmen only',
        'SEC only',
        'One gymnast per school',
        'Big Ten and SEC freshmen only',
        'Division II and SEC freshmen only, with one gymnast per school'
    ]);
    expect(poolWords('freshmen+conference:SEC')).toBe('SEC freshmen only');
    expect(poolRule('division:I+one_per_school')).toBe('This league’s draft pool is Division I only, and each team can have one gymnast per school');
    expect(poolRule(ONE_PER_SCHOOL)).toBe('Each team can have one gymnast per school');
    expect(poolLimitReason('division:I+one_per_school')).toBe('the draft pool is Division I only, and each team can have one gymnast per school');
    expect(siteChoice(ALL)).toBe(siteChoice(FRESHMEN));
});

it('a pool that is too small says what would fit', () => {
    const everyone = Array.from({ length: 21 }, () => g(1, 'FR'));
    const check = checkPool('freshmen+conference:SEC', everyone, { rosterSize: 20, countScore: 5, teams: 3 });
    expect(check).toMatchObject({ ok: false, fits: 7, count: '21 freshmen, you need 60', text: 'There are only 21 SEC freshmen, and 3 teams of 20 need 60.' });
    expect(checkPool('freshmen', everyone, { rosterSize: 7, countScore: 5, teams: 3 }).warning).toBe('That leaves nobody to pick up on waivers.');
    expect(checkPool('freshmen', everyone, { rosterSize: 7, countScore: 5, teams: 0 }).warning).toBeNull();
});

it('a list of gymnasts leaves in only those, with the other parts on top', () => {
    const [a, b, c] = [g(1), g(9), g(1, 'FR')];
    const list = `only:${a.id},${c.id}`;
    expect([a, b, c].map((x) => inPool(x, list))).toEqual([true, false, true]);
    expect([a, b, c].map((x) => inPool(x, `freshmen+${list}`))).toEqual([false, false, true]);
    expect([list, `freshmen+one_per_school+${list}`].map((l) => joinParts(partsOf(l)))).toEqual([list, `freshmen+one_per_school+${list}`]);
    expect(poolLabel(list)).toBe('A list of 2 gymnasts');
    expect(poolRule(`${list}+one_per_school`)).toBe('This league’s draft pool is a list of 2 gymnasts, and each team can have one gymnast per school');
    expect(poolWords(`freshmen+conference:SEC+${list}`)).toBe('SEC freshmen only, from a list of 2 gymnasts');
    expect(checkPool(list, [a, b, c], { rosterSize: 5, countScore: 1, teams: 2 }).text).toBe('There are only 2 gymnasts, and 2 teams of 5 need 10.');
});

it('single schools add up with divisions and conferences', () => {
    const limit = 'conference:SEC+school:School 5';
    expect([g(1), g(5), g(6)].map((x) => inPool(x, limit))).toEqual([true, true, false]);
    expect(joinParts(partsOf(`freshmen+${limit}+one_per_school`))).toBe(`freshmen+${limit}+one_per_school`);
    expect(schoolsOf([g(5), g(1), g(5)]).map((t) => t.shortName)).toEqual(['School 1', 'School 5']);
    const many = (n: number) => Array.from({ length: n }, (_, i) => `school:S${i}`).join('+');
    expect(['school:Utah', 'school:LSU+school:Utah', `freshmen+${limit}`, many(4), many(5), `freshmen+${many(5)}`, `conference:SEC+${many(6)}+one_per_school`].map(poolLabel)).toEqual([
        'Utah only',
        'LSU and Utah only',
        'SEC and School 5 freshmen only',
        'S0, S1, S2 and S3 only',
        'Gymnasts from 5 schools only',
        'Freshmen from 5 schools only',
        'Gymnasts from SEC and 6 other schools only, with one gymnast per school'
    ]);
    expect([null, 'one_per_school', 'freshmen+conference:SEC+one_per_school', many(3), 'division:I+conference:SEC+school:Utah', 'only:1,2'].map(poolShort)).toEqual(['Anyone', '1 per school', 'Freshmen, SEC, 1 per school', '3 schools', 'Division I and 2 more', 'List of 2']);
    // Longer ones are cut down to fit one line.
    expect(['division:I+conference:SEC+one_per_school', `${many(5)}+one_per_school`].map(poolShort)).toEqual(['Division I +1, 1 per school', '5 schools, 1 per school']);
    expect(checkPool('school:School 5', [g(5), g(6)], { rosterSize: 5, countScore: 1, teams: 2 }).text).toBe('There are only 1 School 5 gymnasts, and 2 teams of 5 need 10.');
});

it('a leftover league leaves out one player’s other teams, and never saves them', () => {
    const [a, b, c] = [g(1), g(1), g(9)];
    const mine = without('conference:SEC+leftovers', [a.id, 999]);
    expect([a, b, c].map((x) => inPool(x, mine))).toEqual([false, true, false]);
    expect([a, b, c].map((x) => inPool(x, 'conference:SEC+leftovers'))).toEqual([true, true, false]);
    expect(without('conference:SEC', [a.id])).toBe('conference:SEC');
    expect(without('leftovers', [])).toBe('leftovers');
    expect(joinParts(partsOf(mine))).toBe('conference:SEC+leftovers');
    expect(['leftovers', mine, 'one_per_school+leftovers'].map(poolLabel)).toEqual([
        'Leftover league: anyone who isn’t on your other teams',
        'Leftover league: SEC only, minus anyone on your other teams',
        'Leftover league: anyone who isn’t on your other teams, with one gymnast per school'
    ]);
    expect(poolRule('leftovers', 'this player’s')).toBe('Leftover league: gymnasts on this player’s other teams are hidden');
    expect(['leftovers', 'freshmen+leftovers'].map(poolShort)).toEqual(['Leftovers', 'Freshmen, leftovers']);
    expect(poolLimitReason('conference:SEC+leftovers')).toBe('the draft pool is SEC only');
    const everyone = Array.from({ length: 300 }, () => g(1));
    const check = (teams: number) => checkPool('leftovers', everyone, { rosterSize: 20, countScore: 5, teams });
    expect(check(3)).toMatchObject({ ok: true, warning: null, text: 'Up to 300 gymnasts, fewer for anyone with other teams.' });
    expect(check(8).warning).toMatch(/could run out/);
});
