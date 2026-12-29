import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeHandler } from '../../supabase/functions/discord-league/handler';
import { addLeague, addPlayer } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
/** What the bot sent to and deleted from Discord. */
let sent: { channel: string; body: any }[], deleted: string[], emojis: any[] | null, down: boolean, loseAnswer: boolean;
let host: Person, league: number;
const bot = makeHandler({ supabaseUrl: 'http://db', serviceKey: 'key', botToken: 'tok', siteUrl: 'https://site/', discordApi: 'http://discord' });
const run = () => bot(new Request('http://bot', { method: 'POST', body: '{"action":"remind_drafts"}' }));
const json = (body: unknown, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status });
const realFetch = fetch;
const q = (sql: string, params: unknown[] = []) => t.db.query(sql, params);
const draftAt = (iso: string | null) => q('update leagues set autodraft_start_at = $2 where id = $1', [league, iso]);
const announcedAt = (iso: string | null) => q('update league_discord set posted_at = $2 where league_id = $1', [league, iso]);
/** 2 seconds past, because the test clock is only right to the second. */
const setNow = (time: string) => t.setNow(new Date(Date.parse(time) + 2000).toISOString());
/** Runs the bot at each time and says how many reminders are up in all. */
async function at(...times: string[]) {
    for (const time of times) {
        await setNow(time);
        await run();
    }
    return sent.length;
}

beforeEach(async () => {
    sent = [];
    deleted = [];
    emojis = [{ name: 'other', id: '1' }, { name: 'livvy', id: '5', available: true }];
    down = loseAnswer = false;
    vi.stubGlobal('fetch', async (url: string, init: any = {}) => {
        if (url.startsWith('http://127.0.0.1')) return realFetch(url, init); // the test clock
        const { host: where, pathname } = new URL(url);
        const body = init.body ? JSON.parse(init.body) : {};
        const parts = pathname.split('/');
        if (where === 'db') {
            const args = Object.keys(body);
            return json(await t.value(`select ${parts.pop()}(${args.map((a, i) => `${a} => $${i + 1}`).join(', ')})`, Object.values(body)));
        }
        if (down) return json({ code: 0 }, 503);
        if (pathname === '/guilds/9/emojis') return emojis ? json(emojis) : json({ code: 0 }, 500);
        if (init.method === 'DELETE') return deleted.push(parts[4]), json(null, 204);
        sent.push({ channel: parts[2], body });
        return loseAnswer ? json({ code: 0 }, 503) : json({ id: `m${sent.length}` });
    });
    await t.setNow('2026-12-26T12:00:00Z');
    await q('delete from leagues');
    await q('update site_switch set closed = false');
    await q('update discord_settings set live_on = true, test_on = true, draft_reminders_on = true');
    host = await addPlayer(t.db, 'Host');
    league = ((await addLeague(t.db, host, { draft_style: 'live', max_teams: 8 })) as any).id;
    await q(`insert into league_discord (league_id, guild_id, channel_id, posted_at) values ($1, '9', '77', '2026-12-28T15:00:00Z')`, [league]);
    await draftAt('2026-12-28T20:00:00Z');
});
afterEach(() => {
    vi.unstubAllGlobals();
});

it('announced the same day: once, 10 minutes before', async () => {
    expect(await at('2026-12-28T19:00:00Z', '2026-12-28T19:49:00Z')).toBe(0);
    expect(await at('2026-12-28T19:50:00Z', '2026-12-28T19:51:00Z', '2026-12-28T19:55:00Z', '2026-12-28T20:01:00Z')).toBe(1);
});

it('announced the day before: once, 1 hour before', async () => {
    await announcedAt('2026-12-28T02:00:00Z'); // 9 PM Eastern on the 27th
    expect(await at('2026-12-28T18:59:00Z')).toBe(0);
    expect(await at('2026-12-28T19:00:00Z', '2026-12-28T19:50:00Z')).toBe(1);
});

it('says when, mentions the league, and links to the draft list', async () => {
    await q(`update leagues set name = 'Beam *Team* https://bad.example/x' where id = $1`, [league]);
    const player = await addPlayer(t.db, 'Player');
    await q(`insert into league_members (league_id, user_id, team_name) values ($1, $2, 'Team')`, [league, player.id]);
    const ids = (await q(`select provider_id from auth.identities where user_id = any($1) and provider = 'discord'`, [[host.id, player.id]])).rows.map((r) => r.provider_id).sort();
    await at('2026-12-28T19:50:00Z');
    const [{ channel, body }] = sent;
    expect(channel).toBe('77');
    expect(body.content).toContain(`set for <t:${Date.parse('2026-12-28T20:00:00Z') / 1000}:t>`);
    expect(body.content).toContain('The Beam \\*Team\\* live draft is set for');
    expect(body.content).toMatch(/^Beep boop/);
    expect(body.content.length).toBeLessThan(2000);
    expect(ids.length).toBe(2);
    expect([...body.allowed_mentions.users].sort()).toEqual(ids);
    expect(body.allowed_mentions.parse).toEqual([]);
    for (const id of ids) expect(body.content).toContain(`<@${id}>`);
    expect(body.components[0].components[0].url).toBe(`https://site/#/league/${league}`);
    expect(body.nonce.length).toBeLessThanOrEqual(25);
});

it('has the server’s own emoji, and goes out without it if it’s missing', async () => {
    await at('2026-12-28T19:50:00Z');
    expect(sent[0].body.content).toContain('Ready to Geaux? <:livvy:5> The');
    for (const none of [[], [{ name: 'livvy', id: '5', available: false }], null]) {
        emojis = none;
        await q('update league_discord set draft_reminder_for = null, draft_reminders_sent = 0');
        await at('2026-12-28T19:51:00Z');
        expect(sent.pop()!.body.content).toContain('Ready to Geaux? The');
    }
    expect(sent).toHaveLength(1);
});

it('an autodraft gets its own words, a day before', async () => {
    await q(`update leagues set draft_style = 'autodraft' where id = $1`, [league]);
    await announcedAt('2026-12-26T20:00:00Z');
    expect(await at('2026-12-27T19:59:00Z')).toBe(0);
    expect(await at('2026-12-27T20:00:00Z', '2026-12-28T19:00:00Z', '2026-12-28T19:50:00Z')).toBe(1);
    expect(sent[0].body.content).toContain(`autodraft is set for <t:${Date.parse('2026-12-28T20:00:00Z') / 1000}:F>`);
    expect(sent[0].body.content).not.toContain('live draft');
});

it('an autodraft announced less than a day ahead still gets a reminder', async () => {
    const when = async (announced: string) => ((await t.value('select autodraft_reminder_at($1, $2)', [announced, '2026-12-28T20:00:00Z'])) as Date | null)?.toISOString() ?? null;
    expect(await when('2026-12-27T20:00:00Z')).toBe('2026-12-27T20:00:00.000Z');
    expect(await when('2026-12-27T20:01:00Z')).toBe('2026-12-28T19:00:00.000Z');
    expect(await when('2026-12-28T19:01:00Z')).toBe('2026-12-28T19:50:00.000Z');
    expect(await when('2026-12-28T19:51:00Z')).toBe(null);
});

it('works out the time around midnight and for late announcements', async () => {
    const when = async (announced: string, draft: string) => ((await t.value('select draft_reminder_at($1, $2)', [announced, draft])) as Date | null)?.toISOString() ?? null;
    // Announced 11:40 PM Eastern for 12:20 AM: a new day, but an hour before had already passed.
    expect(await when('2026-12-28T04:40:00Z', '2026-12-28T05:20:00Z')).toBe('2026-12-28T05:10:00.000Z');
    expect(await when('2026-12-28T19:50:00Z', '2026-12-28T20:00:00Z')).toBe('2026-12-28T19:50:00.000Z');
    expect(await when('2026-12-28T19:51:00Z', '2026-12-28T20:00:00Z')).toBe(null);
});

it('a moved draft gets a new reminder, and the old one goes away', async () => {
    await at('2026-12-28T19:50:00Z');
    await draftAt('2026-12-28T21:00:00Z');
    expect(await at('2026-12-28T19:52:00Z')).toBe(1);
    expect(deleted).toEqual(['m1']);
    expect(await at('2026-12-28T20:50:00Z', '2026-12-28T20:51:00Z')).toBe(2);
    expect(deleted).toEqual(['m1']);
});

it('moved a little: the new one replaces the old one right away', async () => {
    await at('2026-12-28T19:50:00Z');
    await draftAt('2026-12-28T20:02:00Z');
    expect(await at('2026-12-28T19:53:00Z', '2026-12-28T19:54:00Z')).toBe(2);
    expect(deleted).toEqual(['m1']);
});

it('a host who keeps moving the draft can’t ping everyone more than 3 times', async () => {
    for (let m = 0; m < 6; m++) {
        await draftAt(`2026-12-28T20:0${m}:00Z`);
        await at(`2026-12-28T19:5${m + 3}:00Z`);
    }
    expect(sent).toHaveLength(3);
});

it('tries again if the old one couldn’t be deleted', async () => {
    await at('2026-12-28T19:50:00Z');
    await draftAt('2026-12-28T21:00:00Z');
    down = true;
    await at('2026-12-28T19:52:00Z');
    down = false;
    await at('2026-12-28T19:54:00Z', '2026-12-28T19:56:00Z');
    expect(deleted).toEqual(['m1']);
});

it('moved away and back: a new reminder under a new name, so Discord doesn’t drop it as a repeat', async () => {
    await at('2026-12-28T19:50:00Z');
    await draftAt('2026-12-28T21:00:00Z');
    await at('2026-12-28T19:52:00Z');
    await draftAt('2026-12-28T20:00:00Z');
    expect(await at('2026-12-28T19:53:00Z')).toBe(2);
    expect(sent[0].body.nonce).not.toBe(sent[1].body.nonce);
});

it('works for a league restored from a copy made before this update', async () => {
    await q('update league_discord set draft_reminder_tries = null, draft_reminders_sent = null');
    loseAnswer = true;
    await at('2026-12-28T19:50:00Z');
    loseAnswer = false;
    expect(await at('2026-12-28T19:52:30Z', '2026-12-28T19:54:00Z')).toBe(2);
    expect(await t.value('select draft_reminders_sent from league_discord')).toBe(1);
});

it('called off after the reminder: it’s deleted, and nothing new is posted', async () => {
    await at('2026-12-28T19:50:00Z');
    await draftAt(null);
    expect(await at('2026-12-28T19:52:00Z', '2026-12-28T19:53:00Z')).toBe(1);
    expect(deleted).toEqual(['m1']);
});

it('nothing once the draft has started early or is over', async () => {
    await q(`insert into live_drafts (league_id, phase) values ($1, 'live')`, [league]);
    expect(await at('2026-12-28T19:50:00Z')).toBe(0);
    await q('delete from live_drafts');
    await q('update leagues set autodraft_completed_at = now() where id = $1', [league]);
    expect(await at('2026-12-28T19:51:00Z')).toBe(0);
});

it('nothing for drafts outside the site, leagues without a channel, or leagues never announced', async () => {
    await q(`update leagues set draft_style = 'previously_drafted' where id = $1`, [league]);
    expect(await at('2026-12-28T19:50:00Z')).toBe(0);
    await q(`update leagues set draft_style = 'live' where id = $1`, [league]);
    await announcedAt(null);
    expect(await at('2026-12-28T19:51:00Z')).toBe(0);
    await announcedAt('2026-12-28T15:00:00Z');
    await q('update league_discord set channel_id = null');
    expect(await at('2026-12-28T19:52:00Z')).toBe(0);
});

it('waits while the site is closed, and has an off switch', async () => {
    await q('update site_switch set closed = true');
    expect(await at('2026-12-28T19:50:00Z')).toBe(0);
    await q('update site_switch set closed = false');
    await q('update discord_settings set draft_reminders_on = false');
    expect(await at('2026-12-28T19:51:00Z')).toBe(0);
    await q('update discord_settings set draft_reminders_on = true, live_on = false');
    expect(await at('2026-12-28T19:52:00Z')).toBe(0);
    await q('update discord_settings set live_on = true');
    expect(await at('2026-12-28T19:53:00Z')).toBe(1);
});

it('leagues from the test site link to the test site', async () => {
    await q('update league_discord set test = true');
    await at('2026-12-28T19:50:00Z');
    expect(sent[0].body.components[0].components[0].url).toBe(`https://site/beta/#/league/${league}`);
});

it('tries again when Discord is down', async () => {
    down = true;
    await at('2026-12-28T19:50:00Z');
    down = false;
    expect(await at('2026-12-28T19:51:00Z')).toBe(0);
    expect(await at('2026-12-28T19:52:30Z', '2026-12-28T19:55:00Z')).toBe(1);
});

it('gives up after 3 tries, always under the same name so Discord can drop repeats', async () => {
    loseAnswer = true;
    expect(await at('2026-12-28T19:50:00Z', '2026-12-28T19:52:30Z', '2026-12-28T19:55:00Z', '2026-12-28T19:57:30Z')).toBe(3);
    expect(new Set(sent.map((s) => s.body.nonce)).size).toBe(1);
});

it('two runs at the same moment post once', async () => {
    await setNow('2026-12-28T19:50:00Z');
    await Promise.all([run(), run()]);
    expect(sent).toHaveLength(1);
});

it('browsers can’t set it off through the database', async () => {
    for (const who of [host, null])
        for (const sql of ['select draft_reminders_claim()', 'select * from draft_reminders_due()', `select draft_reminder_sent(1, now(), 'x')`, `select draft_reminder_gone(1, 'x')`])
            await expect(t.as(who, sql)).rejects.toThrow('permission denied');
});

it('a slow draft: a day before, even if the league was never posted, and it says nobody has to be online', async () => {
    await q('update leagues set slow_draft = true, created_at = $2 where id = $1', [league, '2026-12-26T12:00:00Z']);
    await announcedAt(null);
    expect(await at('2026-12-27T19:59:00Z')).toBe(0);
    expect(await at('2026-12-27T20:00:00Z', '2026-12-28T19:00:00Z', '2026-12-28T19:50:00Z', '2026-12-28T20:01:00Z')).toBe(1);
    expect(sent[0].body.content).toContain('slow draft starts <t:');
    expect(sent[0].body.content).toContain("You don't need to be online");
    expect(sent[0].body.content).not.toContain('live draft');
});
