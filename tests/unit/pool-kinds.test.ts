import { beforeEach, expect, it, vi } from 'vitest';
import type { Gymnast } from '../../frontend/src/lib/api';

const rpc = vi.fn();
vi.mock('../../frontend/src/lib/supabase', () => ({ supabase: { rpc } }));

let id = 0;
const g = (classYear: string, events: number, school = 1) => {
    const [vault, bars, beam, floor] = [0, 1, 2, 3].map((i) => (i < events ? 9.8 : null));
    return { id: ++id, classYear, eventAverages: { vault, bars, beam, floor }, events: {}, team: { id: school, shortName: `School ${school}`, conference: school < 3 ? 'SEC' : 'ACC', division: 'Div I' } } as unknown as Gymnast;
};
const fifth = g('R-5TH', 2), moved = g('JR', 4, 5), both = g('5TH', 0), fresh = g('FR', 0), elite = g('SO', 1);
const all = [fifth, moved, both, fresh, elite];
/** Fresh every time, because the types stay loaded. */
const load = async () => {
    vi.resetModules();
    return { ...(await import('../../frontend/src/lib/draftPool')), ...(await import('../../frontend/src/lib/kinds')) };
};
beforeEach(() => rpc.mockReset().mockResolvedValue({ data: { transfers: [moved.id, both.id], abroad: [], elite: [elite.id] }, error: null }));

it('being one of the types is enough, and a school narrows them', async () => {
    const { factsFor, inPool, mostTeams } = await load();
    const who = (limit: string) => all.filter((x) => inPool(x, limit));
    // Until the types have loaded, nobody is hidden or dropped from a saved list, and a league doesn't look full.
    expect(who('any:class:5TH,transfers')).toEqual(all);
    expect(await mostTeams({ poolLimit: 'any:elite', rosterSize: 20, format: 'solo' })).toBe(50);
    await factsFor([null, 'any:class:5TH,transfers']);
    expect(who('any:class:5TH,transfers')).toEqual([fifth, moved, both]);
    expect(who('any:class:5TH,transfers+conference:SEC')).toEqual([fifth, both]);
    expect(who('any:freshmen,class:SO')).toEqual([fresh, elite]);
    expect(who('any:events:4,events:2')).toEqual([fifth, moved]);
    expect(who('any:elite,abroad')).toEqual([elite]);
});

it('only asks who transferred when a league needs it, once, and again after it failed', async () => {
    const { factsFor, factsReady } = await load();
    await factsFor([null, undefined, 'freshmen', 'any:class:SO,class:JR', 'school:Transfers U']);
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValueOnce({ data: null, error: new Error('offline') });
    await factsFor(['any:elite,abroad']);
    expect(factsReady('any:elite,abroad')).toBe(false);
    await Promise.all([factsFor(['any:elite,abroad']), factsFor(['any:freshmen,transfers'])]);
    await factsFor(['any:transfers']);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(factsReady('any:elite,abroad')).toBe(true);
});

it('gives up on a connection that hangs, so the page can open', async () => {
    vi.useFakeTimers();
    const { factsFor, factsReady } = await load();
    rpc.mockReturnValueOnce(new Promise(() => {}));
    const waiting = factsFor(['any:transfers']);
    await vi.advanceTimersByTimeAsync(8000);
    await waiting;
    expect(factsReady('any:transfers')).toBe(false);
    await factsFor(['any:transfers']);
    expect(factsReady('any:transfers')).toBe(true);
    vi.useRealTimers();
});

it('saves the types in one part and in one order, and only freshmen as freshmen', async () => {
    const { joinParts, partsOf } = await load();
    const save = (kinds: string[], schools: string[] = []) => joinParts({ ...partsOf(null), kinds, schools });
    expect(save(['transfers', 'class:5TH'])).toBe('any:class:5TH,transfers');
    expect(save(['freshmen'], ['conference:SEC'])).toBe('freshmen+conference:SEC');
    expect(save(['class:SO', 'freshmen'])).toBe('any:freshmen,class:SO');
    expect(partsOf('any:freshmen,class:SO')).toMatchObject({ freshmen: false, kinds: ['freshmen', 'class:SO'] });
    for (const limit of ['any:class:5TH,transfers+division:I+leftovers', 'any:elite']) expect(joinParts(partsOf(limit))).toBe(limit);
});

it('says them in plain words, everywhere a limit is said', async () => {
    const { poolLabel, poolRule } = await load();
    const { nameIdeas, themeIdea } = await import('../../frontend/src/lib/leagueIdeas');
    expect(['any:class:5TH,transfers', 'any:abroad', 'any:transfers+conference:SEC', 'any:freshmen,transfers+conference:SEC+school:Utah', 'any:elite,abroad+only:1,2'].map(poolLabel)).toEqual([
        '5th years and transfers only',
        'International gymnasts only',
        'SEC transfers only',
        'Only SEC or Utah gymnasts who are freshmen or transfers',
        'Former elites and international gymnasts only, from a list of 2 gymnasts'
    ]);
    expect(poolRule('any:freshmen,transfers+conference:SEC')).toBe('This league’s draft pool is only SEC gymnasts who are freshmen or transfers');
    expect(nameIdeas({ way: 'live', limit: 'any:class:5TH,transfers' })[0]).toBe('5th Years + Transfers Draft');
    expect(nameIdeas({ way: 'live', limit: 'any:freshmen,class:SO,class:JR' })[0]).toBe('Handpicked Live Draft');
    expect(themeIdea('any:class:5TH,transfers')).toBe('5th years and transfers only');
});
