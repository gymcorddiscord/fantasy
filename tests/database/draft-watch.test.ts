import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person, bo: Person, fan: Person, stranger: Person, admin: Person;
let league: any, code: string;
const call = async (who: Person | null, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const START = '2026-12-28T17:00:00Z';

beforeAll(async () => {
    await t.setNow(START);
    fan = await addPlayer(t.db, 'Fan');
    stranger = await addPlayer(t.db, 'Stranger', { member: false });
    admin = await addPlayer(t.db, 'Admin', { admin: true });
    await t.db.query(`update membership_settings set live_mode = 'on', test_mode = 'on'`);
});
beforeEach(async () => {
    await t.setNow(START);
    await t.db.query('update draft_watch_settings set is_on = true');
    host = await addPlayer(t.db, 'Host');
    bo = await addPlayer(t.db, 'Bo');
    league = await addLeague(t.db, host, { draft_style: 'live', draft_order: 'snake', roster_size: 5, up_count: 2, count_score: 1, autodraft_start_at: '2026-12-28T18:00:00Z' });
    league.bo = await addTeam(t.db, league, bo);
    code = await call(host, 'set_draft_watch_link', league.id, true);
});

describe('the link', () => {
    it('is only for the league host to make, read and turn off', async () => {
        expect(code).toMatch(/^[0-9a-f]{16}$/);
        expect(await call(host, 'draft_watch_link', league.id)).toBe(code);
        expect(await call(host, 'set_draft_watch_link', league.id, true)).toBe(code);
        for (const who of [bo, fan, stranger, null]) {
            await expect(call(who, 'draft_watch_link', league.id)).rejects.toThrow(/Only the league host|permission denied/);
            for (const on of [true, false]) await expect(call(who, 'set_draft_watch_link', league.id, on)).rejects.toThrow(/Only the league host|permission denied/);
        }
        for (const table of ['draft_watch_links', 'draft_watch_settings']) for (const who of [host, null]) await expect(t.as(who, `select * from ${table}`)).rejects.toThrow('permission denied');
        expect(await call(admin, 'draft_watch_link', league.id)).toBe(code);
    });
    it('stops working when it’s turned off, and the next one is different', async () => {
        expect(await call(host, 'set_draft_watch_link', league.id, false)).toBeNull();
        expect(await call(fan, 'draft_watch', code)).toBeNull();
        const next = await call(host, 'set_draft_watch_link', league.id, true);
        expect(next).not.toBe(code);
        expect(await call(fan, 'draft_watch', code)).toBeNull();
        expect((await call(fan, 'draft_watch', next)).phase).toBe('lobby');
    });
    it('doesn’t come back when the league is restored from a copy', async () => {
        await t.db.query('select league_backups.take()');
        await call(host, 'set_draft_watch_link', league.id, false);
        await t.db.query('select league_backups.restore($1)', [league.id]);
        expect(await call(fan, 'draft_watch', code)).toBeNull();
    });
    it('needs a live draft and an open site', async () => {
        await t.db.query(`update leagues set draft_style = 'autodraft' where id = $1`, [league.id]);
        expect(await call(fan, 'draft_watch', code)).toBeNull();
        await call(host, 'set_draft_watch_link', league.id, false);
        await expect(call(host, 'set_draft_watch_link', league.id, true)).rejects.toThrow(/only work for live and slow drafts/);
        await t.db.query(`update leagues set draft_style = 'live' where id = $1`, [league.id]);
        await t.db.query('update site_switch set closed = true');
        await expect(call(host, 'set_draft_watch_link', league.id, true)).rejects.toThrow(/closed for an update/);
        await t.db.query('update site_switch set closed = false');
    });
});

describe('watching', () => {
    it('is for logged-in members with the right link', async () => {
        expect((await call(fan, 'draft_watch', code)).league.name).toBe(league.name);
        for (const bad of ['', 'nope', null, String(league.id), league.join_code]) expect(await call(fan, 'draft_watch', bad)).toBeNull();
        await expect(call(stranger, 'draft_watch', code)).rejects.toThrow(/only for members/);
        await expect(call(null, 'draft_watch', code)).rejects.toThrow('permission denied');
        await t.db.query('update draft_watch_settings set is_on = false');
        await expect(call(fan, 'draft_watch', code)).rejects.toThrow('turned off for now');
    });

    it('shows exactly this, and nothing about draft lists, autopick or who is here', async () => {
        await call(host, 'live_draft_start', league.id);
        await call(host, 'live_draft_pick', league.id, 0, 10);
        await call(bo, 'live_draft_set_autopick', league.id, true);
        const v = await call(fan, 'draft_watch', code);
        expect(Object.keys(v).sort()).toEqual(['ends_at', 'from', 'league', 'mine', 'n', 'next_ms', 'now', 'order', 'paused_ms', 'people', 'phase', 'picks', 'random', 'rounds', 'seconds', 'slow', 'spin', 'start_at', 'teams', 'theme_ago', 'theme_order', 'theme_spin', 'undos', 'wheel', 'wheel_ready']);
        expect(Object.keys(v.league).sort()).toEqual(['aliases', 'count_score', 'draft_wheel', 'format', 'hard_mode', 'name', 'pool_limit', 'round_themes', 'side_names', 'themes_own', 'themes_spun', 'up_count']);
        for (const p of v.people) expect(Object.keys(p).sort()).toEqual(['color1', 'color2', 'group', 'id', 'name']);
        expect(v.people.map((p: any) => p.name)).toEqual([host.name, bo.name]);
        expect(JSON.stringify(v)).not.toContain(host.id);
        expect(v.picks).toEqual([[league.host.id, 10]]);
        // A minute on the clock, though the site picks for them in 3 seconds.
        expect(v.ends_at - v.now).toBeGreaterThan(50_000);
        expect(v.mine).toBeNull();
        expect((await call(bo, 'draft_watch', code)).mine).toBe(league.bo.id);
    });

    it('sends only the new picks, and all of them again after an undo', async () => {
        await call(host, 'live_draft_start', league.id);
        await call(host, 'live_draft_pick', league.id, 0, 10);
        await call(bo, 'live_draft_pick', league.id, 1, 11);
        const more = await call(fan, 'draft_watch', code, 1, 0);
        expect([more.from, more.picks, more.league, more.people]).toEqual([1, [[league.bo.id, 11]], undefined, undefined]);
        expect((await call(fan, 'draft_watch', code, 2, 0)).picks).toEqual([]);
        await call(host, 'live_draft_undo', league.id, 2);
        const again = await call(fan, 'draft_watch', code, 2, 0);
        expect([again.from, again.undos, again.picks.length, Boolean(again.league)]).toEqual([0, 1, 1, true]);
    });

    it('never picks for anyone, and doesn’t count as being in the draft room', async () => {
        await call(host, 'live_draft_start', league.id);
        await t.setNow('2026-12-28T17:05:00Z');
        for (let i = 0; i < 3; i++) expect((await call(fan, 'draft_watch', code)).n).toBe(0);
        expect(await t.value('select count(*)::int from live_draft_seats s join league_members m on m.id = s.league_member_id where m.league_id = $1 and s.seen_at is not null', [league.id])).toBe(0);
        // Nobody is there, so the draft pauses instead of picking.
        await t.value('select process_live_drafts()');
        expect((await call(fan, 'draft_watch', code)).paused_ms).toBeGreaterThan(0);
    });

    it('says how long to wait, and to stop once the draft is over', async () => {
        const wait = async () => (await call(fan, 'draft_watch', code)).next_ms;
        expect(await wait()).toBe(60_000);
        await t.setNow('2026-12-28T17:50:00Z');
        expect(await wait()).toBe(10_000);
        await t.db.query('update leagues set autodraft_start_at = null where id = $1', [league.id]);
        expect(await wait()).toBe(60_000);
        await call(host, 'live_draft_start', league.id);
        expect(await wait()).toBe(10_000);
        await t.db.query('update live_drafts set slow = true where league_id = $1', [league.id]);
        expect(await wait()).toBe(60_000);
        await t.db.query('update live_drafts set slow = false where league_id = $1', [league.id]);
        for (const [n, who] of [host, bo, bo, host, host, bo, bo, host, host, bo].entries()) await call(who, 'live_draft_pick', league.id, n, 20 + n);
        const over = await call(fan, 'draft_watch', code);
        expect([over.phase, over.next_ms, over.picks.length, over.league.name]).toEqual(['done', null, 10, league.name]);
    });
});

it('the draft room itself is only for people in the league', async () => {
    for (const who of [fan, stranger]) await expect(call(who, 'live_draft_sync', league.id)).rejects.toThrow(/not in this league|only for members/);
    await call(host, 'live_draft_start', league.id);
    await t.setNow('2026-12-28T17:05:00Z');
    await expect(call(fan, 'live_draft_sync', league.id)).rejects.toThrow('not in this league');
    expect(await t.value('select n from live_drafts where league_id = $1', [league.id])).toBe(0);
    // A host who runs the league without a team, and a site admin, still get in.
    await t.db.query('update league_members set is_playing = false where id = $1', [league.host.id]);
    for (const who of [host, admin, bo]) expect((await call(who, 'live_draft_sync', league.id)).watch).toBe(true);
    await call(host, 'set_draft_watch_link', league.id, false);
    expect((await call(bo, 'live_draft_sync', league.id)).watch).toBe(false);
});

it('can be undone', async () => {
    const sync = () => t.value(`select md5(string_agg(pg_get_functiondef(p.oid), '' order by proname)) from pg_proc p where proname in ('live_draft_sync', 'live_draft_view')`);
    const sql = (f: string) => readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), 'utf8');
    const after = await sync();
    await t.db.query(sql('20270402_draft_watch_UNDO.sql'));
    expect(await sync()).not.toBe(after);
    expect((await call(fan, 'live_draft_sync', league.id)).phase).toBe('lobby');
    await expect(call(fan, 'draft_watch', code)).rejects.toThrow(/does not exist/);
    await t.db.query(sql('20270402_draft_watch.sql'));
    expect(await sync()).toBe(after);
});
