import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeHandler } from '../../supabase/functions/discord-league/handler';
import { DRAFT_DONE, LINEUPS } from '../../supabase/functions/discord-league/message';
import { addLeague, addPlayer } from '../lib/world.mjs';
import { useDatabase } from './db';

const t = useDatabase();
let calls: { method: string; path: string; body: any }[];
let league: number;
const json = (body: unknown, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status });
const realFetch = fetch;
const q = (sql: string, params: unknown[] = []) => t.db.query(sql, params);
const bot = makeHandler({ supabaseUrl: 'http://db', serviceKey: 'key', botToken: 'tok', siteUrl: 'https://site/', discordApi: 'http://discord' });
const tidy = async () => {
    calls = [];
    const r = await bot(new Request('http://bot', { method: 'POST', headers: { authorization: 'x' }, body: JSON.stringify({ action: 'tidy' }) }));
    expect(r.status).toBe(200);
    return calls.filter((c) => c.method === 'PATCH' && c.path === '/channels/77/messages/9').map((c) => c.body.embeds[0].fields);
};
const due = async () => (await q('select pinned_rules_due()::int as id')).rows.map((r: any) => r.id);
const names = (fields: { name: string }[]) => fields.map((f) => f.name);

beforeEach(async () => {
    vi.stubGlobal('fetch', async (url: string, init: any = {}) => {
        if (url.startsWith('http://127.0.0.1')) return realFetch(url, init); // the test clock
        const { host: where, pathname } = new URL(url);
        const body = init.body ? JSON.parse(init.body) : {};
        if (where === 'db') {
            const fn = pathname.split('/').pop()!;
            if (!['pinned_rules_due', 'discord_begin_sync', 'discord_save', 'discord_league_state'].includes(fn)) return json([]);
            if (fn === 'pinned_rules_due') return json(await due());
            const args = Object.keys(body);
            return json(await t.value(`select ${fn}(${args.map((a, i) => `${a} => $${i + 1}`).join(', ')})`, Object.values(body)) || null);
        }
        calls.push({ method: init.method, path: pathname, body });
        return init.method === 'POST' || init.method === 'GET' ? json({ id: 'm1' }) : json(null, 204);
    });
    await t.setNow('2026-12-28T17:00:00Z');
    await q('delete from leagues');
    const host = await addPlayer(t.db, 'Host');
    league = ((await addLeague(t.db, host, { draft_style: 'live', max_teams: 3, pool_limit: 'freshmen', autodraft_start_at: '2026-12-29T20:00:00Z' })) as any).id;
    await q(`insert into league_discord (league_id, status, channel_id, rules_message_id, rules_text) values ($1, 'closed', '77', '9', '{"content":"older words"}')`, [league]);
});
afterEach(() => {
    vi.unstubAllGlobals();
});

it('writes older pinned rules again once, by editing the same message', async () => {
    const [fields, ...more] = await tidy();
    expect(more).toEqual([]);
    expect(names(fields)).toEqual(['📍 Where everything happens', '📋 Draft', LINEUPS, '🤸 Teams and scores', '🔁 Trades', '🏆 Season']);
    expect(calls.some((c) => c.method === 'POST' && c.path.endsWith('/77/messages') && c.body.embeds)).toBe(false);
    expect(await tidy()).toEqual([]);
});

it('answers the timed job in time when Discord is slow, and finishes after that', async () => {
    let rest: Promise<unknown> | undefined;
    const slow = makeHandler({ supabaseUrl: 'http://db', serviceKey: 'key', botToken: 'tok', siteUrl: 'https://site/', discordApi: 'http://discord', answerWithin: 50, goOn: (work) => (rest = work) });
    const stubbed = fetch;
    let discord!: () => void;
    const ready = new Promise<void>((ok) => (discord = ok));
    vi.stubGlobal('fetch', async (url: string, init: any) => {
        if (url.startsWith('http://discord')) await ready;
        return stubbed(url, init);
    });
    calls = [];
    const r = await slow(new Request('http://bot', { method: 'POST', body: JSON.stringify({ action: 'tidy' }) }));
    expect(r.status).toBe(200);
    expect(calls).toEqual([]);
    expect(await due()).toEqual([league]);
    discord();
    await rest;
    expect(calls.some((c) => c.method === 'PATCH' && c.path === '/channels/77/messages/9')).toBe(true);
    expect(await due()).toEqual([]);
});

it('says when a timed job breaks right away', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', async () => new Response('"no"', { status: 500 }));
    const broken = makeHandler({ supabaseUrl: 'http://db', serviceKey: 'key', botToken: 'tok', siteUrl: 'https://site/', discordApi: 'http://discord', goOn: () => {} });
    expect((await broken(new Request('http://bot', { method: 'POST', body: JSON.stringify({ action: 'tidy' }) }))).status).toBe(502);
    vi.restoreAllMocks();
});

it('changes the Draft part once when the draft ends', async () => {
    await tidy();
    await q('update leagues set autodraft_completed_at = now() where id = $1', [league]);
    const [fields, ...more] = await tidy();
    expect(more).toEqual([]);
    expect(fields[1].value).toBe(`${DRAFT_DONE} Any gymnast you add during the season has to be from the draft pool.\n**Draft pool:** Freshmen only.`);
    expect(await tidy()).toEqual([]);
});

it('picks other leagues each time, so ten broken channels don’t hold up the rest', async () => {
    for (let i = 0; i < 30; i++) {
        const { id } = (await addLeague(t.db, await addPlayer(t.db, 'Other host'), { draft_style: 'live' })) as any;
        await q(`insert into league_discord (league_id, status, channel_id) values ($1, 'closed', $2)`, [id, `9${id}`]);
    }
    const seen = new Set<number>();
    for (let i = 0; i < 40; i++) {
        const ids = await due();
        expect(ids).toHaveLength(10);
        ids.forEach((id: number) => seen.add(id));
    }
    expect(seen.size).toBe(31);
});

it('leaves out sheet drafts that ended and leagues with no channel, and only the bot can ask', async () => {
    await tidy();
    await q(`update leagues set autodraft_completed_at = now(), draft_style = 'previously_drafted'`);
    expect(await due()).toEqual([]);
    await q('update league_discord set rules_text = null');
    expect(await due()).toEqual([league]);
    await q('update league_discord set channel_id = null');
    expect(await due()).toEqual([]);
    await expect(t.as(null, 'select pinned_rules_due()')).rejects.toThrow('permission denied');
    await expect(t.as(await addPlayer(t.db, 'Fan') as any, 'select pinned_rules_due()')).rejects.toThrow('permission denied');
});
