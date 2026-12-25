import { readFileSync } from 'node:fs';
import { beforeEach, expect, it } from 'vitest';
import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person;
const call = async (who: Person, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const change = (league: any, patch: object) => call(host, 'update_league_settings', league.id, JSON.stringify(patch));
const limitOf = (league: any) => t.value('select pool_limit from leagues where id = $1', [league.id]);
const pool = async (limit: string | null): Promise<number[]> => (await t.db.query('select id::int from pool_gymnasts($1) order by 1', [limit])).rows.map((r: any) => r.id);
const ids = Array.from({ length: 30 }, (_, i) => 20 + i * 3);
const only = `only:${ids.join(',')}`;

beforeEach(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
});

it('only the listed gymnasts are in, and the other parts narrow it further', async () => {
    expect(await pool(only)).toEqual(ids);
    const freshmen = new Set(await pool('freshmen'));
    expect(await pool(`freshmen+${only}`)).toEqual(ids.filter((id) => freshmen.has(id)));
    expect(await pool(`${only}+one_per_school`)).toEqual(ids);
    for (const bad of ['only:', 'only:x', 'only:1,', 'only:1;2', 'only:99999999999']) expect(await pool(bad), bad).toEqual([]);
});

it('refuses a list that is not right', async () => {
    const league = await addLeague(t.db, host, { draft_style: 'autodraft', roster_size: 10 });
    for (const bad of ['only:', 'only:x', `${only},`, `${only},20`, `${only},987654321`, `${only},99999999999999999999`, `${only}+only:1`, `only:${'1,'.repeat(3000)}1`, `${only}+conference:Nope`]) {
        await expect(change(league, { pool_limit: bad }), bad.slice(0, 40)).rejects.toThrow('Pick a conference or division from the list');
    }
    await expect(change(league, { pool_limit: 'only:20,23' })).rejects.toThrow('That draft pool has 2 gymnasts');
    expect(await limitOf(league)).toBeNull();
    await change(league, { pool_limit: only });
    expect(await limitOf(league)).toBe(only);
    // 30 gymnasts are enough for 3 teams of 10, so a fourth can't join.
    expect(await t.value('select league_team_limit(l) from leagues l where id = $1', [league.id])).toBe(3);
});

it.each(['autodraft', 'live'])('%s: teams get listed gymnasts, whatever their draft list says', async (style) => {
    const league = await addLeague(t.db, host, { draft_style: style, draft_order: 'snake', pool_limit: only, roster_size: 10 });
    const teams = [league.host, await addTeam(t.db, league, await addPlayer(t.db)), await addTeam(t.db, league, await addPlayer(t.db))];
    await call(host, 'save_draft_list', league.host.id, [21, 22, ids[29], 24, ids[28]]);
    if (style === 'autodraft') await call(host, 'run_autodraft_now', league.id);
    else {
        await call(host, 'live_draft_start', league.id);
        await expect(call(host, 'live_draft_pick', league.id, 0, 21)).rejects.toThrow();
        await t.db.query('insert into live_draft_seats (league_member_id, seen_at) select id, now() from league_members where league_id = $1 on conflict (league_member_id) do update set seen_at = now()', [league.id]);
        for (let i = 0; i < 30; i++) await t.db.query('select live_draft_autopick($1)', [league.id]);
    }
    const all = (await Promise.all(teams.map((x) => roster(t.db, x)))) as number[][];
    expect(all.map((r) => r.length)).toEqual([10, 10, 10]);
    expect(all.flat().sort((a, b) => a - b)).toEqual(ids);
    expect(all[0]).toEqual(expect.arrayContaining([ids[29]]));
    // It's locked now.
    await expect(change(league, { pool_limit: '' })).rejects.toThrow("can't change");
});

it('nobody else can be added after the draft either', async () => {
    const league = await addLeague(t.db, host, { draft_style: 'autodraft', pool_limit: only, roster_size: 10 });
    await expect(t.db.query('insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, 21)', [league.id, league.host.id])).rejects.toThrow("isn't in this league's draft pool");
    expect(await t.value('select trade_request_problem($1, $2, $3, $4)', [league.id, league.host.id, [], [21]])).toContain("isn't in this league's draft pool");
    expect(await t.value('select trade_request_problem($1, $2, $3, $4)', [league.id, league.host.id, [], [20]])).toBeNull();
    await t.db.query('delete from roster_gymnasts where league_id = $1', [league.id]);
});

it('browsers can’t ask the pool functions anything', async () => {
    for (const f of [`pool_gymnasts('${only}')`, `pool_limit_ok('${only}')`]) await expect(t.as(host, `select ${f}`), f).rejects.toThrow('permission denied');
});

it('can be undone, but not while a league uses a list', async () => {
    const undo = readFileSync(new URL('../../db/migrations/20270301_listed_gymnasts_UNDO.sql', import.meta.url), 'utf8');
    const again = readFileSync(new URL('../../db/migrations/20270301_listed_gymnasts.sql', import.meta.url), 'utf8');
    await t.db.query('update leagues set pool_limit = null where pool_limit is not null and autodraft_completed_at is null and not exists (select 1 from live_drafts d where d.league_id = leagues.id)');
    const league = await addLeague(t.db, host, { draft_style: 'autodraft', pool_limit: only, roster_size: 10 });
    await expect(t.db.query(undo)).rejects.toThrow('Some leagues use a list');
    await t.db.query('rollback');
    await t.db.query('delete from leagues where pool_limit is not null');
    await t.db.query(undo);
    expect(await pool('freshmen')).not.toHaveLength(0);
    await expect(addLeague(t.db, host, { draft_style: 'autodraft', pool_limit: only, roster_size: 10 })).rejects.toThrow('Pick a conference');
    await t.db.query(again);
    expect(await pool(only)).toEqual(ids);
});
