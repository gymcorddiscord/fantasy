import { beforeEach, describe, expect, it } from 'vitest';
import { seatForPick } from '../../frontend/src/lib/liveDraft';
import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
const people: Record<number, Person> = {};
let host: Person, league: any, teams: any[];

const call = async (who: Person, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;

async function setUp(order: string) {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
    league = await addLeague(t.db, host, { draft_style: 'live', draft_order: order, roster_size: 5, up_count: 2, count_score: 1 });
    teams = [league.host];
    for (const name of ['Bo', 'Cy']) teams.push(await addTeam(t.db, league, await addPlayer(t.db, name)));
    teams.forEach((x) => (people[x.id] = x.player));
}
beforeEach(() => setUp('snake'));

it.each(['snake', 'rotating', 'fixed'] as const)('%s order matches the practice draft, pick by pick', async (order) => {
    await setUp(order);
    await call(host, 'live_draft_start', league.id);
    for (let n = 0; n < 15; n++) {
        const up = teams[seatForPick(n, 3, order)];
        const view = await call(up.player, 'live_draft_pick', league.id, n, 200 + n);
        expect(view.picks[n][0]).toBe(up.id);
    }
    expect((await call(host, 'live_draft_sync', league.id)).phase).toBe('done');
    for (const x of teams) expect(await roster(t.db, x)).toHaveLength(5);
    expect(await t.value('select autodraft_completed_at is not null from leagues where id = $1', [league.id])).toBe(true);
});

describe('during a live draft', () => {
    beforeEach(() => call(host, 'live_draft_start', league.id));

    it('only the team that’s up can pick, once, and never someone who’s taken', async () => {
        const [a, b] = teams;
        await expect(call(b.player, 'live_draft_pick', league.id, 0, 10)).rejects.toThrow('It\'s not your turn yet');
        await call(a.player, 'live_draft_pick', league.id, 0, 10);
        await expect(call(a.player, 'live_draft_pick', league.id, 0, 11)).rejects.toThrow(/turn is over/);
        await expect(call(b.player, 'live_draft_pick', league.id, 1, 10)).rejects.toThrow(/already taken/);
    });

    it('two taps at the same moment make one pick', async () => {
        const taps = await t.together([10, 11, 12, 13].map((g) => ({ who: host, sql: 'select live_draft_pick($1, 0, $2)', params: [league.id, g] })));
        expect(taps.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
        expect(await t.value('select n from live_drafts where league_id = $1', [league.id])).toBe(1);
    });

    it('picks from the player’s list when the clock runs out', async () => {
        const [a, b] = teams;
        await t.as(host, 'select save_draft_list($1, $2)', [a.id, [40, 41]]);
        await call(b.player, 'live_draft_sync', league.id); // someone is in the room
        await t.setNow('2026-12-28T17:01:30Z');
        await t.value('select process_live_drafts()');
        expect((await roster(t.db, a))[0]).toBe(40);
    });

    it('pauses instead when nobody is in the room, and any player can resume it', async () => {
        const paused = () => t.value('select paused_ms is not null from live_drafts where league_id = $1', [league.id]);
        await t.setNow('2026-12-28T17:05:00Z');
        await t.value('select process_live_drafts()');
        expect(await paused()).toBe(true);
        expect(await t.value('select n from live_drafts where league_id = $1', [league.id])).toBe(0);
        await call(teams[1].player, 'live_draft_pause', league.id, false);
        expect(await paused()).toBe(false);
    });

    it('stops waiting for a player who misses two turns in a row, until they pick again', async () => {
        const [, b, c] = teams;
        const autopicks = (team: any) => t.value('select autopick from live_draft_seats where league_member_id = $1', [team.id]);
        // Snake for three teams: b is up at picks 2 and 5.
        const start = Date.parse('2026-12-28T17:00:00Z');
        await call(host, 'live_draft_pick', league.id, 0, 10);
        await call(host, 'live_draft_sync', league.id);
        await t.setNow(new Date(start + 90_000).toISOString());
        await t.value('select process_live_drafts()');
        expect(await autopicks(b)).toBe(false);
        await call(c.player, 'live_draft_pick', league.id, 2, 12);
        await call(c.player, 'live_draft_pick', league.id, 3, 13);
        await call(host, 'live_draft_sync', league.id);
        await t.setNow(new Date(start + 180_000).toISOString());
        await t.value('select process_live_drafts()');
        expect(await autopicks(b)).toBe(true);
        await call(b.player, 'live_draft_set_autopick', league.id, false);
        expect(await autopicks(b)).toBe(false);
    });

    it('the host can pause and take back a pick; players can’t', async () => {
        await expect(call(teams[1].player, 'live_draft_pause', league.id, true)).rejects.toThrow(/Only the league host/);
        await call(host, 'live_draft_pick', league.id, 0, 10);
        await call(host, 'live_draft_pause', league.id, true);
        await expect(call(teams[1].player, 'live_draft_pick', league.id, 1, 11)).rejects.toThrow(/paused/);
        await call(host, 'live_draft_undo', league.id, 1);
        expect(await roster(t.db, league.host)).toEqual([]);
        expect((await call(host, 'live_draft_sync', league.id)).n).toBe(0);
    });

    it('nobody can change a roster on the side, join or leave', async () => {
        const [, b] = teams;
        await expect(t.as(b.player, 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, 99)', [league.id, b.id])).rejects.toThrow(/draft/);
        await expect(t.as(b.player, 'delete from league_members where id = $1', [b.id])).rejects.toThrow(/draft/);
        const late = await addPlayer(t.db, 'Late');
        await expect(t.as(late, `insert into league_members (league_id, user_id, team_name) values ($1, $2, 'Late')`, [league.id, late.id])).rejects.toThrow(/draft/);
    });
});

it('starts without a full league, and someone can join with an empty roster once it’s over', async () => {
    await t.db.query('update leagues set max_teams = 10 where id = $1', [league.id]);
    await call(host, 'live_draft_start', league.id);
    for (let n = 0; n < 15; n++) await call(teams[seatForPick(n, 3, 'snake')].player, 'live_draft_pick', league.id, n, 200 + n);
    const late = await addPlayer(t.db, 'Late');
    await t.as(late, `select join_league($1, 'Late', '#dc2626', '#f5f5fa')`, [league.join_code]);
    const team = await t.value('select id from league_members where league_id = $1 and user_id = $2', [league.id, late.id]);
    expect(await t.value('select count(*)::int from roster_gymnasts where league_member_id = $1', [team])).toBe(0);
    await t.as(late, 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, 99)', [league.id, team]);
    expect(await t.value('select count(*)::int from roster_gymnasts where league_member_id = $1', [team])).toBe(1);
});
