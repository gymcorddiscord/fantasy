import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer, addTeam, putUp, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person, player: Person, other: Person, league: any, team: any, second: any;
const BEFORE = '2026-12-28T17:00:00Z';
const WEEK_4 = '2027-01-26T17:00:00Z';

async function start(settings = {}, now = WEEK_4) {
    await t.setNow(now);
    host = await addPlayer(t.db, 'Host');
    player = await addPlayer(t.db, 'Player');
    other = await addPlayer(t.db, 'Other');
    league = await addLeague(t.db, host, settings);
    team = await addTeam(t.db, league, player, 'Bad Name');
    second = await addTeam(t.db, league, other);
}
const remove = (who: Person | null, id = team.id) => t.as(who, 'select host_remove_team($1) as r', [id]).then((r: any) => r[0].r);
const rename = (who: Person | null, name: string, lock = true, id = team.id) => t.as(who, 'select host_rename_team($1, $2, $3)', [id, name, lock]);
const handOver = (who: Person | null, id = team.id) => t.as(who, 'select hand_over_league($1) as r', [id]).then((r: any) => r[0].r);
const del = (who: Person | null, name = league.name) => t.as(who, 'select delete_league($1, $2)', [league.id, name]);
const members = () => t.value('select count(*)::int from league_members where league_id = $1', [league.id]);
const lastChange = () => t.value(`select changes from league_transactions where league_id = $1 order by id desc limit 1`, [league.id]);
const join = (who: Person) => t.as(who, `select * from join_league($1, 'Back Again', '#dc2626', '#f5f5fa')`, [league.join_code]);
const drafting = (phase: string) => t.db.query('insert into live_drafts (league_id, phase) values ($1, $2) on conflict (league_id) do update set phase = $2', [league.id, phase]);

beforeEach(() => start());

it('only the league host or a site admin can use any of them', async () => {
    for (const who of [player, other, await addPlayer(t.db, 'Stranger'), null]) {
        for (const tryIt of [() => remove(who), () => rename(who, 'Mine'), () => handOver(who), () => del(who)]) await expect(tryIt()).rejects.toThrow(/Only the league host|permission denied/);
    }
    // The helpers behind them can't be called at all.
    await expect(t.as(host, `select league_for_host($1, 'x')`, [league.id])).rejects.toThrow(/permission denied/);
    await rename(await addPlayer(t.db, 'Admin', { admin: true }), 'Fixed');
    expect(await t.value('select team_name from league_members where id = $1', [team.id])).toBe('Fixed');
});

it('none of them work while the draft is running', async () => {
    await start({ draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2027-01-05T17:00:00Z' }, BEFORE);
    await drafting('live');
    for (const tryIt of [() => remove(host), () => rename(host, 'Mine'), () => handOver(host), () => del(host)]) await expect(tryIt()).rejects.toThrow(/The draft is running/);
    expect(await members()).toBe(3);
});

describe('removing a team', () => {
    it('before the draft, takes the player out and gives up the spot, and they can’t rejoin until the host says so', async () => {
        await start({ draft_style: 'autodraft', draft_order: 'snake', autodraft_start_at: '2027-01-05T17:00:00Z', max_teams: 3 }, BEFORE);
        await t.db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, 21, 1)', [team.id]);
        expect(await remove(host)).toEqual({ left: true, gymnasts: 0 });
        expect(await members()).toBe(2);
        expect(await lastChange()).toEqual([{ what: 'left', team: 'Bad Name', gymnasts: 0, by_host: true }]);
        await expect(join(player)).rejects.toThrow(/Your team was removed from this league/);
        await t.as(host, 'select restore_removed_team(id) from inactive_teams($1), lateral (select removed_id as id) x', [league.id]);
        await join(player);
        // The draft runs without a hole.
        expect(await t.value('select run_autodraft_internal($1)', [league.id])).toBe(15);
    });
    it('after the draft, frees the gymnasts and keeps past scores, and the host can undo it', async () => {
        await addGymnasts(t.db, team, [21, 22, 23]);
        for (const w of [1, 2, 3, 4]) await putUp(t.db, team, w, 'vault', [21]);
        await t.as(player, 'insert into waiver_claims (league_id, league_member_id, add_gymnast_id) values ($1, $2, 50)', [league.id, team.id]);
        const score = () => t.value('select sum(total)::float from team_week_scores where league_member_id = $1 and week_number < 4', [team.id]);
        const before = await score();
        expect(before).toBeGreaterThan(0);
        expect(await remove(host)).toEqual({ left: false, gymnasts: 3 });
        expect(await roster(t.db, team)).toEqual([]);
        expect(await score()).toBe(before);
        expect(await t.value('select count(*)::int from lineup_selections where league_member_id = $1 and week_number = 4', [team.id])).toBe(0);
        expect(await t.value('select status from waiver_claims where league_member_id = $1', [team.id])).toBe('cancelled');
        expect(await t.value('select note from league_transactions where league_id = $1 order by id desc limit 1', [league.id])).toBe('Team removed by the league host');
        expect(await t.value('select $2 = any(waiver_base_order($1))', [league.id, team.id])).toBe(false);
        await expect(remove(host)).rejects.toThrow(/already removed/);
        await expect(handOver(host)).rejects.toThrow(/needs a team/);
        // Freed gymnasts can be claimed, and everyone sees who removed the team.
        await t.as(other, 'insert into waiver_claims (league_id, league_member_id, add_gymnast_id) values ($1, $2, 21)', [league.id, second.id]);
        const seen = await t.as(player, 'select removed_id, by_host, still_free from inactive_teams($1)', [league.id]);
        expect(seen).toMatchObject([{ by_host: true, still_free: 3 }]);
        await expect(t.as(player, 'select restore_removed_team($1)', [seen[0].removed_id])).rejects.toThrow(/Only the league host/);
        await t.as(host, 'select restore_removed_team($1)', [seen[0].removed_id]);
        expect(await roster(t.db, team)).toEqual([21, 22, 23]);
    });
    it('works before the season, right after a draft, and in a league with no trades', async () => {
        await start({ trade_mode: 'none', draft_style: 'autodraft', draft_order: 'snake', autodraft_start_at: '2026-12-28T16:00:00Z' }, BEFORE);
        await t.db.query('select run_autodraft_internal($1)', [league.id]);
        expect(await remove(host)).toEqual({ left: false, gymnasts: 5 });
        await t.as(host, 'select restore_removed_team(removed_id) from inactive_teams($1)', [league.id]);
        expect(await roster(t.db, team)).toHaveLength(5);
    });
    it('a team that never did anything is taken out, even mid-season, with one History entry', async () => {
        expect(await remove(host)).toEqual({ left: true, gymnasts: 0 });
        expect(await t.value(`select count(*)::int from league_transactions where league_id = $1`, [league.id])).toBe(1);
        // Someone leaving by themselves is still recorded as before.
        await t.as(other, 'delete from league_members where id = $1', [second.id]);
        expect(await lastChange()).toEqual([{ what: 'left', team: second.name, gymnasts: 0 }]);
    });
    it('not the host’s own team, and not one that just left', async () => {
        await expect(remove(host, league.host.id)).rejects.toThrow(/own team/);
        await t.db.query('delete from league_members where id = $1', [team.id]);
        await expect(remove(host)).rejects.toThrow(/already gone/);
    });
    it('takes away the private Discord channel and opens a spot, until the team is back', async () => {
        await addGymnasts(t.db, team, [21]);
        const state = () => t.value('select discord_league_state($1)', [league.id]) as Promise<any>;
        expect((await state()).people).toContain(player.id);
        await remove(host);
        expect((await state()).people).not.toContain(player.id);
        expect((await state()).teams).toBe(2);
        await t.as(host, 'select restore_removed_team(removed_id) from inactive_teams($1)', [league.id]);
        expect((await state()).people).toContain(player.id);
        // An inactive player keeps the channel.
        await t.db.query('select remove_inactive_team($1)', [team.id]);
        expect((await state()).people).toContain(player.id);
        expect(await t.as(host, 'select by_host from inactive_teams($1)', [league.id])).toEqual([{ by_host: false }]);
    });
});

describe('renaming a team', () => {
    it('changes it everywhere, without repeating the old name, and stays changed', async () => {
        await addGymnasts(t.db, team, [21]);
        await t.as(host, 'select set_draft_order($1, $2)', [league.id, [team.id, league.host.id, second.id]]);
        await rename(host, '  Nice Name ');
        expect(await t.value('select team_name from league_members where id = $1', [team.id])).toBe('Nice Name');
        expect(await lastChange()).toEqual([{ what: 'team_name', to: 'Nice Name' }]);
        const all = await t.value(`select jsonb_agg(to_jsonb(x) || jsonb_build_object('i', (select jsonb_agg(i.*) from league_transaction_items i where i.transaction_id = x.id)))::text from league_transactions x where league_id = $1`, [league.id]);
        expect(all).toContain('Nice Name');
        expect(all).not.toContain('Bad Name');
        await expect(t.as(player, `update league_members set team_name = 'Bad Name' where id = $1`, [team.id])).rejects.toThrow(/Your league host set your team name/);
        await t.as(player, `update league_members set team_name = 'Nice Name', team_color_1 = '#000000' where id = $1`, [team.id]);
        await expect(t.as(player, 'update league_members set name_locked = false where id = $1', [team.id])).rejects.toThrow(/permission denied/);
        await rename(host, 'Nice Name', false);
        await t.as(player, `update league_members set team_name = 'My Pick' where id = $1`, [team.id]);
    });
    it('a team named like a word in the stored data doesn’t break History', async () => {
        await t.db.query(`update league_members set team_name = 'from' where id = $1`, [team.id]);
        await t.as(host, 'select set_draft_order($1, $2)', [league.id, [team.id, league.host.id, second.id]]);
        await rename(host, 'to');
        const order = (await t.value(`select changes from league_transactions where league_id = $1 and changes -> 0 ->> 'what' = 'team_order'`, [league.id])) as any;
        expect(order[0].to).toEqual(['to', 'Host Team', second.name]);
        expect(order[0].from).toContain('to');
    });
    it('follows the same rules as names players pick', async () => {
        await expect(rename(host, 'host team')).rejects.toThrow(/league_id_team_name/);
        await expect(rename(host, ' ')).rejects.toThrow(/1 to 30/);
        await expect(rename(host, 'x'.repeat(31))).rejects.toThrow(/1 to 30/);
        await expect(rename(host, 'League Host')).rejects.toThrow(/team_name_not_host_label/);
    });
});

describe('handing over the league', () => {
    it('gives the new host every tool, and the old host becomes a player', async () => {
        expect(await handOver(host)).toEqual({ left: false });
        expect(await lastChange()).toEqual([{ what: 'host', to: player.name, was: host.id }]);
        await expect(rename(host, 'Mine')).rejects.toThrow(/Only the league host/);
        expect(await t.as(host, 'select * from my_invite_codes()')).toEqual([]);
        expect(await t.as(player, 'select * from my_invite_codes()')).toHaveLength(1);
        await remove(player, league.host.id);
    });
    it('an old host without a team leaves the league, and can join it later', async () => {
        await t.db.query('delete from league_members where id = $1', [league.host.id]);
        await t.db.query(`insert into league_members (league_id, user_id, team_name, is_playing) values ($1, $2, 'League host', false)`, [league.id, host.id]);
        expect(await handOver(host)).toEqual({ left: true });
        expect(await members()).toBe(2);
        await join(host);
    });
    it('not to someone who can’t log in', async () => {
        await t.db.query('update discord_membership set is_member = false where user_id = $1', [player.id]);
        await expect(handOver(host)).rejects.toThrow(/isn't in the Gymcord Discord/);
    });
    it('two at once: one new host', async () => {
        const done = await t.together([team, second].map((x) => ({ who: host, sql: 'select hand_over_league($1)', params: [x.id] })));
        expect(done.filter((d) => d.status === 'fulfilled')).toHaveLength(1);
    });
});

describe('deleting the league', () => {
    it('needs its name, removes everything in it, and leaves a copy that can be put back', async () => {
        await addGymnasts(t.db, team, [21, 22]);
        await putUp(t.db, team, 1, 'vault', [21]);
        await t.as(player, 'insert into waiver_claims (league_id, league_member_id, add_gymnast_id) values ($1, $2, 50)', [league.id, team.id]);
        await rename(host, 'Nice Name');
        await remove(host, second.id);
        const all = () => t.value('select league_backups.read_league($1)', [league.id]) as Promise<any>;
        const before = await all();
        await expect(del(host, 'something else')).rejects.toThrow(/isn't the league's name/);
        await del(host, ` ${league.name.toUpperCase()} `);
        for (const [table, rows] of Object.entries(await all())) expect(rows, table).toEqual([]);
        await t.db.query('select league_backups.restore($1)', [league.id]);
        expect(await all()).toEqual(before);
    });
    it('not while its Discord post is up', async () => {
        await t.db.query(`insert into league_discord (league_id, post_message_id) values ($1, '1')`, [league.id]);
        await expect(del(host)).rejects.toThrow(/Take the post down first/);
        await t.db.query('update league_discord set post_message_id = null where league_id = $1', [league.id]);
        await del(host);
    });
    it('works at every stage of a live draft league', async () => {
        for (const phase of ['none', 'lobby', 'done']) {
            await start({ draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2027-01-05T17:00:00Z' }, BEFORE);
            if (phase !== 'none') await drafting(phase);
            await del(host);
            expect(await members()).toBe(0);
        }
    });
    it('another league isn’t touched', async () => {
        const mine = await addLeague(t.db, player);
        await del(host);
        expect(await t.value('select count(*)::int from leagues where id = $1', [mine.id])).toBe(1);
    });
});

it('the undo file puts every function back as it was', async () => {
    const file = (f: string) => readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), 'utf8');
    const all = () => t.value(`select jsonb_object_agg(oid::regprocedure::text, pg_get_functiondef(oid)) from pg_proc where pronamespace = 'public'::regnamespace and prokind = 'f'`) as Promise<any>;
    await t.db.query('delete from live_drafts');
    for (const x of ['20270512_draft_round_posts', '20270511_keep_who_you_spin', '20270509_injury_requests', '20270507_same_school', '20270501_own_themes', '20270429_theme_said_once', '20270427_waivers_keep_going', '20270425_trade_wheel', '20270425_slow_draft_when_full', '20270424_slow_draft_deadline', '20270423_hold_to_spin', '20270421_alias_mode', '20270420_wheel_setup', '20270419_wheel_pick_anyone', '20270416_round_themes']) await t.db.query(file(`${x}_UNDO.sql`)); // they changed one of them later
    await t.db.query(file('20270220_owner_deletes_leagues_UNDO.sql')); // changed one of them later
    const after = await all();
    await t.db.query(file('20261227_host_tools_UNDO.sql'));
    const undone = await all();
    expect(Object.keys(after).filter((f) => !(f in undone))).toHaveLength(7);
    await t.db.query(file('20261227_host_tools.sql'));
    expect(await all()).toEqual(after);
});

describe('quitting and coming back', () => {
    const leave = (who: Person) => t.as(who, 'delete from league_members where league_id = $1 and user_id = $2', [league.id, who.id]);
    const list = (who: Person) => t.as(who, 'select removed_id, team_name, by_host, member_id from inactive_teams($1)', [league.id]);

    it('after Week 1 locks, takes the league host’s OK', async () => {
        await addGymnasts(t.db, team, [21, 22]);
        await addGymnasts(t.db, second, [31, 32]);
        await leave(player);
        await expect(join(player)).rejects.toThrow(/You left this league. Ask your league host/);
        const [gone, ...more] = await list(host);
        expect(more).toEqual([]);
        expect(gone).toMatchObject({ team_name: 'Bad Name', by_host: false, member_id: null });
        await expect(t.as(player, 'select restore_removed_team($1)', [gone.removed_id])).rejects.toThrow(/Only the league host/);
        await expect(t.as(other, 'select restore_removed_team($1)', [gone.removed_id])).rejects.toThrow(/Only the league host/);
        await t.as(host, 'select restore_removed_team($1)', [gone.removed_id]);
        await join(player);
        expect(await list(host)).toEqual([]);
        // Quitting again takes a new OK.
        await leave(player);
        await expect(join(player)).rejects.toThrow(/You left this league/);
        expect(await list(host)).toHaveLength(1);
    });
    it('is free before Week 1 locks, and in a league with no gymnasts yet', async () => {
        await leave(player);
        await join(player);
        await start({}, BEFORE);
        await addGymnasts(t.db, team, [21, 22]);
        await leave(player);
        await join(player);
        expect(await list(host)).toEqual([]);
    });
    it('never locks the league host out, and a removed team is listed once', async () => {
        await addGymnasts(t.db, team, [21, 22]);
        await leave(host);
        await join(host);
        await remove(host);
        await leave(player);
        expect(await list(host)).toHaveLength(1);
        await expect(join(player)).rejects.toThrow(/Your team was removed/);
    });
    it('doesn’t list anyone when an account or the whole league is deleted', async () => {
        await addGymnasts(t.db, team, [21, 22]);
        await t.db.query('delete from league_members where id = $1', [team.id]);
        expect(await list(host)).toEqual([]);
        await del(host);
        expect(await members()).toBe(0);
    });
});
