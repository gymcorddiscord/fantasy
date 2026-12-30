import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeHandler } from '../../supabase/functions/discord-league/handler';
import { joinedMessages } from '../../supabase/functions/discord-league/message';
import { addLeague, addPlayer } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let calls: { method: string; path: string; body: any }[], refuse: [number, number] | null;
let host: Person, league: number;
const json = (body: unknown, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status });
const realFetch = fetch;
const q = (sql: string, params: unknown[] = []) => t.db.query(sql, params);
const bot = makeHandler({ supabaseUrl: 'http://db', serviceKey: 'key', botToken: 'tok', siteUrl: 'https://site/', discordApi: 'http://discord' });
const ask = (body: object) => bot(new Request('http://bot', { method: 'POST', headers: { authorization: 'x' }, body: JSON.stringify(body) }));
const sync = () => ask({ action: 'sync', leagueId: league });
const said = () => calls.filter((c) => c.method === 'POST' && /joined the league|^Welcome <@/.test(c.body.content ?? '')).map((c) => c.body.content);
const letIn = (id: string) => calls.some((c) => c.method === 'PUT' && c.path.endsWith(`/permissions/${id}`));
const overdue = async () => (await q('select discord_overdue()::int as id')).rows.map((r: any) => r.id);

async function join(name: string, player = 'Jo') {
    const p = await addPlayer(t.db, player);
    await q('update profiles set display_name = $2 where id = $1', [p.id, player]);
    await q('insert into league_members (league_id, user_id, team_name) values ($1, $2, $3)', [league, p.id, name]);
    const discord = (await t.value(`select provider_id from auth.identities where user_id = $1 and provider = 'discord'`, [p.id])) as string;
    return { id: p.id, discord, rename: (to: string) => q('update league_members set team_name = $3 where league_id = $1 and user_id = $2', [league, p.id, to]) };
}

beforeEach(async () => {
    [calls, refuse] = [[], null];
    vi.stubGlobal('fetch', async (url: string, init: any = {}) => {
        if (url.startsWith('http://127.0.0.1')) return realFetch(url, init); // the test clock
        const { host: where, pathname } = new URL(url);
        const body = init.body ? JSON.parse(init.body) : {};
        if (where === 'db') {
            const fn = pathname.split('/').pop()!;
            if (fn === 'user') return json({ id: host.id });
            if (fn === 'league_discord') return json([]);
            const args = Object.keys(body);
            const values = args.map((a) => (a === 'p_patch' ? JSON.stringify(body[a]) : body[a]));
            const { rows } = await q(`select * from ${fn}(${args.map((a, i) => `${a} => $${i + 1}`).join(', ')}) as v`, values);
            if (fn === 'discord_new_names') return json(rows);
            return json(fn === 'discord_overdue' ? rows.map((r: any) => Number(r.v)) : rows[0].v || null);
        }
        calls.push({ method: init.method, path: pathname, body });
        if (refuse && body.content?.includes('joined the league')) return json({ code: refuse[1] }, refuse[0]);
        if (init.method === 'GET' && pathname.endsWith('/messages')) return json([]);
        if (pathname.endsWith('/guilds')) return json([{ id: 'g' }]);
        if (pathname.endsWith('/channels')) return json([{ id: 'c', type: 0, name: 'fantasy-test' }]);
        if (pathname.endsWith('/emojis')) return json([{ id: '9', name: 'anyastare' }]);
        return init.method === 'POST' || init.method === 'GET' ? json({ id: 'm1' }) : json(null, 204);
    });
    await t.setNow('2026-12-28T17:00:00Z');
    await q('delete from leagues');
    host = await addPlayer(t.db, 'Host');
    league = ((await addLeague(t.db, host, { draft_style: 'live', max_teams: 20, autodraft_start_at: '2026-12-29T20:00:00Z' })) as any).id;
    await q(`insert into league_discord (league_id, status, channel_id) values ($1, 'closed', '77')`, [league]);
    await sync(); // the channel opens with the host in it
});
afterEach(() => {
    vi.unstubAllGlobals();
});

it('lets someone in right away, and announces them once they name their team', async () => {
    expect(said()).toHaveLength(1);
    expect(said()[0]).toMatch(/^Welcome <@/);
    calls = [];
    const jo = await join('Jo’s team');
    await sync();
    expect(letIn(jo.discord)).toBe(true);
    expect(said()).toEqual([]);
    expect(await overdue()).toEqual([]);

    await jo.rename('Sloppy Seconds');
    await sync();
    expect(said()).toEqual([`<@${jo.discord}> joined the league and named their team "Sloppy Seconds."`]);
    expect(calls.find((c) => c.body.content?.includes('Sloppy'))!.body.allowed_mentions).toEqual({ parse: [], users: [jo.discord] });

    await jo.rename('Another Name');
    await sync();
    expect(said()).toHaveLength(1);
    expect(await overdue()).toEqual([]);
});

it('also waits when the site had to number the name, and with a long player name', async () => {
    calls = [];
    await join('New team 123');
    await join('ABCDEFGHIJKLMNOPQRSTU’s team', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    await sync();
    expect(said()).toEqual([]);
});

it('announces someone who doesn’t name their team in 10 minutes, once', async () => {
    calls = [];
    const jo = await join('Jo’s team');
    await sync();
    await t.setNow('2026-12-28T17:09:00Z');
    expect(await overdue()).toEqual([]);
    await t.setNow('2026-12-28T17:11:00Z');
    expect(await overdue()).toEqual([league]);
    await ask({ action: 'tidy' });
    expect(said()).toEqual([`<@${jo.discord}> joined the league but hasn't picked a name yet <:anyastare:9> (You can update your team name in Team settings.)`]);
    await jo.rename('Late Bloomers');
    await sync();
    expect(said()).toHaveLength(1);
    expect(await overdue()).toEqual([]);
});

it('the schedule announces a name the page didn’t report, and tries again after a problem', async () => {
    calls = [];
    const jo = await join('Jo’s team');
    await sync();
    await jo.rename('Beam Me Up!');
    expect(await overdue()).toEqual([league]);
    refuse = [500, 0];
    await ask({ action: 'tidy' });
    expect(await overdue()).toEqual([league]);
    calls = [];
    refuse = null;
    await ask({ action: 'tidy' });
    expect(said()).toEqual([`<@${jo.discord}> joined the league and named their team "Beam Me Up!"`]);
    expect(await overdue()).toEqual([]);
});

it('stops trying when the channel is gone or Discord turns the message down', async () => {
    await join('Locked Out');
    refuse = [403, 50013];
    await sync();
    expect(await overdue()).toEqual([]);
    expect(await t.value('select channel_id from league_discord')).toBe('77');
    await join('No Channel', 'Al');
    refuse = [404, 10003];
    await sync();
    expect(await overdue()).toEqual([]);
    expect(await t.value('select channel_id from league_discord')).toBe(null);
});

it('says nothing about people who were welcomed before this update', async () => {
    const jo = await join('Jo’s team');
    await q('update league_discord set given_access = given_access || $1::text, announced = null', [jo.discord]);
    calls = [];
    await jo.rename('Old News');
    expect(await overdue()).toEqual([]);
    await sync();
    expect(said()).toEqual([]);
    const al = await join('New Here', 'Al');
    await sync();
    expect(said()).toEqual([`<@${al.discord}> joined the league and named their team "New Here."`]);
});

it('announces someone who left and came back', async () => {
    const jo = await join('First');
    await sync();
    await q('delete from league_members where user_id = $1', [jo.id]);
    await sync();
    calls = [];
    await q(`insert into league_members (league_id, user_id, team_name) values ($1, $2, 'Second')`, [league, jo.id]);
    await sync();
    expect(said()).toEqual([`<@${jo.discord}> joined the league and named their team "Second."`]);
});

it('keeps pings, links and formatting out, and fits many people', () => {
    const text = (team: string) => joinedMessages([{ discord_id: '1', team }])[0].content;
    expect(text('@everyone **hi**')).toBe('<@1> joined the league and named their team "\\@everyone \\*\\*hi\\*\\*."');
    expect(text('a\n\n# b')).toBe('<@1> joined the league and named their team "a \\# b."');
    expect(joinedMessages([{ discord_id: '1', team: null }])[0].content).toBe("<@1> joined the league but hasn't picked a name yet (You can update your team name in Team settings.)");
    // Two people without a name share one hint, and someone with a name never gets it.
    expect(joinedMessages([{ discord_id: '1', team: null }, { discord_id: '2', team: null }, { discord_id: '3', team: 'Owls' }])[0].content).toBe(
        '<@1> joined the league but hasn\'t picked a name yet\n<@2> joined the league but hasn\'t picked a name yet (You can update your team name in Team settings.)\n<@3> joined the league and named their team "Owls."'
    );
    expect(text('https://bad.example')).toBe('<@1> joined the league.');
    expect(text('a' + '😀'.repeat(60))).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
    const many = joinedMessages(Array.from({ length: 25 }, (_, i) => ({ discord_id: String(10 ** 18 + i), team: '*'.repeat(100) })));
    expect(many).toHaveLength(3);
    for (const m of many) expect(m.content.length).toBeLessThanOrEqual(2000);
});

it('only the bot can ask for the names', async () => {
    await expect(t.as(host, 'select * from discord_new_names($1)', [league])).rejects.toThrow(/permission denied/);
});
