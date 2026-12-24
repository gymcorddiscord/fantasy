import { beforeEach, expect, it } from 'vitest';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person;
let jo: Person;
let league: any;
let other: any;
const call = async (who: Person | null, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const row = async (sql: string) => (await t.db.query(sql, [league.id])).rows[0];
const count = (table: string) => t.value(`select count(*)::int from ${table} where league_id = $1`, [league.id]);

beforeEach(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
    jo = await addPlayer(t.db, 'Jo');
    league = await addLeague(t.db, host, { draft_style: 'live', draft_order: 'snake', random_draft_order: true, roster_size: 5, autodraft_start_at: '2026-12-28T16:59:00Z' });
    other = await addTeam(t.db, league, jo);
    await call(jo, 'save_draft_list', other.id, [20, 40, 60]);
});

/** Starts the draft and makes this many picks for whoever is up. */
async function drafted(picks: number) {
    const v = await call(host, 'live_draft_start', league.id);
    for (let n = 0; n < picks; n++) await call(host, 'live_draft_pick', league.id, n, 100 + n);
    return v.teams as number[];
}
const pause = () => call(host, 'live_draft_pause', league.id, true);

it('throws out the picks, keeps lists and the drawn order, and can start again', async () => {
    const order = await drafted(3);
    await pause();
    const v = await call(host, 'live_draft_cancel', league.id, 3);
    expect(v).toMatchObject({ phase: 'lobby', n: 0, picks: [], paused_ms: null, ends_at: null, random: false, canceled: { by_id: host.id, picks: 3, times: 1 } });
    expect(v.canceled.by).toBeTruthy();
    expect(v.teams).toEqual(order);
    expect(await count('roster_gymnasts')).toBe(0);
    expect(await count('live_draft_picks')).toBe(0);
    expect((await row('select autodraft_start_at, autodraft_completed_at from leagues where id = $1'))).toEqual({ autodraft_start_at: null, autodraft_completed_at: null });
    expect(await t.value('select count(*)::int from draft_list_entries where league_member_id = $1', [other.id])).toBe(3);
    // Nothing is left behind that a second draft could trip over: same order, and the same gymnasts can be picked.
    expect(await drafted(10)).toEqual(order);
    expect(await count('roster_gymnasts')).toBe(10);
    expect((await row('select phase from live_drafts where league_id = $1')).phase).toBe('done');
    expect((await row("select count(*)::int as n from league_transactions where league_id = $1 and kind = 'autodraft'")).n).toBe(1);
});

it('League History keeps the old picks, and nothing about the draft time', async () => {
    await drafted(3);
    await pause();
    await call(host, 'live_draft_cancel', league.id, 3);
    const { rows } = await t.db.query('select id, kind, actor_id, changes from league_transactions where league_id = $1', [league.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'draft_canceled', actor_id: host.id, changes: [{ what: 'draft_canceled', picks: 3 }] });
    const items = (await t.db.query('select gymnast_id::int as g, action from league_transaction_items where transaction_id = $1 order by id', [rows[0].id])).rows;
    expect(items).toEqual([100, 101, 102].map((g) => ({ g, action: 'add' })));
    // And the count goes up the next time.
    await drafted(1);
    await pause();
    expect((await call(jo, 'live_draft_sync', league.id)).canceled).toBeNull();
    await call(host, 'live_draft_cancel', league.id, 1);
    expect((await call(jo, 'live_draft_sync', league.id)).canceled).toMatchObject({ picks: 1, times: 2 });
});

it('only the host, only while paused, and only the picks they saw', async () => {
    await drafted(2);
    await expect(call(host, 'live_draft_cancel', league.id, 2)).rejects.toThrow(/Pause the draft first/);
    await pause();
    await expect(call(jo, 'live_draft_cancel', league.id, 2)).rejects.toThrow(/Only the league host/);
    await expect(call(null, 'live_draft_cancel', league.id, 2)).rejects.toThrow(/permission denied/);
    await expect(call(host, 'live_draft_cancel', league.id, 1)).rejects.toThrow(/picked in the meantime/);
    await expect(call(host, 'live_draft_cancel', league.id, null)).rejects.toThrow(/picked in the meantime/);
    expect(await count('roster_gymnasts')).toBe(2);
    const stranger = await addPlayer(t.db, 'Kim');
    await addLeague(t.db, stranger, { draft_style: 'live' });
    await expect(call(stranger, 'live_draft_cancel', league.id, 2)).rejects.toThrow(/Only the league host/);
});

it('a second tap changes nothing, and a finished draft stays', async () => {
    await drafted(1);
    await pause();
    await call(host, 'live_draft_cancel', league.id, 1);
    expect((await call(host, 'live_draft_cancel', league.id, 1)).canceled.times).toBe(1);
    await drafted(10);
    await expect(call(host, 'live_draft_cancel', league.id, 10)).rejects.toThrow(/finished/);
    expect(await count('roster_gymnasts')).toBe(10);
});

it('two taps at once cancel once', async () => {
    await drafted(2);
    await pause();
    const tap = { who: host, sql: 'select live_draft_cancel($1, 2)', params: [league.id] };
    await t.together([tap, tap]);
    expect((await row("select count(*)::int as n from league_transactions where league_id = $1 and kind = 'draft_canceled'")).n).toBe(1);
});

it('autopick goes off for people who only missed turns', async () => {
    await drafted(1);
    await pause();
    const seat = (id: number, missed: number) => t.db.query('insert into live_draft_seats (league_member_id, autopick, missed) values ($1, true, $2) on conflict (league_member_id) do update set autopick = true, missed = $2', [id, missed]);
    await seat(other.id, 2);
    await seat(league.host.id, 0);
    await call(host, 'live_draft_cancel', league.id, 1);
    expect((await call(jo, 'live_draft_sync', league.id)).autopick).toBe(false);
    expect((await call(host, 'live_draft_sync', league.id)).autopick).toBe(true);
});

it('works after Week 1 locks, and people can join or leave again', async () => {
    await drafted(2);
    await pause();
    await t.setNow('2027-01-09T17:00:00Z');
    await call(host, 'live_draft_cancel', league.id, 2);
    expect(await count('roster_gymnasts')).toBe(0);
    expect(await count('league_transactions')).toBe(1);
    await t.as(jo, 'delete from league_members where id = $1', [other.id]);
    expect(await count('league_members')).toBe(1);
});

it('a planned time that is still ahead stays', async () => {
    await t.db.query("update leagues set autodraft_start_at = '2026-12-31T17:00:00Z' where id = $1", [league.id]);
    await drafted(1);
    await pause();
    const v = await call(host, 'live_draft_cancel', league.id, 1);
    expect(v.start_at).toBe(Date.parse('2026-12-31T17:00:00Z'));
    expect(Math.abs(v.canceled.at - Date.parse('2026-12-28T17:00:00Z'))).toBeLessThan(60_000);
});

it('lineups from a draft that ran past the lock go too', async () => {
    await drafted(2);
    await pause();
    const { league_member_id: m, gymnast_id: g } = await row('select league_member_id, gymnast_id from roster_gymnasts where league_id = $1 limit 1');
    await t.db.query("insert into lineup_selections (league_member_id, league_id, gymnast_id, season_year, week_number, event) values ($1, $3, $2, 2027, 1, 'vault')", [m, g, league.id]);
    await t.setNow('2027-01-09T17:00:00Z');
    await call(host, 'live_draft_cancel', league.id, 2);
    expect(await t.value('select count(*)::int from lineup_selections where league_member_id = $1', [m])).toBe(0);
});
