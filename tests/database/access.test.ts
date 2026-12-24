import { beforeAll, describe, expect, it } from 'vitest';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person, player: Person, league: any, team: any;

beforeAll(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
    player = await addPlayer(t.db, 'Player');
    league = await addLeague(t.db, host);
    team = await addTeam(t.db, league, player);
});

const refused = (who: Person | null, sql: string, params: unknown[] = []) => expect(t.as(who, sql, params), sql).rejects.toThrow(/permission denied|row-level security|Only|Admins/i);

describe('people can’t', () => {
    it('give themselves a role or rename someone else', async () => {
        await refused(player, `update profiles set role = 'admin' where id = $1`, [player.id]);
        await refused(player, `update profiles set display_name = 'x'`);
    });
    it('write scores or change gymnasts', async () => {
        await refused(player, `insert into scores (gymnast_id, event, season_year, week_number, score) values (1, 'vault', 2027, 1, 10)`);
        await t.as(player, 'update gymnasts set season_average = 1 where id = 1');
        expect(Number(await t.value('select season_average from gymnasts where id = 1'))).toBe(9.95);
        await refused(player, 'select admin_delete_meet(1)');
    });
    it('change a league they don’t host', async () => {
        await refused(player, `select update_league_settings($1, '{"name": "Mine now"}')`, [league.id]);
        await refused(player, 'select run_autodraft_now($1)', [league.id]);
        await t.as(host, `select update_league_settings($1, '{"name": "Renamed"}')`, [league.id]);
        expect(await t.value('select name from leagues where id = $1', [league.id])).toBe('Renamed');
    });
    it('run the scheduled jobs', async () => {
        for (const job of ['process_due_waivers()', 'process_due_autodrafts()', 'process_live_drafts()', `run_autodraft_internal(${league.id})`]) await refused(host, `select ${job}`);
    });
    it('change someone else’s team', async () => {
        await t.as(host, `update league_members set team_name = 'x' where id = $1`, [team.id]);
        await t.as(host, 'delete from league_members where id = $1', [team.id]);
        expect(await t.value('select team_name from league_members where id = $1', [team.id])).toBe(team.name);
    });
});

it('logged out, everything is read-only', async () => {
    const { rows } = await t.db.query(`select table_name, privilege_type from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public' and privilege_type in ('INSERT', 'UPDATE', 'DELETE') and table_name <> 'feedback'`);
    expect(rows).toEqual([]);
    expect((await t.as(null, 'select id from ncaa_teams limit 5'))).toHaveLength(5);
});

it('every table has row rules turned on', async () => {
    const { rows } = await t.db.query(`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity`);
    expect(rows).toEqual([]);
});

it('joining a league takes its invite code, and only the host can see it', async () => {
    const newcomer = await addPlayer(t.db, 'Newcomer');
    await expect(t.as(newcomer, `insert into league_members (league_id, user_id, team_name) values ($1, $2, 'Sneaky')`, [league.id, newcomer.id])).rejects.toThrow(/row-level security/);
    await refused(newcomer, 'select join_code from leagues');
    const join = (code: string) => t.as(newcomer, `select join_league($1, 'New Team', '#dc2626', '#f5f5fa')`, [code]);
    await expect(join('NOTACODE')).rejects.toThrow('No league has that code');
    await join(league.join_code);
    expect(await t.value('select count(*)::int from league_members where league_id = $1 and user_id = $2', [league.id, newcomer.id])).toBe(1);
    expect(await t.as(newcomer, 'select * from my_invite_codes()')).toEqual([]);
    expect(await t.as(host, 'select join_code from my_invite_codes()')).toEqual([{ join_code: league.join_code }]);
});

describe('members only', () => {
    it('keeps someone outside the Discord server out where it’s on, and lets members in', async () => {
        const outsider = await addPlayer(t.db, 'Outsider', { member: false });
        const access = async (who: Person, testSite: boolean) => (await t.as(who, 'select my_access() as a', [], { testSite }))[0].a;
        await t.db.query(`update membership_settings set live_mode = 'off', test_mode = 'on'`);
        expect(await access(outsider, true)).toMatchObject({ mode: 'on', out: true });
        expect(await access(player, true)).toMatchObject({ mode: 'on', out: false });
        expect(await access(outsider, false)).toMatchObject({ mode: 'off', out: false });
        const create = (testSite: boolean) =>
            t.as(outsider, `insert into leagues (name, join_code, commissioner_id) values ('L', $2, $1)`, [outsider.id, testSite ? 'OUTA' : 'OUTB'], { testSite });
        await expect(create(true)).rejects.toThrow(/only for members/);
        await create(false);
    });
});

it('League History records rule changes and teams that leave', async () => {
    const quitter = await addPlayer(t.db, 'Quitter');
    const theirs = await addTeam(t.db, league, quitter, 'Quitting Team');
    await t.db.query('insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, 90)', [league.id, theirs.id]);
    await t.as(host, `select update_league_settings($1, '{"roster_size": 7}')`, [league.id]);
    await t.as(quitter, 'delete from league_members where id = $1', [theirs.id]);
    const { rows } = await t.db.query(`select kind, changes from league_transactions where league_id = $1 and kind in ('rules', 'left') order by id desc limit 2`, [league.id]);
    expect(rows).toEqual([
        { kind: 'left', changes: [{ what: 'left', team: 'Quitting Team', gymnasts: 1 }] },
        { kind: 'rules', changes: [{ what: 'roster_size', from: 5, to: 7 }] }
    ]);
});

it('feedback needs a login, and only under your own name', async () => {
    const [me, other] = [await addPlayer(t.db, 'Me'), await addPlayer(t.db, 'Other')];
    const send = (who: Person | null, id: string | null) => t.as(who, `insert into feedback (user_id, page_path, message) values ($1, '/faq', 'Hi')`, [id]);
    await expect(send(null, null)).rejects.toThrow('permission denied');
    await expect(send(me, other.id)).rejects.toThrow('row-level security');
    await send(me, me.id);
    expect(await t.value('select count(*)::int from feedback where user_id = $1', [me.id])).toBe(1);
});
