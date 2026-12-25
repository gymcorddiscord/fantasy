import { readFileSync } from 'node:fs';
import { beforeEach, expect, it } from 'vitest';
import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

// Made-up data: 300 gymnasts take turns in 10 schools, 30 each. Amberly is in Conference 2, Cedarville in Conference 1.
const t = useDatabase();
let host: Person;
const call = async (who: Person, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const change = (league: any, patch: object) => call(host, 'update_league_settings', league.id, JSON.stringify(patch));
const pool = async (limit: string | null): Promise<number[]> => (await t.db.query('select id::int from pool_gymnasts($1) where id <= 300 order by 1', [limit])).rows.map((r: any) => r.id);
const at = async (where: string): Promise<number[]> => (await t.db.query(`select g.id::int from gymnasts g join ncaa_teams s on s.id = g.ncaa_team_id where g.id <= 300 and (${where}) order by 1`)).rows.map((r: any) => r.id);

beforeEach(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
});

it('single schools add up, with conferences too, and class narrows them', async () => {
    expect(await pool('school:Amberly')).toEqual(await at("s.short_name = 'Amberly'"));
    expect(await pool('conference:Conference 1+school:Amberly')).toEqual(await at("s.short_name = 'Amberly' or s.conference = 'Conference 1'"));
    expect(await pool('freshmen+school:Amberly+school:Dunmore')).toEqual(await at("s.short_name in ('Amberly', 'Dunmore') and g.class_year = 'FR'"));
    expect(await pool('school:Nope')).toEqual([]);
});

it('refuses schools that are not real, or too few of them', async () => {
    const league = await addLeague(t.db, host, { draft_style: 'autodraft', roster_size: 20 });
    await t.db.query("insert into ncaa_teams (slug, name, short_name) values ('empty-test', 'Empty', 'Empty') on conflict do nothing");
    for (const bad of ['school:', 'school:Nope', 'school:amberly', 'school:Empty', 'school:Amberly+school:Amberly', "school:' or true --"]) await expect(change(league, { pool_limit: bad }), bad).rejects.toThrow('Pick a conference or division from the list');
    await expect(change(league, { pool_limit: 'school:Amberly' })).rejects.toThrow(/2 teams of 20 need 40/);
    await change(league, { pool_limit: 'school:Amberly+school:Dunmore' });
    expect(await t.value('select pool_limit from leagues where id = $1', [league.id])).toBe('school:Amberly+school:Dunmore');
    expect(await t.value('select league_team_limit(l) from leagues l where id = $1', [league.id])).toBe(3);
    await expect(change(league, { roster_size: 40 })).rejects.toThrow('need 80');
});

it.each(['autodraft', 'live'])('%s: every team gets gymnasts from the picked schools only', async (style) => {
    const limit = 'school:Amberly+school:Dunmore';
    const league = await addLeague(t.db, host, { draft_style: style, draft_order: 'snake', pool_limit: limit, roster_size: 10 });
    const teams = [league.host, await addTeam(t.db, league, await addPlayer(t.db))];
    const fits = new Set(await pool(limit));
    const outside = (await pool(null)).find((id) => !fits.has(id));
    await call(host, 'save_draft_list', league.host.id, [outside]);
    if (style === 'autodraft') await call(host, 'run_autodraft_now', league.id);
    else {
        await call(host, 'live_draft_start', league.id);
        await expect(call(host, 'live_draft_pick', league.id, 0, outside)).rejects.toThrow();
        await t.db.query('insert into live_draft_seats (league_member_id, seen_at) select id, now() from league_members where league_id = $1 on conflict (league_member_id) do update set seen_at = now()', [league.id]);
        for (let i = 0; i < 20; i++) await t.db.query('select live_draft_autopick($1)', [league.id]);
    }
    for (const x of teams) {
        const r = (await roster(t.db, x)) as number[];
        expect(r).toHaveLength(10);
        expect(r.every((id) => fits.has(id))).toBe(true);
    }
    expect(await t.value('select trade_request_problem($1, $2, $3, $4)', [league.id, league.host.id, [], [outside]])).toContain("isn't in this league's draft pool");
    await expect(change(league, { pool_limit: '' })).rejects.toThrow("can't change");
});

it('browsers can’t ask the pool functions anything', async () => {
    for (const f of ["pool_gymnasts('school:Amberly')", "pool_limit_ok('school:Amberly')"]) await expect(t.as(host, `select ${f}`), f).rejects.toThrow('permission denied');
});

it('can be undone, but not while a league uses it', async () => {
    const read = (name: string) => readFileSync(new URL(`../../db/migrations/${name}.sql`, import.meta.url), 'utf8');
    const undo = read('20270303_school_limits_UNDO');
    await addLeague(t.db, host, { draft_style: 'autodraft', pool_limit: 'freshmen+school:Amberly+school:Dunmore', roster_size: 5 });
    await expect(t.db.query(undo)).rejects.toThrow('Some leagues limit the draft to single schools');
    await t.db.query('rollback');
    await t.db.query("delete from leagues where pool_limit like '%school:%'");
    await t.db.query(undo);
    await expect(addLeague(t.db, host, { draft_style: 'autodraft', pool_limit: 'school:Amberly', roster_size: 10 })).rejects.toThrow('Pick a conference');
    await t.db.query(read('20270303_school_limits'));
    expect(await pool('school:Amberly')).toHaveLength(30);
});
