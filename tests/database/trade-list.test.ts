import { randomUUID } from 'node:crypto';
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

it('takes 15 at once, and saves none of 16', async () => {
    const every = (adds: number, drops: number) => Array.from({ length: adds * drops }, (_, i) => [C + (i % adds), 11 + Math.floor(i / adds)] as [number, number]);
    await expect(submit(player, team, every(4, 4))).rejects.toThrow(/15 pending/);
    const count = async () => Number((await t.db.query('select count(*) from waiver_claims where league_member_id = $1', [team.id])).rows[0].count);
    expect(await count()).toBe(0);
    await submit(player, team, every(3, 5));
    expect(await count()).toBe(15);
});
