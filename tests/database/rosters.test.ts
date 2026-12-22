import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer, addTeam, putUp, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
const PRESEASON = '2026-12-28T17:00:00Z';
const IN_SEASON = '2027-01-26T17:00:00Z';
let host: Person, player: Person;

beforeEach(async () => {
    await t.setNow(PRESEASON);
    host = await addPlayer(t.db, 'Host');
    player = await addPlayer(t.db, 'Player');
});

const add = (who: Person, team: any, gymnast: number) => t.as(who, 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, $3)', [team.leagueId, team.id, gymnast]);

describe('building a team yourselves', () => {
    it('one team per gymnast, no more than the roster holds, and only your own team', async () => {
        const league = await addLeague(t.db, host);
        const team = await addTeam(t.db, league, player);
        await add(host, league.host, 1);
        await expect(add(player, team, 1)).rejects.toThrow(/duplicate key/);
        await expect(add(player, league.host, 2)).rejects.toThrow(/row-level security/);
        for (const g of [2, 3, 4, 5, 6]) await add(player, team, g);
        await expect(add(player, team, 7)).rejects.toThrow('Roster is full (5 of 5 spots filled)');
        expect(await roster(t.db, team)).toEqual([2, 3, 4, 5, 6]);
    });
    it('three teams adding the same gymnast at once gives her one owner', async () => {
        const league = await addLeague(t.db, host);
        const teams = [league.host, await addTeam(t.db, league, player), await addTeam(t.db, league, await addPlayer(t.db, 'Third'))];
        const tries = await t.together(teams.map((x) => ({ who: x.player, sql: 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, 9)', params: [league.id, x.id] })));
        expect(tries.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
        expect(await t.value('select count(*)::int from roster_gymnasts where league_id = $1', [league.id])).toBe(1);
    });
    it('closes when Week 1 locks', async () => {
        const league = await addLeague(t.db, host);
        await add(host, league.host, 1);
        await t.setNow('2027-01-08T14:00:05Z');
        await expect(add(host, league.host, 2)).rejects.toThrow(/Rosters are locked for the season/);
        await expect(t.as(host, 'delete from roster_gymnasts where league_member_id = $1', [league.host.id])).rejects.toThrow(/Rosters are locked/);
    });
});

describe('the autodraft', () => {
    const start = (over = {}) => addLeague(t.db, host, { draft_style: 'autodraft', draft_order: 'snake', autodraft_start_at: '2026-12-29T17:00:00Z', ...over });
    const list = (who: Person, team: any, ids: number[]) => t.as(who, 'select save_draft_list($1, $2)', [team.id, ids]);
    const tick = () => t.value('select process_due_autodrafts()');

    it('waits for its time, follows each list in turn, and runs once', async () => {
        const league = await start();
        const team = await addTeam(t.db, league, player);
        await list(host, league.host, [50, 60, 70]);
        await list(player, team, [50, 80, 60]);
        await tick();
        expect(await roster(t.db, team)).toEqual([]);
        await expect(add(player, team, 1)).rejects.toThrow(/drafts automatically/);

        await t.setNow('2026-12-29T17:01:00Z');
        await tick();
        // Snake: host 50, player 80 then 60, host 70. Then both lists are used up, so the best left: 1, 2, 3...
        expect(await roster(t.db, league.host)).toEqual([50, 70, 1, 4, 5]);
        expect(await roster(t.db, team)).toEqual([80, 60, 2, 3, 6]);
        await tick();
        expect(await t.value('select count(*)::int from roster_gymnasts where league_id = $1', [league.id])).toBe(10);
    });
    it('takes healthy gymnasts first when a list runs out', async () => {
        const league = await start({ autodraft_start_at: '2026-12-28T16:00:00Z' });
        await t.db.query(`update gymnasts set injury_status = 'long_term' where id in (1, 2)`);
        await tick();
        await t.db.query(`update gymnasts set injury_status = 'healthy'`);
        expect(await roster(t.db, league.host)).toEqual([3, 4, 5, 6, 7]);
    });
    it('keeps your list private', async () => {
        const league = await start();
        await list(host, league.host, [50]);
        expect(await t.as(player, 'select 1 from draft_list_entries where league_member_id = $1', [league.host.id])).toEqual([]);
        await expect(list(player, league.host, [1])).rejects.toThrow(/isn't your team/);
    });
});

describe('waivers', () => {
    let league: any, team: any;
    beforeEach(async () => {
        league = await addLeague(t.db, host, { waiver_priority: 'reverse_fixed' });
        team = await addTeam(t.db, league, player);
        await addGymnasts(t.db, league.host, [1, 2, 3, 4, 5]);
        await addGymnasts(t.db, team, [11, 12, 13, 14, 15]);
        // The host leads, so the other team claims first.
        await putUp(t.db, league.host, 1, 'vault', [1]);
        await t.setNow(IN_SEASON);
    });
    const claim = (who: Person, mine: any, adds: number, drops: number | null, rank = 1) =>
        t.as(who, 'insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank) values ($1, $2, $3, $4, $5)', [league.id, mine.id, adds, drops, rank]);
    const results = async (who: any) => (await t.db.query('select add_gymnast_id::int as id, status, result_note as note from waiver_claims where league_member_id = $1 order by rank', [who.id])).rows;

    it('give the lowest team first pick, at 11:59 PM Eastern, once', async () => {
        await claim(host, league.host, 100, 5);
        await claim(host, league.host, 101, 5, 2);
        await claim(player, team, 100, 15);
        await t.setNow('2027-01-28T04:58:00Z');
        await t.value('select process_due_waivers()');
        expect(await results(team)).toMatchObject([{ status: 'pending' }]);

        await t.setNow('2027-01-28T05:00:00Z');
        await t.value('select process_due_waivers()');
        expect(await results(team)).toMatchObject([{ id: 100, status: 'won' }]);
        expect(await results(league.host)).toMatchObject([{ id: 100, status: 'lost', note: `Claimed by ${team.name}` }, { id: 101, status: 'won' }]);
        expect(await roster(t.db, team)).toEqual(expect.arrayContaining([11, 12, 13, 14, 100]));
        expect(await roster(t.db, league.host)).toEqual(expect.arrayContaining([1, 2, 3, 4, 101]));

        await t.value('select process_due_waivers()');
        expect(await t.value('select count(*)::int from waiver_runs where league_id = $1', [league.id])).toBe(1);
    });
    it('stay private, and can’t be filed for someone else or for a taken gymnast', async () => {
        await claim(player, team, 100, 15);
        expect(await t.as(host, 'select 1 from waiver_claims where league_member_id = $1', [team.id])).toEqual([]);
        await expect(claim(host, team, 102, null)).rejects.toThrow(/your own team/);
        await expect(claim(player, team, 1, 15)).rejects.toThrow(/already on a team/);
        await expect(claim(player, team, 103, 1)).rejects.toThrow(/on your roster/);
    });
    it('run once when the host taps the button twice', async () => {
        await claim(player, team, 100, 15);
        const request = randomUUID();
        const go = () => t.as(host, 'select process_waivers_now($1, $2) as r', [league.id, request]);
        expect((await go())[0].r).toMatchObject({ awarded: 1, repeat: false });
        expect((await go())[0].r).toMatchObject({ awarded: 1, repeat: true });
        await expect(t.as(player, 'select process_waivers_now($1, $2)', [league.id, randomUUID()])).rejects.toThrow(/Only the league host/);
    });
});

it('running waivers twice at the same moment keeps rosters legal', async () => {
    const league = await addLeague(t.db, host);
    const team = await addTeam(t.db, league, player);
    await addGymnasts(t.db, team, [11, 12, 13, 14, 15]);
    await t.setNow(IN_SEASON);
    for (const [i, g] of [100, 101].entries()) {
        await t.as(player, 'insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank) values ($1, $2, $3, $4, $5)', [league.id, team.id, g, 11 + i, i + 1]);
    }
    await t.together([1, 2].map(() => ({ who: host, sql: 'select process_waivers_now($1, $2)', params: [league.id, randomUUID()] })));
    expect((await roster(t.db, team)).sort((a: number, b: number) => a - b)).toEqual([13, 14, 15, 100, 101]);
});

describe('host-approved trades', () => {
    it('go through only when the host says yes', async () => {
        const league = await addLeague(t.db, host, { trade_mode: 'no_trades' });
        const team = await addTeam(t.db, league, player);
        await addGymnasts(t.db, team, [11, 12, 13, 14, 15]);
        await t.setNow(IN_SEASON);
        const ask = async (drop: number[], adds: number[]) => (await t.as(player, 'select request_trade($1, $2, $3, $4) as id', [league.id, drop, adds, 'She is hurt']))[0].id;
        const review = async (who: Person, id: string, yes: boolean) => (await t.as(who, 'select review_trade_request($1, $2) as r', [id, yes]))[0].r;

        await expect(ask([], [100])).rejects.toThrow(/more than 5/);
        const id = await ask([11], [100]);
        await expect(review(player, id, true)).rejects.toThrow(/Only the league host/);
        expect(await review(host, id, true)).toBe('approved');
        expect(await roster(t.db, team)).toEqual(expect.arrayContaining([12, 13, 14, 15, 100]));
        expect(await review(host, await ask([12], [101]), false)).toBe('declined');
        expect(await roster(t.db, team)).not.toContain(101);
    });
    it('approving one six times at once makes one trade', async () => {
        const league = await addLeague(t.db, host, { trade_mode: 'no_trades' });
        const team = await addTeam(t.db, league, player);
        await addGymnasts(t.db, team, [11, 12, 13]);
        await t.setNow(IN_SEASON);
        const [{ id }] = await t.as(player, 'select request_trade($1, $2, $3, $4) as id', [league.id, [11], [100], 'She is hurt']);
        await t.together(Array.from({ length: 6 }, () => ({ who: host, sql: 'select review_trade_request($1, true)', params: [id] })));
        expect(await roster(t.db, team)).toEqual([12, 13, 100]);
        expect(await t.value(`select count(*)::int from league_transactions where league_id = $1 and kind = 'trade'`, [league.id])).toBe(1);
    });
    it('can’t happen in a league with no trades', async () => {
        const league = await addLeague(t.db, host, { trade_mode: 'none' });
        await t.setNow(IN_SEASON);
        await expect(t.as(host, 'select request_trade($1, $2, $3, $4)', [league.id, [], [100], 'please'])).rejects.toThrow(/no trades/);
    });
});
