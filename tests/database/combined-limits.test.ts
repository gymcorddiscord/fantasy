import { beforeEach, expect, it } from 'vitest';
import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

// Made-up data: gymnast 4, 8, 12... are freshmen, 300 gymnasts take turns in 10 schools, and school n has conference and division (n % 3) + 1.
const t = useDatabase();
let host: Person;
const call = async (who: Person, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const change = (league: any, patch: object) => call(host, 'update_league_settings', league.id, JSON.stringify(patch));
const limitOf = (league: any) => t.value('select pool_limit from leagues where id = $1', [league.id]);
const pool = async (limit: string | null): Promise<number[]> => (await t.db.query('select id::int from pool_gymnasts($1) where id <= 300 order by 1', [limit])).rows.map((r: any) => r.id);
const facts = async () => new Map((await t.db.query('select g.id::int, g.ncaa_team_id::int s, t.conference c, t.division d from gymnasts g join ncaa_teams t on t.id = g.ncaa_team_id')).rows.map((r: any) => [r.id, r]));
const schoolsOf = async (ids: number[]) => { const f = await facts(); return ids.map((id) => f.get(id)!.s); };

beforeEach(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
});

it('the parts narrow and widen the pool the right way', async () => {
    const f = await facts();
    const all = await pool(null);
    const is = (test: (r: any, id: number) => boolean) => all.filter((id) => test(f.get(id), id));
    expect(await pool('freshmen')).toEqual(is((_, id) => id % 4 === 0));
    expect(await pool('conference:Conference 1')).toEqual(is((r) => r.c === 'Conference 1'));
    expect(await pool('one_per_school')).toEqual(all);
    expect(await pool('conference:Conference 1+conference:Conference 2')).toEqual(is((r) => r.c !== 'Conference 3'));
    expect(await pool('division:II')).toEqual(is((r) => r.d === 'Div II'));
    expect(await pool('division:I')).toEqual(is((r) => r.d === 'Div I'));
    expect(await pool('division:I+conference:Conference 2')).toEqual(is((r) => r.d === 'Div I' || r.c === 'Conference 2'));
    expect(await pool('freshmen+division:I+conference:Conference 2+one_per_school')).toEqual(is((r, id) => id % 4 === 0 && (r.d === 'Div I' || r.c === 'Conference 2')));
});

it('refuses anything that is not on the list, twice the same, or too small', async () => {
    const league = await addLeague(t.db, host, { draft_style: 'autodraft', roster_size: 10 });
    for (const bad of ['conference:Nope', 'freshmen+conference:Nope', 'freshmen+', '+', 'freshmen+freshmen', 'division:IV', 'division:', 'conference:Independent', 'bogus', 'Freshmen', 'freshmen+x'.repeat(500)]) {
        await expect(change(league, { pool_limit: bad }), bad).rejects.toThrow('Pick a conference or division from the list');
    }
    await addTeam(t.db, league, await addPlayer(t.db));
    // One gymnast from each of these few schools can't fill a team of 10.
    await expect(change(league, { pool_limit: 'freshmen+conference:Conference 1+conference:Conference 2+one_per_school' })).rejects.toThrow('no room for 2 teams of 10');
    expect(await limitOf(league)).toBeNull();
    await change(league, { pool_limit: 'freshmen+division:I+division:II' });
    expect(await limitOf(league)).toBe('freshmen+division:I+division:II');
    expect((await t.db.query("select changes from league_transactions where league_id = $1 and kind = 'rules'", [league.id])).rows[0].changes).toEqual([{ what: 'pool_limit', from: null, to: 'freshmen+division:I+division:II' }]);
    await change(league, { pool_limit: '' });
    expect(await limitOf(league)).toBeNull();
});

it.each(['autodraft', 'live'])('%s: every team follows all the parts at once', async (style) => {
    const limit = 'division:I+conference:Conference 2+one_per_school';
    const league = await addLeague(t.db, host, { draft_style: style, draft_order: 'snake', pool_limit: limit, roster_size: 5 });
    const teams = [league.host, await addTeam(t.db, league, await addPlayer(t.db)), await addTeam(t.db, league, await addPlayer(t.db))];
    const fits = new Set(await pool(limit));
    if (style === 'autodraft') {
        await call(host, 'run_autodraft_now', league.id);
    } else {
        await call(host, 'live_draft_start', league.id);
        const outside = (await pool(null)).find((id) => !fits.has(id));
        await expect(call(host, 'live_draft_pick', league.id, 0, outside)).rejects.toThrow();
        // Everyone has the page open, so the draft doesn't pause itself.
        await t.db.query('insert into live_draft_seats (league_member_id, seen_at) select id, now() from league_members where league_id = $1 on conflict (league_member_id) do update set seen_at = now()', [league.id]);
        for (let i = 0; i < 15; i++) await t.db.query('select live_draft_autopick($1)', [league.id]);
    }
    for (const x of teams) {
        const r = (await roster(t.db, x)) as number[];
        expect(r).toHaveLength(5);
        expect(r.every((id) => fits.has(id))).toBe(true);
        expect(new Set(await schoolsOf(r)).size).toBe(5);
    }
});

it('browsers can’t ask the pool functions anything', async () => {
    for (const f of ["pool_gymnasts('freshmen')", "pool_has('a', 'a')", "pool_limit_ok('freshmen')"]) await expect(t.as(host, `select ${f}`), f).rejects.toThrow('permission denied');
});

it('freshmen with something else still go by club all-around, and a small pool caps the league', async () => {
    const limit = 'freshmen+conference:Conference 1';
    const [a, b] = await pool(limit);
    await t.db.query('create temp table kept as select id, season_average from gymnasts');
    await t.db.query('update gymnasts set season_average = null where id % 4 = 0');
    await t.db.query("insert into gymnast_club_highs (gymnast_id, level, aa, source_url) values ($1, '10', 38.1, 'x'), ($2, '10', 39.2, 'x') on conflict do nothing", [a, b]);
    const league = await addLeague(t.db, host, { draft_style: 'autodraft', draft_order: 'fixed', pool_limit: limit, roster_size: 5 });
    const jo = await addTeam(t.db, league, await addPlayer(t.db));
    expect(await t.value('select league_team_limit(l) from leagues l where id = $1', [league.id])).toBe(Math.floor((await t.value('select pool_size($1)', [limit])) / 5));
    await call(host, 'run_autodraft_now', league.id);
    expect((await roster(t.db, league.host))[0]).toBe(b);
    expect((await roster(t.db, jo))[0]).not.toBe(b);
    await t.db.query('update gymnasts g set season_average = k.season_average from kept k where k.id = g.id');
});
