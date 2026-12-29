import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeEach, expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer, addTeam, putUp, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

/** A trade list is every gymnast wanted for every possible drop, saved as waiver claims in one insert. */
const t = useDatabase();
const [C, D] = [100, 101]; // nobody has them
let host: Person, player: Person, league: any, team: any;

beforeEach(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
    player = await addPlayer(t.db, 'Player');
    league = await addLeague(t.db, host, { waiver_priority: 'reverse_fixed' });
    team = await addTeam(t.db, league, player);
    await addGymnasts(t.db, league.host, [1, 2, 3, 4, 5]);
    await addGymnasts(t.db, team, [11, 12, 13, 14, 15]);
    await putUp(t.db, league.host, 1, 'vault', [1]); // the host leads, so the player goes first
    await t.setNow('2027-01-26T17:00:00Z');
});

const submit = (who: Person, mine: any, trades: [number, number][]) =>
    t.as(who, `insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank) values ${trades.map(([a, d], i) => `(${league.id}, ${mine.id}, ${a}, ${d}, ${i + 1})`).join(', ')}`, []);
const run = () => t.as(host, 'select process_waivers_now($1, $2)', [league.id, randomUUID()]);
const has = async (m: any) => (await roster(t.db, m)).sort((a: number, b: number) => a - b);

it('both wanted gymnasts are free: both trades go through, each drop used once', async () => {
    await submit(player, team, [[C, 11], [D, 11], [C, 12], [D, 12]]);
    await run();
    expect(await has(team)).toEqual([13, 14, 15, C, D]);
});

it('one of them went to another team: the other comes in for the first drop only', async () => {
    await submit(player, team, [[C, 15]]);
    await submit(host, league.host, [[C, 1], [D, 1], [C, 2], [D, 2]]);
    await run();
    expect(await has(league.host)).toEqual([2, 3, 4, 5, D]);
});

it('two wanted for one drop: only the first', async () => {
    await submit(player, team, [[C, 11], [D, 11]]);
    await run();
    expect(await has(team)).toEqual([12, 13, 14, 15, C]);
});

it('goes by the player’s own order', async () => {
    await submit(player, team, [[D, 12], [C, 12], [C, 11], [D, 11]]);
    await run();
    const { rows } = await t.db.query("select add_gymnast_id::int a, drop_gymnast_id::int d from waiver_claims where league_member_id = $1 and status = 'won' order by rank", [team.id]);
    expect(rows).toEqual([{ a: D, d: 12 }, { a: C, d: 11 }]);
});

const waiting = async (m: any) => (await t.db.query("select add_gymnast_id::int a, drop_gymnast_id::int d from waiver_claims where league_member_id = $1 and status = 'pending' order by rank, id", [m.id])).rows.map((r: any) => [r.a, r.d]);
const every = (adds: number, drops: number, from = C) => Array.from({ length: adds * drops }, (_, i) => [from + (i % adds), 11 + Math.floor(i / adds)] as [number, number]);

it('takes a long list, and only a safety stop at 100', async () => {
    await submit(player, team, every(19, 5));
    expect(await waiting(team)).toHaveLength(95);
    // All or nothing: none of the 10 are saved.
    await expect(submit(player, team, every(2, 5, 130))).rejects.toThrow('Your trade list can hold up to 100 trades. Remove some to add more.');
    expect(await waiting(team)).toHaveLength(95);
    await submit(player, team, every(1, 5, 130));
    // A trade on a full list can still be changed.
    await t.as(player, 'update waiver_claims set drop_gymnast_id = null where league_member_id = $1 and add_gymnast_id = 130 and drop_gymnast_id = 11', [team.id]);
    expect(await waiting(team)).toHaveLength(100);
});

it('takes a second full list the day waivers run, but not a third', async () => {
    const settle = () => t.db.query("select set_config('gymcord.privileged', 'on', false)").then(() => t.db.query("update waiver_claims set status = 'lost' where league_member_id = $1 and status = 'pending'", [team.id])).then(() => t.db.query("select set_config('gymcord.privileged', '', false)"));
    for (const from of [C, 130]) {
        await submit(player, team, every(20, 5, from));
        await settle();
    }
    await expect(submit(player, team, [[160, 11]])).rejects.toThrow('That\'s a lot of trades for one day. Try again tomorrow.');
});

it('a whole new order is saved in one go', async () => {
    await submit(player, team, [[C, 11], [D, 11], [C, 12], [D, 12]]);
    await submit(host, league.host, [[C, 1], [D, 1]]);
    const id = async (m: any) => (await t.db.query('select id::int from waiver_claims where league_member_id = $1 order by rank', [m.id])).rows.map((r: any) => r.id);
    const [a, b, c, d] = await id(team);
    const order = (who: Person | null, m: any, ids: number[]) => t.as(who, 'select order_trade_list($1, $2)', [m.id, ids]);
    // One added on another device meanwhile stays after these, and someone else's trade does nothing.
    await order(player, team, [d, a, (await id(league.host))[1], b]);
    expect(await id(team)).toEqual([d, a, b, c]);
    expect(await waiting(league.host)).toEqual([[C, 1], [D, 1]]);
    for (const [who, m] of [[host, team], [null, team]] as [Person | null, any][]) await expect(order(who, m, [a])).rejects.toThrow(/your team|permission/);
    await expect(order(player, team, Array(201).fill(a))).rejects.toThrow('too long');
    // It doesn't open the door to other changes, and still works once a gymnast on it has joined a team.
    await expect(t.as(player, "update waiver_claims set status = 'won' where id = $1", [a])).rejects.toThrow();
    await addGymnasts(t.db, await addTeam(t.db, league, await addPlayer(t.db, 'Third')), [C]);
    await order(player, team, [a, b, c, d]);
    expect(await id(team)).toEqual([a, b, c, d]);
    // What waivers settled keeps its number.
    await run();
    const before = (await t.db.query('select id, rank, status from waiver_claims order by id')).rows;
    await order(player, team, [d, c, b, a]);
    expect((await t.db.query('select id, rank, status from waiver_claims order by id')).rows).toEqual(before);
});

it('the result and dates of a trade are not the player’s to write', async () => {
    await t.as(player, "insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank, result_note, created_at) values ($1, $2, $3, 11, 1, 'mine', '2000-01-01')", [league.id, team.id, C]);
    await t.as(player, "update waiver_claims set result_note = 'mine', created_at = '2000-01-01', drop_gymnast_id = 12 where league_member_id = $1", [team.id]);
    const { rows } = await t.db.query('select result_note, drop_gymnast_id::int d, extract(year from created_at)::int y from waiver_claims where league_member_id = $1', [team.id]);
    expect(rows).toEqual([{ result_note: null, d: 12, y: 2027 }]);
});

it('two devices reordering at once don’t trip over each other', async () => {
    await submit(player, team, every(20, 5));
    const ids = (await t.db.query('select id::int from waiver_claims where league_member_id = $1 order by rank', [team.id])).rows.map((r: any) => r.id);
    const sql = 'select order_trade_list($1, $2)';
    const ends = await t.together(Array.from({ length: 8 }, (_, i) => ({ who: player, sql, params: [team.id, i % 2 ? ids : [...ids].reverse()] })));
    expect(ends.map((e: any) => e.status)).toEqual(ends.map(() => 'fulfilled'));
});

it('waivers settle 20 full lists quickly', async () => {
    const teams = [];
    for (let i = 0; i < 18; i++) teams.push(await addTeam(t.db, league, await addPlayer(t.db, `P${i}`)));
    const all = [league.host, team, ...teams];
    const owned = new Set([1, 2, 3, 4, 5, 11, 12, 13, 14, 15]);
    const free = (await t.db.query('select id::int from gymnasts where active order by id')).rows.map((r: any) => r.id).filter((g: number) => !owned.has(g));
    for (const [i, m] of teams.entries()) await addGymnasts(t.db, m, free.splice(0, 5));
    await t.db.query("select set_config('gymcord.privileged', 'on', false)");
    // Everyone wants the same 20 for each of their 5, which is the most work there can be.
    await t.db.query(`insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank)
        select $1, r.league_member_id, a.id, r.gymnast_id, row_number() over (partition by r.league_member_id order by r.gymnast_id, a.id) from roster_gymnasts r cross join unnest($2::bigint[]) a(id) where r.league_id = $1`, [league.id, free.slice(0, 20)]);
    await t.db.query("select set_config('gymcord.privileged', '', false)");
    const count = async (status: string) => Number(await t.value('select count(*) from waiver_claims where league_id = $1 and status = $2', [league.id, status]));
    expect(await count('pending')).toBe(all.length * 100);
    const start = Date.now();
    await run();
    const took = Date.now() - start;
    if (process.env.SHOW_TIMES) console.log(`20 full lists: ${took} ms`);
    expect(await count('pending')).toBe(0);
    expect(await count('won')).toBe(20);
    expect(took).toBeLessThan(6000);
});

it('can be undone', async () => {
    const file = (n: string) => t.db.query(readFileSync(new URL(`../../db/migrations/${n}.sql`, import.meta.url), 'utf8'));
    await file('20270331_no_trade_list_limit_UNDO');
    await expect(submit(player, team, every(4, 4))).rejects.toThrow(/15 pending/);
    await file('20270331_no_trade_list_limit');
    await submit(player, team, every(4, 4));
});
