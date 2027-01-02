import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeHandler } from '../../supabase/functions/discord-league/handler.ts';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

// The bot's real code, talking to a throwaway database and a pretend Discord.
const t = useDatabase();
const START = '2026-12-28T17:00:00Z';
const CATEGORY = '500';
let host: Person, league: any, teams: any[], bot: (body: object, who?: Person | null) => Promise<any>;
let messages: { channel: string; body: any }[], channels: Record<string, any>, refuse: ((method: string, path: string) => [number, object] | null) | null;

const json = (body: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status });

/** The parts of Discord the bot uses. */
function discord(method: string, path: string, body: any): Response {
    const refused = refuse?.(method, path);
    if (refused) return json(refused[1], refused[0]);
    if (path === '/users/@me') return json({ id: '200' });
    if (path === '/users/@me/guilds') return json([{ id: '100' }]);
    if (path === '/guilds/100/channels' && method === 'GET') return json([{ id: '300', type: 0, name: 'fantasy' }, { id: '400', type: 0, name: 'fantasy-test' }, { id: '499', type: 4, name: 'Fantasy Leagues 3/4' }, { id: CATEGORY, type: 4, name: 'Fantasy Leagues 4/4' }]);
    if (path === '/guilds/100/channels') {
        const id = String(900 + Object.keys(channels).length);
        channels[id] = { ...body, id };
        return json(channels[id], 201);
    }
    if (path.startsWith('/guilds/100/members/')) return json({ user: { id: path.split('/')[4] }, roles: [] });
    const [, , channel, what, id] = path.split('/');
    if (!channels[channel]) return json({ code: 10003 }, 404);
    if (what === 'permissions') {
        channels[channel].permission_overwrites = [...channels[channel].permission_overwrites.filter((o: any) => o.id !== id), { ...body, id }];
        return json(null, 204);
    }
    if (what === 'messages' && method === 'POST') messages.push({ channel, body });
    return json({ id: String(7000 + messages.length) });
}

/** The data API, as the bot's service key sees it. */
async function data(path: string, body: any): Promise<Response> {
    if (path.startsWith('discord_settings')) return json((await t.db.query('select live_channel_id from discord_settings')).rows);
    if (path.startsWith('league_discord?')) return json([]);
    const fn = path.replace('rpc/', '');
    const names = Object.keys(body);
    const args = names.map((n, i) => `${n} => $${i + 1}`).join(', ');
    try {
        const { rows } = await t.db.query(`select * from ${fn}(${args}) as v`, names.map((n) => (body[n] && typeof body[n] === 'object' ? JSON.stringify(body[n]) : body[n])));
        if (fn === 'slow_draft_turns_due') return json(rows.map((r) => ({ ...r, league_id: Number(r.league_id) })));
        if (fn === 'discord_overdue') return json(rows.map((r) => r.v));
        return json(rows[0]?.v ?? null);
    } catch (e: any) {
        return json({ code: e.code, message: e.message }, 400);
    }
}

const real = globalThis.fetch;
beforeEach(async () => {
    messages = [];
    channels = {};
    refuse = null;
    vi.stubGlobal('fetch', async (input: any, init: any = {}) => {
        const url = String(input?.url ?? input);
        const body = init.body ? JSON.parse(init.body) : {};
        if (url.startsWith('http://discord.test')) return discord(init.method ?? 'GET', url.slice('http://discord.test'.length), body);
        if (url === 'http://data.test/auth/v1/user') {
            const id = (init.headers.Authorization ?? init.headers.authorization).replace('Bearer ', '');
            return id === 'none' ? json({}, 401) : json({ id });
        }
        if (url.startsWith('http://data.test/rest/v1/')) return data(url.slice('http://data.test/rest/v1/'.length), body);
        return real(input, init);
    });
    const handler = makeHandler({ supabaseUrl: 'http://data.test', serviceKey: 'key', botToken: 'tok', siteUrl: 'https://site.test/', discordApi: 'http://discord.test' });
    bot = async (body, who = null) => {
        const r = await handler(
            new Request('http://bot.test', { method: 'POST', headers: { authorization: `Bearer ${who?.id ?? 'none'}`, 'x-gymcord-site': 'test' }, body: JSON.stringify(body) })
        );
        return { status: r.status, ...(await r.json()) };
    };

    await t.setNow(START);
    await t.db.query('delete from leagues');
    await t.db.query(`update discord_settings set live_on = true, test_on = true, live_channel_id = '300'`);
    host = await addPlayer(t.db, 'Hana');
    league = await addLeague(t.db, host, { name: 'Tuesday Tumblers', draft_style: 'live', slow_draft: true, draft_order: 'snake', roster_size: 20, up_count: 10, count_score: 5, autodraft_start_at: '2026-12-28T16:59:00Z' });
    teams = [league.host];
    for (const name of ['Bo', 'Cy', 'Di']) teams.push(await addTeam(t.db, league, await addPlayer(t.db, name)));
});
afterEach(() => vi.unstubAllGlobals());

const start = async () => {
    expect(await bot({ action: 'channel', leagueId: league.id }, host)).toMatchObject({ status: 200 });
    messages = [];
    await t.value('select process_live_drafts()');
};
const pick = async (n: number, g: number) => t.as(host, 'select live_draft_pick($1, $2, $3)', [league.id, n, g]);
const upNow = async () => {
    const id = Number(await t.value('select live_draft_team(d, d.n) from live_drafts d where league_id = $1', [league.id]));
    return teams.find((x) => Number(x.id) === id);
};
const discordId = async (who: Person) => String(await t.value(`select provider_id from auth.identities where user_id = $1`, [who.id]));

describe('the bot in a slow draft', () => {
    it('makes a private channel for everyone in the league, without posting the league anywhere', async () => {
        const r = await bot({ action: 'channel', leagueId: league.id }, host);
        expect(r).toMatchObject({ status: 200 });
        const [channel, ...others] = Object.values(channels);
        expect(others).toEqual([]);
        expect(channel.parent_id).toBe(CATEGORY);
        const allowed = channel.permission_overwrites.map((o: any) => o.id);
        for (const team of teams) expect(allowed).toContain(await discordId(team.player ?? host));
        expect(messages.every((m) => m.channel === channel.id)).toBe(true);
        const rules = JSON.stringify(messages);
        expect(rules).toContain('Teams take turns on Gymcord Fantasy over several days');
        expect(rules).toContain('Gymcord Fantasy');
        // Pressing it again changes nothing.
        await bot({ action: 'channel', leagueId: league.id }, host);
        expect(Object.keys(channels)).toHaveLength(1);
    });

    it('only the host can ask for the channel', async () => {
        expect((await bot({ action: 'channel', leagueId: league.id }, teams[1].player)).status).toBe(400);
        expect((await bot({ action: 'channel', leagueId: league.id })).status).toBe(401);
        expect(channels).toEqual({});
    });

    it('tags only the person who’s up, once, with a link to pick', async () => {
        await start();
        await bot({ action: 'turns' });
        await bot({ action: 'turns' });
        expect(messages).toHaveLength(1);
        const up = await discordId((await upNow()).player ?? host);
        const m = messages[0].body;
        expect(m.allowed_mentions).toEqual({ parse: [], users: [up] });
        expect(m.content).toContain(`The slow draft is starting on Gymcord Fantasy! <@${up}>, you're up first.`);
        expect(m.content).toContain(`Choose your gymnast here: [draft room](<https://site.test/beta/#/league/${league.id}/draft>).`);

        await pick(0, 10);
        await bot({ action: 'turns' });
        const next = await discordId((await upNow()).player ?? host);
        expect(messages[1].body.allowed_mentions.users).toEqual([next]);
        // Whoever just picked is named, not tagged again.
        expect(messages[1].body.content).toContain(`<@${up}> picked `);
    });

    it('two runs at the same moment tag someone once', async () => {
        await start();
        await Promise.all([bot({ action: 'turns' }), bot({ action: 'turns' })]);
        expect(messages).toHaveLength(1);
    });

    it('tries again when Discord is down', async () => {
        await start();
        refuse = (method, path) => (method === 'POST' && path.endsWith('/messages') ? [500, { code: 0 }] : null);
        expect((await bot({ action: 'turns' })).status).toBe(200);
        expect(messages).toHaveLength(0);
        refuse = null;
        await bot({ action: 'turns' });
        expect(messages).toHaveLength(0); // waits a few minutes
        await t.setNow('2026-12-28T17:05:00Z');
        await bot({ action: 'turns' });
        expect(messages).toHaveLength(1);
    });

    it('a deleted channel can be made again, and the draft goes on there', async () => {
        await start();
        channels = {};
        await bot({ action: 'turns' });
        expect(await t.value('select channel_id from league_discord where league_id = $1', [league.id])).toBeNull();
        await bot({ action: 'channel', leagueId: league.id }, host);
        messages = [];
        await t.setNow('2026-12-28T17:05:00Z');
        await bot({ action: 'turns' });
        expect(messages.map((m) => m.body.content).join()).toContain('Choose your gymnast here');
    });

    it('reminds halfway, and the longest message fits in Discord’s 2,000 characters', async () => {
        await start();
        await bot({ action: 'turns' });
        await t.setNow('2026-12-28T18:35:00Z');
        await bot({ action: 'turns' });
        expect(messages[1].body.content).toContain("it's still your turn. Choose your gymnast here");
        for (let n = 0; n < 30; n++) await pick(n, 10 + n);
        await bot({ action: 'turns' });
        expect(messages[2].body.content).toContain('20 more picks were made before these.');
        expect(messages[2].body.content.length).toBeLessThan(2000);
        if (process.env.SAVE_MESSAGES) fs.writeFileSync(process.env.SAVE_MESSAGES, JSON.stringify(messages, null, 1));
    });
});
