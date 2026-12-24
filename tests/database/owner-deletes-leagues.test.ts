import { readFileSync } from 'node:fs';
import { beforeEach, expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let owner: Person, admin: Person, host: Person, player: Person, league: any;

const del = (who: Person | null, name = league.name) => t.as(who, 'select delete_league($1, $2)', [league.id, name]);
const list = (who: Person | null) => t.as(who, 'select * from owner_leagues()');
const amI = async (who: Person | null) => (await t.as(who, 'select am_i_site_owner() as v'))[0].v;
const left = () => t.value('select count(*)::int from leagues where id = $1', [league.id]);

beforeEach(async () => {
    await t.setNow('2027-01-26T17:00:00Z');
    owner = await addPlayer(t.db, 'Owner', { admin: true });
    admin = await addPlayer(t.db, 'Admin', { admin: true });
    host = await addPlayer(t.db, 'Host');
    player = await addPlayer(t.db, 'Player');
    await t.db.query('delete from site_owner');
    await t.db.query('insert into site_owner (user_id) values ($1)', [owner.id]);
    league = await addLeague(t.db, host);
    await addGymnasts(t.db, await addTeam(t.db, league, player), [21, 22]);
});

it('the site owner deletes someone else’s league, and a copy can be put back', async () => {
    await expect(del(owner, 'something else')).rejects.toThrow(/isn't the league's name/);
    await del(owner);
    expect(await left()).toBe(0);
    await t.db.query('select league_backups.restore($1)', [league.id]);
    expect(await left()).toBe(1);
});

it('nobody else can, not even another site admin, and hosts keep their own', async () => {
    for (const who of [admin, player, null]) await expect(del(who)).rejects.toThrow(/Only the league host|permission denied/);
    expect(await left()).toBe(1);
    await del(host);
    expect(await left()).toBe(0);
});

it('another site admin can’t get around it by making themselves the host', async () => {
    const mine = await addTeam(t.db, league, admin);
    const handOver = (who: Person) => t.as(who, 'select hand_over_league($1)', [mine.id]);
    await expect(handOver(admin)).rejects.toThrow(/Only the league host/);
    await expect(del(admin)).rejects.toThrow(/Only the league host/);
    await handOver(owner);
});

it('only the owner sees the list or is told they’re the owner', async () => {
    expect(await amI(owner)).toBe(true);
    for (const who of [admin, host, player]) {
        expect(await amI(who)).toBe(false);
        await expect(list(who)).rejects.toThrow(/Only the site owner/);
    }
    await expect(list(null)).rejects.toThrow(/permission denied/);
    await expect(amI(null)).rejects.toThrow(/permission denied/);
    await t.db.query(`insert into league_discord (league_id, post_message_id) values ($1, '1')`, [league.id]);
    const row = (await list(owner)).find((r: any) => Number(r.id) === league.id);
    expect(row).toMatchObject({ name: league.name, host_name: host.name, teams: 2, drafting: false, posted: true, mine: false, test_league: false });
});

it('nobody can look up the owner or make themselves one', async () => {
    for (const who of [owner, admin, host, null]) {
        await expect(t.as(who, 'select * from site_owner')).rejects.toThrow(/permission denied/);
        await expect(t.as(who, 'update site_owner set user_id = $1', [admin.id])).rejects.toThrow(/permission denied/);
        await expect(t.as(who, 'insert into site_owner (user_id) values ($1)', [admin.id])).rejects.toThrow(/permission denied/);
        await expect(t.as(who, 'select is_site_owner($1)', [owner.id])).rejects.toThrow(/permission denied/);
    }
});

it('stops when the owner is no longer a site admin', async () => {
    await t.db.query(`update profiles set role = 'user' where id = $1`, [owner.id]).catch(() => t.db.query(`update profiles set role = default where id = $1`, [owner.id]));
    expect(await amI(owner)).toBe(false);
    await expect(del(owner)).rejects.toThrow(/Only the league host/);
});

it('not during a live draft, and not while it’s posted on Discord', async () => {
    await t.db.query(`insert into live_drafts (league_id, phase) values ($1, 'live')`, [league.id]);
    await expect(del(owner)).rejects.toThrow(/The draft is running/);
    await t.db.query(`update live_drafts set phase = 'done' where league_id = $1`, [league.id]);
    await t.db.query(`insert into league_discord (league_id, post_message_id) values ($1, '1')`, [league.id]);
    await expect(del(owner)).rejects.toThrow(/Take the post down first/);
    expect(await left()).toBe(1);
});

it('makes the only site admin the owner, stops if there are two, and can be undone', async () => {
    const file = (f: string) => t.db.query(readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), 'utf8'));
    await file('20270220_owner_deletes_leagues_UNDO.sql');
    await del(admin); // as it was before
    await expect(file('20270220_owner_deletes_leagues.sql')).rejects.toThrow(/more than one site admin/);
    await t.db.query('rollback');
    await t.db.query(`update profiles set role = (select role from profiles where id = $2) where role = 'admin' and id <> $1`, [owner.id, host.id]);
    await file('20270220_owner_deletes_leagues.sql');
    expect(await t.value('select user_id from site_owner')).toBe(owner.id);
});
