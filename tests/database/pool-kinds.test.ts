import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, expect, it } from 'vitest';
import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

// Made-up data: gymnast n is a freshman, sophomore, junior or senior when n % 4 is 0, 1, 2 or 3. mix() makes some transfers and so on.
const t = useDatabase();
let host: Person;
const run = (sql: string, args: unknown[] = []) => t.db.query(sql, args);
const call = async (who: Person, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const change = (league: any, patch: object) => call(host, 'update_league_settings', league.id, JSON.stringify(patch));
const pool = async (limit: string | null): Promise<number[]> => (await run('select id::int from pool_gymnasts($1) where id <= 300 order by 1', [limit])).rows.map((r: any) => r.id);
const at = async (where: string): Promise<number[]> => (await run(`select g.id::int from gymnasts g join ncaa_teams s on s.id = g.ncaa_team_id where g.id <= 300 and (${where}) order by 1`)).rows.map((r: any) => r.id);
const LIMIT = 'any:class:5TH,transfers';

beforeAll(async () => {
    await run('delete from gymnast_transfers');
    await run('insert into gymnast_transfers select n * 10 from generate_series(1, 6) n');
    await run('delete from gymnast_facts');
    await run("insert into gymnast_facts (gymnast_id, home_state, home_country, elite) values (1, 'Texas', null, true), (2, null, 'Canada', false), (3, null, null, false)");
    // 5th years: 3, 7, 11 up to 79, and a redshirt.
    await run("update gymnasts set class_year = case when id = 7 then 'R-5TH' else '5TH' end where id % 4 = 3 and id < 80");
});
beforeEach(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
});

it('being one of the types is enough, and schools narrow them', async () => {
    const all = Array.from({ length: 300 }, (_, i) => i + 1);
    const fifth = (n: number) => n % 4 === 3 && n < 80;
    const moved = (n: number) => n % 10 === 0 && n <= 60;
    expect(await pool('any:freshmen,class:SO')).toEqual(all.filter((n) => n % 4 < 2));
    expect(await pool(LIMIT)).toEqual(all.filter((n) => fifth(n) || moved(n)));
    expect(await pool('any:elite,abroad')).toEqual([1, 2]);
    expect(await pool('any:events:4,events:3')).toEqual(await at('num_nonnulls(vault_avg, bars_avg, beam_avg, floor_avg) >= 3'));
    const here = await at("s.conference = 'Conference 1' or s.short_name = 'Amberly'");
    expect(await pool('any:class:JR,class:SR+conference:Conference 1+school:Amberly')).toEqual(here.filter((n) => n % 4 === 2 || (n % 4 === 3 && !fifth(n))));
    // What was there before stays the same: theme parts together still mean all of them.
    expect(await pool('freshmen+transfers')).toEqual([20, 40, 60]);
    expect(await pool(null)).toHaveLength(300);
});

it('refuses types it doesn’t know, twice, none, or two ways of saying it', async () => {
    const league = await addLeague(t.db, host, { draft_style: 'autodraft', roster_size: 5 });
    for (const bad of ['any:', 'any:freshmen', 'any:injured,transfers', 'any:class:SO,class:SO', 'any:class:so', 'any:class:SO,', 'any:transfers+any:elite', 'freshmen+any:transfers', 'transfers', 'class:SO', "any:elite,' or true --"])
        await expect(change(league, { pool_limit: bad }), bad).rejects.toThrow('Pick a conference or division from the list');
    await expect(change(league, { pool_limit: 'any:elite,abroad' })).rejects.toThrow('need 10');
    await change(league, { pool_limit: LIMIT });
    expect(await t.value('select pool_limit from leagues where id = $1', [league.id])).toBe(LIMIT);
    await expect(change(league, { every_team: ['class:SR'] })).rejects.toThrow("One of each doesn't work with only some types");
    await expect(change(league, { round_themes: [{ t: LIMIT, n: 'Both' }, {}, {}, {}, {}] })).rejects.toThrow('pick a theme from the list');
    // Theme rounds still go with it.
    await change(league, { round_themes: [{ t: 'transfers', n: 'Transfers' }, {}, {}, {}, {}] });
    await expect(change(league, { round_themes: [{ t: 'freshmen', n: 'Freshmen' }, {}, {}, {}, {}], pool_limit: 'any:class:SO,class:JR' })).rejects.toThrow('Nobody in the draft pool fits round 1');
});

it.each(['autodraft', 'live'])('%s: picks, moves and trades follow the types', async (style) => {
    const league = await addLeague(t.db, host, { draft_style: style, draft_order: 'snake', pool_limit: LIMIT, roster_size: 8, trade_mode: 'waiver' });
    const teams = [league.host, await addTeam(t.db, league, await addPlayer(t.db))];
    const fits = new Set(await pool(LIMIT));
    await call(host, 'save_draft_list', league.host.id, [4, 20]);
    if (style === 'autodraft') await call(host, 'run_autodraft_now', league.id);
    else {
        await call(host, 'live_draft_start', league.id);
        await expect(call(host, 'live_draft_pick', league.id, 0, 4)).rejects.toThrow();
        await run('insert into live_draft_seats (league_member_id, seen_at) select id, now() from league_members where league_id = $1 on conflict (league_member_id) do update set seen_at = now()', [league.id]);
        for (let i = 0; i < 16; i++) await run('select live_draft_autopick($1)', [league.id]);
    }
    for (const x of teams) {
        const r = (await roster(t.db, x)) as number[];
        expect(r).toHaveLength(8);
        expect(r.every((id) => fits.has(id))).toBe(true);
    }
    expect(await roster(t.db, league.host)).toContain(20);
    expect(await t.value('select trade_request_problem($1, $2, $3, $4)', [league.id, league.host.id, [], [4]])).toContain("isn't in this league's draft pool");
    await expect(change(league, { pool_limit: '' })).rejects.toThrow("can't change");
});

it('browsers can’t ask the pool functions anything', async () => {
    for (const f of [`pool_gymnasts('${LIMIT}')`, `pool_limit_ok('${LIMIT}')`]) await expect(t.as(host, `select ${f}`), f).rejects.toThrow('permission denied');
});

it('can be undone, but not while a league uses it', async () => {
    const read = (name: string) => readFileSync(new URL(`../../db/migrations/${name}.sql`, import.meta.url), 'utf8');
    const defs = () => t.value("select string_agg(pg_get_functiondef(oid) || coalesce(proacl::text, ''), '' order by proname) from pg_proc where proname in ('pool_gymnasts', 'pool_limit_ok', 'theme_ok', 'guard_every_team')");
    const now = await defs();
    await addLeague(t.db, host, { draft_style: 'autodraft', pool_limit: LIMIT, roster_size: 5 });
    await expect(run(read('20270503_pool_kinds_UNDO'))).rejects.toThrow('several types');
    await run('rollback');
    await run("delete from leagues where pool_limit like '%any:%'");
    // The types added later come off first.
    await run(read('20270514_more_themes_UNDO'));
    await run(read('20270503_pool_kinds_UNDO'));
    await expect(addLeague(t.db, host, { draft_style: 'autodraft', pool_limit: LIMIT, roster_size: 5 })).rejects.toThrow('Pick a conference');
    await run(read('20270503_pool_kinds'));
    await run(read('20270514_more_themes'));
    expect(await defs()).toBe(now);
});
