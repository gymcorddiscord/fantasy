import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeHandler } from '../../supabase/functions/discord-league/handler';
import { addLeague, addPlayer } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let up: Map<string, string>, calls: { method: string; path: string; body: any }[], refuse: string | null, next: number;
let host: Person, league: number;
const json = (body: unknown, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status });
const realFetch = fetch;
const q = (sql: string, params: unknown[] = []) => t.db.query(sql, params);
const bot = makeHandler({ supabaseUrl: 'http://db', serviceKey: 'key', botToken: 'tok', siteUrl: 'https://site/', discordApi: 'http://discord' });
const ask = (body: object) => bot(new Request('http://bot', { method: 'POST', headers: { authorization: 'x' }, body: JSON.stringify(body) }));
const spots = () => [...up.values()].filter((x) => x.includes('left in'));
const posted = () => calls.filter((c) => c.method === 'POST' && c.body.content?.includes('left in'));
/** The scheduled run at a time of day. The test clock can be a little behind, so 2 seconds are added. */
async function at(time: string) {
    await t.setNow(new Date(Date.parse(`2026-12-28T${time}Z`) + 2000).toISOString());
    if ((await t.value('select count(*)::int from spots_left_due()')) !== 0) expect((await ask({ action: 'spots_left' })).status).toBe(200);
}
async function join() {
    const p = await addPlayer(t.db, 'Player');
    await q(`insert into league_members (league_id, user_id, team_name) values ($1, $2, $3)`, [league, p.id, `Team ${p.id}`.slice(0, 20)]);
    await ask({ action: 'sync', leagueId: league });
}

beforeEach(async () => {
    [up, calls, refuse, next] = [new Map([['5', 'the post']]), [], null, 100];
    vi.stubGlobal('fetch', async (url: string, init: any = {}) => {
        if (url.startsWith('http://127.0.0.1')) return realFetch(url, init); // the test clock
        const { host: where, pathname } = new URL(url);
        const body = init.body ? JSON.parse(init.body) : {};
        if (where === 'db') {
            const fn = pathname.split('/').pop()!;
            if (fn === 'user') return json({ id: host.id });
            const args = Object.keys(body);
            const values = args.map((a) => (a === 'p_patch' ? JSON.stringify(body[a]) : body[a]));
            const { rows } = await q(`select ${fn}(${args.map((a, i) => `${a} => $${i + 1}`).join(', ')}) as v`, values);
            return json(['discord_overdue', 'spots_left_claim'].includes(fn) ? rows.map((r: any) => Number(r.v)) : rows[0].v || null);
        }
        const id = pathname.split('/').pop()!;
        calls.push({ method: init.method, path: pathname, body });
        if (refuse === init.method || refuse === `${init.method} ${id}`) return json({ code: 0 }, 500);
        if (init.method === 'GET') return json(pathname.endsWith('/messages') ? [] : { id: 'bot' });
        if (init.method === 'POST') {
            up.set(String(++next), body.content);
            return json({ id: String(next) });
        }
        if (init.method === 'PUT') return json(null, 204);
        if (!up.has(id)) return json({ code: 10008 }, 404);
        if (init.method === 'DELETE') up.delete(id);
        else up.set(id, body.content);
        return init.method === 'DELETE' ? json(null, 204) : json({ id });
    });
    await t.setNow('2026-12-28T19:00:00Z');
    await q('delete from leagues');
    await q('update discord_settings set live_on = true, spots_left_on = true');
    host = await addPlayer(t.db, 'Host');
    league = ((await addLeague(t.db, host, { name: 'Tumble Pass', draft_style: 'live', max_teams: 3, autodraft_start_at: '2026-12-28T20:00:00Z' })) as any).id;
    await q(`insert into league_discord (league_id, status, post_channel_id, post_message_id, posted_at) values ($1, 'open', '1', '5', now())`, [league]);
});
afterEach(() => {
    vi.unstubAllGlobals();
});

it('posts once, counts down as people join, and goes when the league is full', async () => {
    await at('19:49:00');
    expect(posted()).toHaveLength(0);
    await at('19:50:00');
    await at('19:51:00');
    await at('19:55:00');
    expect(posted()).toHaveLength(1);
    const when = Date.parse('2026-12-28T20:00:00Z') / 1000;
    expect(posted()[0]).toMatchObject({ path: '/channels/1/messages', body: { allowed_mentions: { parse: [] }, nonce: `s${league}-${when}` } });
    expect(posted()[0].body.content).toBe(`Beep boop, this is an automated message. 2 spots left in **Tumble Pass**. The live draft starts <t:${when}:R>.`);
    expect(posted()[0].body.components[0].components[0]).toMatchObject({ label: 'Join league', url: expect.stringContaining('#/join/') });
    await join();
    expect(spots()[0]).toContain('1 spot left in');
    await join();
    expect(up.size).toBe(0);
    expect(posted()).toHaveLength(1);
});

it('goes when the draft time comes or the draft starts early, and when the host takes the post down', async () => {
    await at('19:50:00');
    await at('20:00:00');
    expect(up.size).toBe(0);
    await q(`update leagues set autodraft_start_at = '2026-12-28T21:00:00Z'`);
    await q(`update league_discord set post_message_id = '5', spots_for = null, spots_sent = 0`);
    up.set('5', 'the post');
    await at('20:50:00');
    expect(spots()).toHaveLength(1);
    await q(`insert into live_drafts (league_id, phase) values ($1, 'live') on conflict (league_id) do update set phase = 'live'`, [league]);
    await at('20:52:00');
    expect(spots()).toHaveLength(0);
    await q('delete from live_drafts');
    await q('update league_discord set spots_for = null, spots_sent = 0');
    await at('20:54:00');
    expect(spots()).toHaveLength(1);
    await ask({ action: 'remove', leagueId: league });
    expect(up.size).toBe(0);
    await at('20:56:00');
    expect(posted()).toHaveLength(3);
});

it('waits until the league was announced 10 minutes ago, and skips closed, full and switched off ones', async () => {
    await q(`update league_discord set posted_at = '2026-12-28T19:45:00Z'`);
    await at('19:54:00');
    expect(posted()).toHaveLength(0);
    for (const [off, on] of [
        ['update discord_settings set spots_left_on = false', 'update discord_settings set spots_left_on = true'],
        ['update discord_settings set live_on = false', 'update discord_settings set live_on = true'],
        ['update leagues set max_teams = null', 'update leagues set max_teams = 3'],
        [`update league_discord set post_message_id = null`, `update league_discord set post_message_id = '5'`],
        [`update leagues set draft_style = 'previously_drafted', autodraft_start_at = null`, `update leagues set draft_style = 'live', autodraft_start_at = '2026-12-28T20:00:00Z'`]
    ]) {
        await q(off);
        await at('19:56:00');
        expect(posted(), off).toHaveLength(0);
        await q(on);
    }
    await at('19:56:00');
    expect(posted()).toHaveLength(1);
});

it('has its own words for autodrafts and drafts outside the site', async () => {
    await q(`update leagues set draft_style = 'autodraft'`);
    await at('19:50:00');
    expect(spots()[0]).toMatch(/The autodraft starts <t:\d+:R>\.$/);
    await q(`update leagues set draft_style = 'previously_drafted', autodraft_start_at = null`);
    await q(`update league_discord set draft_at = '2026-12-28T20:00:00Z', spots_for = null, spots_message_id = null, spots_sent = 0`);
    await at('19:52:00');
    expect(spots()[1]).toMatch(/The draft starts <t:\d+:R>\.$/);
});

it('a moved draft takes it down, and gets one more at most', async () => {
    await at('19:50:00');
    for (const [move, gone, back] of [['20:30', '19:52:00', '20:20:00'], ['21:00', '20:22:00', '20:50:00']]) {
        await q('update leagues set autodraft_start_at = $1', [`2026-12-28T${move}:00Z`]);
        await at(gone);
        expect(spots()).toHaveLength(0);
        await at(back);
    }
    expect(posted()).toHaveLength(2);
    expect(up.has('5')).toBe(true);
});

it('tries 3 times when Discord is down, and tries again to delete', async () => {
    refuse = 'POST';
    for (const time of ['19:50:00', '19:51:00', '19:52:01', '19:54:02', '19:56:03', '19:58:04']) await at(time);
    expect(posted()).toHaveLength(3);
    expect(await t.value('select busy_since from league_discord')).toBe(null);
    refuse = null;
    await q('update league_discord set spots_tries = 1');
    await at('19:59:00');
    expect(spots()).toHaveLength(1);
    refuse = 'DELETE';
    await at('20:00:30');
    expect(spots()).toHaveLength(1);
    refuse = null;
    await at('20:02:00');
    expect(up.size).toBe(0);
});

it('a message that couldn’t be deleted with the post is deleted later, also without a private channel', async () => {
    await at('19:50:00');
    refuse = 'DELETE 101';
    await join();
    await join();
    expect([...up.keys()]).toEqual(['101']);
    refuse = null;
    await at('19:53:00');
    expect(up.size).toBe(0);
});

it('a league that’s posted again waits 10 minutes too', async () => {
    await at('19:50:00');
    await ask({ action: 'remove', leagueId: league });
    await q(`update league_discord set post_message_id = '5', posted_at = now()`);
    up.set('5', 'the post');
    await join();
    await at('19:55:00');
    expect(posted()).toHaveLength(1);
});

it('one a person deleted stays deleted, and players can’t call any of it', async () => {
    await at('19:50:00');
    up.delete('101');
    await join();
    await at('19:55:00');
    expect(posted()).toHaveLength(1);
    for (const f of ['spots_left_due()', 'spots_left_claim()', 'spots_left_saved(bigint, text)'])
        for (const r of ['anon', 'authenticated']) expect(await t.value(`select has_function_privilege($1, $2, 'execute')`, [r, f]), f).toBe(false);
});
