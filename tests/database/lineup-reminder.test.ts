import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeHandler } from '../../supabase/functions/discord-league/handler';
import { addPlayer } from '../lib/world.mjs';
import { useDatabase } from './db';

const t = useDatabase();
/** Everything the bot sent to Discord. */
let sent: { channel: string; body: any }[], down: boolean, roles: any[] | null, failSaves: number;
const FANTASY = '1', TEST = '44';
const bot = makeHandler({ supabaseUrl: 'http://db', serviceKey: 'key', botToken: 'tok', siteUrl: 'https://site/', discordApi: 'http://discord' });
const run = () => bot(new Request('http://bot', { method: 'POST', body: '{"action":"remind_lineups"}' }));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const realFetch = fetch;
const due = () => t.value('select lineup_reminder_due()');

beforeEach(async () => {
    sent = [];
    down = false;
    failSaves = 0;
    roles = [{ id: '9', name: '@everyone' }, { id: '70', name: '🔔 Lineup Reminders' }, { id: '71', name: 'Mods' }];
    vi.stubGlobal('fetch', async (url: string, init: any = {}) => {
        if (url.startsWith('http://127.0.0.1')) return realFetch(url, init); // the test clock
        const { host, pathname } = new URL(url);
        const body = init.body ? JSON.parse(init.body) : {};
        if (host === 'db') {
            if (pathname.endsWith('/lineup_reminder_sent') && failSaves-- > 0) return json({ message: 'no' }, 500);
            const args = Object.keys(body);
            return json(await t.value(`select ${pathname.split('/').pop()}(${args.map((a, i) => `${a} => $${i + 1}`).join(', ')})`, Object.values(body)));
        }
        if (pathname === '/users/@me/guilds') return json([{ id: '9' }]);
        if (pathname === '/guilds/9/channels') return json([{ id: TEST, type: 0, name: '💫｜fantasy-test' }]);
        if (down) return json({ code: 0 }, 503);
        if (pathname === '/guilds/9/roles') return roles ? json(roles) : json({ code: 0 }, 500);
        sent.push({ channel: pathname.split('/')[2], body });
        return json({ id: '5' });
    });
    await t.db.query('truncate lineup_reminders');
    await t.db.query('update site_switch set closed = false');
    await t.db.query('update discord_settings set live_on = true, test_on = true, live_channel_id = $1, reminders_on = true, reminder_try = false', [FANTASY]);
});
afterEach(() => {
    vi.unstubAllGlobals();
});

it('posts nothing before Thursday, January 7, 6 PM Eastern, then posts once', async () => {
    for (const early of ['2026-12-24T23:30:00Z', '2026-12-31T23:30:00Z', '2027-01-07T22:59:00Z']) {
        await t.setNow(early);
        await run();
    }
    expect(sent).toEqual([]);
    await t.setNow('2027-01-07T23:00:30Z');
    expect(await due()).toBe(true);
    await run();
    await run();
    await t.setNow('2027-01-07T23:05:30Z');
    await run();
    expect(sent).toHaveLength(1);
    expect(sent[0].channel).toBe(FANTASY);
    const lock = Date.parse('2027-01-08T14:00:00Z') / 1000;
    expect(sent[0].body.content).toBe(`<@&70> Don't forget to set your lineups! In Gymcord Fantasy, they lock <t:${lock}:F> (<t:${lock}:R>).`);
    expect(sent[0].body.allowed_mentions).toEqual({ parse: [], roles: ['70'] });
    expect(sent[0].body.components[0].components[0]).toMatchObject({ label: 'Set your lineups', url: 'https://site/' });
});

it('posts at 6 PM Eastern in summer time too, and stops after the last week', async () => {
    await t.db.query('update ncaa_meets set week_number = 11 where season_year = 2027 and week_number > 11');
    await t.setNow('2027-03-18T21:59:00Z');
    expect(await due()).toBe(false);
    await t.setNow('2027-03-18T22:01:00Z');
    await run();
    expect(sent[0].body.content).toContain(String(Date.parse('2027-03-19T13:00:00Z') / 1000));
    await t.setNow('2027-03-25T22:01:00Z');
    await run();
    expect(sent).toHaveLength(1);
});

it('waits while the site is closed, and skips the week once it’s past midnight', async () => {
    await t.setNow('2027-01-14T23:10:00Z');
    await t.db.query('update site_switch set closed = true');
    await run();
    expect(sent).toEqual([]);
    await t.db.query('update site_switch set closed = false');
    await t.setNow('2027-01-15T05:01:00Z');
    await run();
    expect(sent).toEqual([]);
    await t.setNow('2027-01-15T04:50:00Z');
    await run();
    expect(sent).toHaveLength(1);
});

it('tries again when Discord is down', async () => {
    await t.setNow('2027-01-14T23:01:00Z');
    down = true;
    expect((await run()).status).toBe(502);
    down = false;
    await run();
    expect(sent).toHaveLength(1);
});

it('tries again if the bot stopped halfway, but not forever', async () => {
    const at = async (time: string) => {
        await t.setNow(`2027-01-14T${time}Z`);
        return Boolean(await t.value('select lineup_reminder_claim()'));
    };
    expect(await at('23:01:00')).toBe(true);
    expect(await at('23:02:00')).toBe(false);
    expect(await at('23:06:00')).toBe(true);
    expect(await at('23:11:00')).toBe(true);
    expect(await at('23:16:00')).toBe(false);
    expect(await due()).toBe(false);
});

it('goes out without the mention if the role is gone, doubled or can’t be looked up', async () => {
    const one = { id: '70', name: 'Lineup Reminders' };
    for (const [i, list] of [[], [one, { ...one, id: '72' }], null].entries()) {
        roles = list;
        await t.setNow(`2027-01-${14 + 7 * i}T23:01:00Z`);
        await run();
        expect(sent[i].body.content).toMatch(/^Don't forget/);
        expect(sent[i].body.allowed_mentions).toEqual({ parse: [], roles: [] });
    }
});

it('posts once when marking the week as sent fails at first', async () => {
    await t.setNow('2027-01-14T23:01:00Z');
    failSaves = 2;
    expect((await run()).status).toBe(200);
    await t.setNow('2027-01-14T23:10:00Z');
    await run();
    expect(sent).toHaveLength(1);
});

it('has an off switch', async () => {
    await t.setNow('2027-01-14T23:01:00Z');
    await t.db.query('update discord_settings set reminders_on = false');
    await run();
    expect(sent).toEqual([]);
});

it('a try goes to #fantasy-test once and doesn’t use up the week', async () => {
    await t.setNow('2027-01-14T23:01:00Z');
    await t.db.query('update discord_settings set reminder_try = true');
    await run();
    await run();
    expect(sent.map((s) => s.channel)).toEqual([TEST, FANTASY]);
    expect(sent[0].body.components[0].components[0].url).toBe('https://site/beta/');
    expect(sent.map((s) => s.body.content.startsWith('**Test**\n<@&70> '))).toEqual([true, false]);
});

it('a try posts nothing while the test site’s posts are off, not even a real one', async () => {
    await t.setNow('2027-01-14T23:01:00Z');
    await t.db.query('update discord_settings set reminder_try = true, test_on = false');
    await run();
    expect(sent).toEqual([]);
});

it('browsers can’t see it or set it off through the database', async () => {
    const who = await addPlayer(t.db, 'Player');
    for (const sql of ['select lineup_reminder_claim()', 'select lineup_reminder_sent(2027, 1)', 'select lineup_reminder_not_sent(2027, 1)', 'select * from lineup_reminders'])
        await expect(t.as(who, sql)).rejects.toThrow('permission denied');
});
