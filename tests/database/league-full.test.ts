import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeHandler } from '../../supabase/functions/discord-league/handler';
import { addLeague, addPlayer } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let calls: { method: string; path: string; body: any }[], refuse: boolean;
let host: Person, league: number, hostDiscord: string;
const json = (body: unknown, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status });
const realFetch = fetch;
const q = (sql: string, params: unknown[] = []) => t.db.query(sql, params);
const bot = makeHandler({ supabaseUrl: 'http://db', serviceKey: 'key', botToken: 'tok', siteUrl: 'https://site/', discordApi: 'http://discord' });
const sync = () => bot(new Request('http://bot', { method: 'POST', headers: { authorization: 'x' }, body: JSON.stringify({ action: 'sync', leagueId: league }) }));
const full = () => calls.filter((c) => c.method === 'POST' && c.body.content?.includes('league is now full'));
const DRAFT = '2026-12-29T20:00:00Z', at = Date.parse(DRAFT) / 1000, when = `<t:${at}:F> (<t:${at}:R>)`;
async function join() {
    const p = await addPlayer(t.db, 'Player');
    await q(`insert into league_members (league_id, user_id, team_name) values ($1, $2, $3)`, [league, p.id, `Team ${p.id}`.slice(0, 20)]);
    await sync();
}

beforeEach(async () => {
    calls = [];
    refuse = false;
    vi.stubGlobal('fetch', async (url: string, init: any = {}) => {
        if (url.startsWith('http://127.0.0.1')) return realFetch(url, init); // the test clock
        const { host: where, pathname } = new URL(url);
        const body = init.body ? JSON.parse(init.body) : {};
        if (where === 'db') {
            const fn = pathname.split('/').pop();
            if (fn === 'user') return json({ id: host.id });
            if (fn === 'discord_overdue') return json([]);
            const args = Object.keys(body);
            return json(await t.value(`select ${fn}(${args.map((a, i) => `${a} => $${i + 1}`).join(', ')})`, Object.values(body)) || null);
        }
        calls.push({ method: init.method, path: pathname, body });
        if (refuse && body.content?.includes('league is now full')) return json({ code: 0 }, 500);
        if (init.method === 'GET' && pathname.endsWith('/messages')) return json([]);
        return init.method === 'POST' || init.method === 'GET' ? json({ id: 'm1' }) : json(null, 204);
    });
    await t.setNow('2026-12-28T17:00:00Z');
    await q('delete from leagues');
    host = await addPlayer(t.db, 'Host');
    hostDiscord = (await t.value(`select provider_id from auth.identities where user_id = $1 and provider = 'discord'`, [host.id])) as string;
    league = ((await addLeague(t.db, host, { draft_style: 'live', max_teams: 3, autodraft_start_at: DRAFT })) as any).id;
    await q(`insert into league_discord (league_id, status, channel_id, post_channel_id, post_message_id, posted_at) values ($1, 'open', '77', '1', '5', now())`, [league]);
});
afterEach(() => {
    vi.unstubAllGlobals();
});

it('tells the host once, in the league’s channel, after the post is down', async () => {
    await join();
    expect(full()).toEqual([]);
    await join();
    await sync();
    expect(full()).toHaveLength(1);
    expect(full()[0].path).toBe('/channels/77/messages');
    expect(full()[0].body).toEqual({
        content: `<@${hostDiscord}> Beep boop, this is an automated message. FYI, the league is now full and the announcement post has been taken down. The live draft starts ${when}.`,
        allowed_mentions: { parse: [], users: [hostDiscord] },
        nonce: 'full-5',
        enforce_nonce: true
    });
    expect(calls.findIndex((c) => c.method === 'DELETE' && c.path.endsWith('/messages/5'))).toBeLessThan(calls.indexOf(full()[0]));
});

it('works for autodrafts and for drafts outside the site too', async () => {
    await q(`update leagues set draft_style = 'autodraft', max_teams = 2`);
    await join();
    await q(`update leagues set draft_style = 'previously_drafted', autodraft_start_at = null, max_teams = 3`);
    await q(`update league_discord set post_message_id = '6'`);
    await join();
    await q('update leagues set max_teams = 4');
    await q(`update league_discord set post_message_id = '7', draft_at = $1`, [DRAFT]);
    await join();
    expect(full().map((c) => c.body.content.split('taken down.')[1])).toEqual([` The autodraft starts ${when}.`, '', ` Your draft starts ${when}.`]);
});

it('says nothing when the draft time passed, or the league has no channel', async () => {
    await q('update league_discord set channel_id = null');
    await q('update leagues set max_teams = 2');
    await join();
    expect(full()).toEqual([]);
    await q(`update league_discord set channel_id = '77', post_message_id = '6'`);
    await t.setNow('2026-12-29T20:05:00Z');
    await sync();
    expect(full()).toEqual([]);
    expect(await t.value('select post_message_id from league_discord')).toBe(null);
});

it('someone leaving and another joining doesn’t say it again', async () => {
    await q('update leagues set max_teams = 2');
    await join();
    await q(`delete from league_members where league_id = $1 and user_id <> $2`, [league, host.id]);
    await sync();
    await join();
    expect(full()).toHaveLength(1);
});

it('still takes the post down if the message can’t go out', async () => {
    refuse = true;
    await q('update leagues set max_teams = 2');
    await join();
    expect(await t.value('select post_message_id from league_discord')).toBe(null);
    expect(await t.value('select busy_since from league_discord')).toBe(null);
});
