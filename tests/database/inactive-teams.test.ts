import { beforeEach, describe, expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer, addTeam, putUp, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
/** Weeks lock Fridays at 9 AM Eastern: Week 1 on Jan 8, Week 4 on Jan 29. */
const lock = (week: number, plusHours = 0) => new Date(Date.UTC(2027, 0, 8 + 7 * (week - 1), 14, 0, 5) + plusHours * 3600e3).toISOString();
const check = () => t.value('select process_inactive_teams()');
/** Moves on to a moment, with the hourly check running after each lock on the way, so teams get their warnings in time. */
async function advance(iso: string) {
    await check();
    for (let w = 1; lock(w, 1) < iso; w++) {
        if (lock(w, 1) <= (await now())) continue;
        await t.setNow(lock(w, 1));
        await check();
    }
    await t.setNow(iso);
}
const now = async () => ((await t.value('select now()')) as Date).toISOString();
const PICKS = [21, 22, 23, 24, 25];
let host: Person, player: Person, league: any, team: any;

/** A league from before the season: the host sets every lineup, the player none. */
async function start(settings = {}) {
    await t.setNow('2026-12-28T17:00:00Z');
    await t.db.query(`update inactive_team_rule set counts_from = '2026-12-23'`);
    await t.db.query('delete from excused_lineup_weeks');
    await t.db.query('delete from leagues');
    host = await addPlayer(t.db, 'Host');
    player = await addPlayer(t.db, 'Player');
    league = await addLeague(t.db, host, settings);
    team = await addTeam(t.db, league, player);
    await addGymnasts(t.db, league.host, [11, 12, 13, 14, 15]);
    await addGymnasts(t.db, team, PICKS);
    for (let w = 1; w <= 12; w++) await putUp(t.db, league.host, w, 'vault', [11]);
}
const removal = () => t.value('select id from removed_teams where league_id = $1 and restored_at is null', [league.id]);
const restore = async (who: Person, id: unknown) => (await t.as(who, 'select restore_removed_team($1) as r', [id]))[0].r;
const seen = (who: Person) => t.as(who, 'select member_id::int, missed, removed_id::int, gymnasts, still_free from inactive_teams($1)', [league.id]);

beforeEach(() => start());

describe('when a team is removed', () => {
    it('a day after its third missed lock, not before, and only once', async () => {
        await advance(lock(2, 100));
        expect(await check()).toBe(0);
        await advance(lock(3, 23));
        expect(await check()).toBe(0);
        await advance(lock(3, 25));
        expect(await check()).toBe(1);
        expect(await check()).toBe(0);
        expect(await roster(t.db, team)).toEqual([]);
        expect(await roster(t.db, league.host)).toHaveLength(5);
        // Its gymnasts can be claimed, and History says why they left.
        await t.as(host, 'insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id) values ($1, $2, 21, 15)', [league.id, league.host.id]);
        expect(await t.value(`select note from league_transactions where league_id = $1 order by id desc limit 1`, [league.id])).toBe('Removed after 3 weeks in a row with no lineup');
    });
    it('one gymnast up in any of the weeks starts the count over', async () => {
        await putUp(t.db, team, 2, 'beam', [21]);
        await advance(lock(4, 25));
        expect(await check()).toBe(0);
        await advance(lock(5, 25));
        expect(await check()).toBe(1);
    });
    it('a player who is back in time keeps the team', async () => {
        await t.setNow(lock(3, 5));
        await t.as(player, `select replace_lineups($1, 2027, array[4], '[{"gymnast_id": 21, "event": "vault"}]')`, [team.id]);
        await advance(lock(3, 25));
        expect(await check()).toBe(0);
    });
    it('excused weeks, weeks with no meets, and weeks before the team joined don’t count', async () => {
        await t.db.query(`insert into excused_lineup_weeks values (2027, 2, 'Site was down')`);
        await advance(lock(3, 25));
        expect(await check()).toBe(0);
        await advance(lock(4, 25));
        expect(await check()).toBe(1);

        await start();
        await t.db.query(`update league_members set joined_at = $2 where id = $1`, [team.id, lock(1, 1)]);
        await advance(lock(3, 25));
        expect(await check()).toBe(0);

        await start();
        await t.db.query('begin');
        await advance(lock(3, 25));
        await t.db.query('update ncaa_meets set week_number = 99 where season_year = 2027 and week_number = 2');
        expect(await check()).toBe(0);
        await t.db.query('rollback');
    });
    it('weeks that locked before the rule went in don’t count', async () => {
        await t.db.query('update inactive_team_rule set counts_from = $1', [lock(1, 1)]);
        await advance(lock(3, 25));
        expect(await check()).toBe(0);
    });
    it('not when the host turned it off, trades are off, or nobody else is playing', async () => {
        await expect(t.as(player, 'select set_remove_inactive($1, false)', [league.id])).rejects.toThrow(/Only the league host/);
        await t.as(host, 'select set_remove_inactive($1, false)', [league.id]);
        await advance(lock(3, 25));
        expect(await check()).toBe(0);
        await start({ trade_mode: 'none' });
        await advance(lock(3, 25));
        expect(await check()).toBe(0);
        await start();
        await t.db.query('delete from league_members where id = $1', [league.host.id]);
        await advance(lock(3, 25));
        expect(await check()).toBe(0);
    });
    it('History shows the host turning it off', async () => {
        await t.as(host, 'select set_remove_inactive($1, false)', [league.id]);
        expect(await t.value(`select changes from league_transactions where league_id = $1 and kind = 'rules' order by id desc limit 1`, [league.id])).toEqual([{ what: 'remove_inactive', from: true, to: false }]);
    });
    it('works in a league with waivers and approved trades, before its waivers start', async () => {
        await start({ manual_injury_trades: true, any_reason_swaps: true, waiver_start_week: 6 });
        await t.setNow(lock(2, 1));
        await t.as(player, `select request_trade($1, '{25}', '{50}', 'swap please')`, [league.id]);
        await advance(lock(3, 25));
        expect(await check()).toBe(1);
        expect(await t.value('select status from trade_requests where league_member_id = $1', [team.id])).toBe('cancelled');
        await expect(t.as(player, `select request_trade($1, '{}', '{50}', 'swap please')`, [league.id])).rejects.toThrow(/This team was removed/);
        // The host's own team can already ask for a freed gymnast.
        await t.as(host, `select request_trade($1, '{15}', '{21}', 'swap please')`, [league.id]);
        expect(await restore(host, await removal())).toEqual({ back: 5, total: 5, left: false });
    });
    it('a team that was alone in its league isn’t charged for those weeks', async () => {
        await t.db.query('delete from league_members where id = $1', [league.host.id]);
        await advance(lock(3, 26));
        const newTeam = await addTeam(t.db, league, await addPlayer(t.db, 'Newcomer'));
        await addGymnasts(t.db, newTeam, [41, 42]);
        expect(await check()).toBe(0);
    });
    it('never without 6 days of warning, even when the check itself starts late', async () => {
        await t.setNow(lock(4, 48));
        expect(await check()).toBe(0);
        const [w] = await t.as(player, 'select missed, due_at from inactive_teams($1)', [league.id]);
        expect(w.missed).toBe(4);
        expect(Math.round((w.due_at.getTime() - Date.parse(lock(4, 48))) / 3600e3)).toBe(144);
        await t.setNow(lock(4, 48 + 143));
        expect(await check()).toBe(0);
        // Week 5 has locked by now, which adds its own day.
        await t.setNow(lock(5, 23));
        expect(await check()).toBe(0);
        await t.setNow(lock(5, 25));
        expect(await check()).toBe(1);
    });
    it('a host turning it off and on again starts the warnings over', async () => {
        await advance(lock(2, 48));
        await t.as(host, 'select set_remove_inactive($1, false)', [league.id]);
        await advance(lock(5, 30));
        await t.as(host, 'select set_remove_inactive($1, true)', [league.id]);
        await advance(lock(7, 25));
        expect(await seen(player)).toHaveLength(1);
        expect(await removal()).toBeUndefined();
        await advance(lock(8, 25));
        expect(await check()).toBe(1);
    });
    it('a warning that went away and came back starts over', async () => {
        await advance(lock(2, 48));
        await t.as(player, `select replace_lineups($1, 2027, array[3], '[{"gymnast_id": 21, "event": "vault"}]')`, [team.id]);
        await check();
        await t.setNow(lock(3, -2));
        await t.as(player, `select replace_lineups($1, 2027, array[3], '[]')`, [team.id]);
        await check();
        await t.setNow(lock(3, 25));
        expect(await check()).toBe(0);
        await t.setNow(lock(4, 25));
        expect(await check()).toBe(1);
    });
    it('a lineup in an excused week still starts the count over', async () => {
        await putUp(t.db, team, 2, 'vault', [21]);
        await t.db.query(`insert into excused_lineup_weeks values (2027, 2, 'Site was down')`);
        await advance(lock(4, 25));
        expect(await seen(player)).toMatchObject([{ missed: 2 }]);
        expect(await removal()).toBeUndefined();
    });
    it('trades coming back mid-season start the count over', async () => {
        await start({ trade_mode: 'none' });
        await advance(lock(6, 30));
        await t.as(host, `select update_league_settings($1, '{"trade_mode":"waiver"}')`, [league.id]);
        expect(await seen(player)).toEqual([]);
        await advance(lock(8, 25));
        expect(await seen(player)).toMatchObject([{ missed: 2 }]);
        await advance(lock(9, 25));
        expect(await check()).toBe(1);
    });
    it('keeps past scores and cancels open claims', async () => {
        await start();
        await putUp(t.db, team, 1, 'vault', [21, 22]);
        const total = 'select sum(total)::text from team_week_scores where league_member_id = $1';
        await t.setNow(lock(2, 1));
        await t.as(player, 'insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id) values ($1, $2, 50, 25)', [league.id, team.id]);
        await advance(lock(4, 25));
        const before = await t.value(total, [team.id]);
        expect(Number(before)).toBeGreaterThan(0);
        expect(await check()).toBe(1);
        expect(await t.value(total, [team.id])).toBe(before);
        expect(await t.value('select status from waiver_claims where league_member_id = $1', [team.id])).toBe('cancelled');
        expect(await t.value('select waiver_base_order($1)', [league.id])).toEqual([String(league.host.id)]);
    });
});

describe('undoing it', () => {
    beforeEach(async () => {
        await advance(lock(3, 25));
        await check();
    });
    it('only the host can, and the player can’t get around it', async () => {
        const id = await removal();
        const third = await addPlayer(t.db, 'Third');
        for (const who of [player, third]) await expect(restore(who, id)).rejects.toThrow('Only the league host can bring a team back');
        await expect(t.as(null, 'select restore_removed_team($1)', [id])).rejects.toThrow(/permission denied/);
        for (const sql of ['update removed_teams set restored_at = now()', 'delete from removed_teams', 'select * from removed_teams', 'select remove_inactive_team(1)', 'select process_inactive_teams()']) {
            await expect(t.as(player, sql)).rejects.toThrow(/permission denied/);
        }
        await expect(t.as(player, 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, 21)', [league.id, team.id])).rejects.toThrow();
        await expect(t.as(player, 'insert into waiver_claims (league_id, league_member_id, add_gymnast_id) values ($1, $2, 21)', [league.id, team.id])).rejects.toThrow(/This team was removed/);
        await expect(t.as(host, `select commissioner_roster_move($1, $2, 'give back')`, [league.id, JSON.stringify([{ gymnast_id: 21, to_member_id: team.id }])])).rejects.toThrow(/This team was removed/);
        // Leaving and joining again doesn't work either, until the host allows it.
        const code = await t.value('select join_code from leagues where id = $1', [league.id]);
        await t.as(player, 'delete from league_members where id = $1', [team.id]);
        const join = () => t.as(player, `select join_league($1, 'Fresh Start', '#111111', '#222222')`, [code]);
        await expect(join()).rejects.toThrow(/Your team was removed from this league/);
        expect(await restore(host, id)).toEqual({ back: 0, total: 5, left: true });
        await join();
    });
    it('gives back everyone when nobody was claimed, in the same order', async () => {
        const id = await removal();
        expect(await restore(host, id)).toEqual({ back: 5, total: 5, left: false });
        expect(await roster(t.db, team)).toEqual(PICKS);
        await expect(restore(host, id)).rejects.toThrow('That team is already back');
        // The count starts over.
        await advance(lock(5, 25));
        expect(await check()).toBe(0);
        await advance(lock(6, 25));
        expect(await check()).toBe(1);
    });
    it('gymnasts another team claimed stay there', async () => {
        await t.as(host, 'insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id) values ($1, $2, 21, 15)', [league.id, league.host.id]);
        await t.value('select run_waivers_internal($1, now(), null, null)', [league.id]);
        expect(await seen(host)).toEqual([{ member_id: team.id, missed: null, removed_id: Number(await removal()), gymnasts: 5, still_free: 4 }]);
        expect(await restore(host, await removal())).toEqual({ back: 4, total: 5, left: false });
        expect(await roster(t.db, team)).toEqual([22, 23, 24, 25]);
        expect(await roster(t.db, league.host)).toContain(21);
    });
    it('two taps at once bring it back once', async () => {
        const id = await removal();
        const tries = await t.together([1, 2].map(() => ({ who: host, sql: 'select restore_removed_team($1)', params: [id] })));
        expect(tries.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
        expect(await roster(t.db, team)).toEqual(PICKS);
    });
    it('a league copy keeps the removal, and an older copy still restores', async () => {
        await t.db.query('select league_backups.take($1)', [league.id]);
        await t.db.query('select league_backups.restore($1)', [league.id]);
        expect(await removal()).toBeTruthy();
        await t.db.query(`update league_backups.copies set data = (data - 'removed_teams') #- '{leagues,0,remove_inactive}'`);
        await t.db.query('select league_backups.restore($1)', [league.id]);
        expect(await removal()).toBeUndefined();
        expect(await t.value('select removes_inactive_teams($1)', [league.id])).toBe(true);
    });
});

it('warns the team and the host after two missed weeks, and nobody else', async () => {
    const third = await addPlayer(t.db, 'Third');
    const other = await addTeam(t.db, league, third);
    await addGymnasts(t.db, other, [31]);
    await putUp(t.db, other, 1, 'vault', [31]);
    await putUp(t.db, other, 2, 'vault', [31]);
    await t.setNow(lock(1, 1));
    expect(await seen(player)).toEqual([]);
    await t.setNow(lock(2, 1));
    const warning = [{ member_id: team.id, missed: 2, removed_id: null, gymnasts: null, still_free: null }];
    expect(await seen(player)).toEqual(warning);
    expect(await seen(host)).toEqual(warning);
    expect(await seen(third)).toEqual([]);
    await t.as(player, `select replace_lineups($1, 2027, array[3], '[{"gymnast_id": 21, "event": "vault"}]')`, [team.id]);
    expect(await seen(player)).toEqual([]);
    expect(await seen(await addPlayer(t.db, 'Stranger'))).toEqual([]);
});

describe('a team that did set its lineups', () => {
    const setWeeks = async (...weeks: number[]) => {
        for (const w of weeks) await putUp(t.db, team, w, 'vault', [21]);
    };
    it('stays after claiming someone in place of the only gymnast it put up', async () => {
        await setWeeks(1, 2, 3);
        await advance(lock(3, 1));
        await t.as(player, 'insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id) values ($1, $2, 50, 21)', [league.id, team.id]);
        await t.value('select run_waivers_internal($1, now(), null, null)', [league.id]);
        expect(await roster(t.db, team)).toContain(50);
        await advance(lock(3, 25));
        expect(await check()).toBe(0);
    });
    it('stays after the host takes that gymnast off the team', async () => {
        await setWeeks(1, 2, 3);
        await advance(lock(3, 1));
        await t.as(host, `select commissioner_roster_move($1, $2, 'fix')`, [league.id, JSON.stringify([{ gymnast_id: 21, from_member_id: team.id, to_member_id: null }])]);
        await advance(lock(3, 25));
        expect(await check()).toBe(0);
    });
    it('isn’t charged for weeks before its draft', async () => {
        await t.db.query('update roster_gymnasts set created_at = $2 where league_member_id = $1', [team.id, lock(2, 5)]);
        await advance(lock(4, 25));
        expect(await check()).toBe(0);
        await advance(lock(5, 25));
        expect(await check()).toBe(1);
    });
});

it('a removal at the same moment as a waiver run leaves no gymnasts or claims behind', async () => {
    await advance(lock(3, 5));
    await t.as(player, 'insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id) values ($1, $2, 50, 25)', [league.id, team.id]);
    await t.setNow(lock(3, 25));
    await Promise.all([check(), t.together([{ who: host, sql: 'select process_waivers_now($1, gen_random_uuid())', params: [league.id] }])]);
    expect(await roster(t.db, team)).toEqual([]);
    expect(await t.value(`select count(*)::int from waiver_claims where league_member_id = $1 and status = 'pending'`, [team.id])).toBe(0);
});
