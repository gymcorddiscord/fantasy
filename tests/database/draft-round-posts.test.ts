import pg from 'pg';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeHandler } from '../../supabase/functions/discord-league/handler.ts';
import { roundMessages, type RoundsState } from '../../supabase/functions/discord-league/message.ts';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

// The bot's real code, posting a live draft's rounds to a pretend Discord.
const t = useDatabase();
const START = '2026-12-28T17:00:00Z';
let host: Person, league: any, teams: any[], clock: number;
let posts: { path: string; content: string; allowed_mentions: object }[], refuse: [number, object] | null, accept: number;
const real = globalThis.fetch;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const q = async (sql: string, args: unknown[] = []) => (await t.db.query(sql, args)).rows;
const call = async (who: Person, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const bot = makeHandler({ supabaseUrl: 'http://db', serviceKey: 'key', botToken: 'tok', siteUrl: 'https://site/', discordApi: 'http://discord' });
const due = async () => (await q('select league_id::int as id from live_draft_rounds_due()')).map((r: any) => r.id);

/** What the job does every minute: look if there's news, and only then call the bot. Returns what was posted. */
async function minute() {
    posts = [];
    clock += 61_000;
    await t.setNow(new Date(clock).toISOString());
    if ((await due()).length) expect((await bot(new Request('http://bot', { method: 'POST', body: JSON.stringify({ action: 'rounds' }) }))).status).toBe(200);
    return posts.map((p) => p.content);
}
const draft = async () => (await q('select * from live_drafts where league_id = $1', [league.id]))[0];
const pick = async (g: number) => call(host, 'live_draft_pick', league.id, (await draft()).n, g);
const settings = (patch: object) => call(host, 'update_league_settings', league.id, JSON.stringify(patch));
const name = async (g: number) => String(await t.value(`select g.first_name || ' ' || g.last_name || ' (' || s.short_name || ')' from gymnasts g join ncaa_teams s on s.id = g.ncaa_team_id where g.id = $1`, [g]));
const who = async (team: any) => String(await t.value('select display_name from profiles where id = $1', [team.player.id]));

async function setUp(extra: any = {}, { start = true, players = 2 } = {}) {
    clock = Date.parse(START);
    await t.setNow(START);
    host = await addPlayer(t.db, 'Hana');
    league = await addLeague(t.db, host, { draft_style: 'live', draft_order: 'snake', roster_size: 5, up_count: 2, count_score: 1, post_picks: true, ...extra });
    teams = [league.host];
    for (let i = 1; i < players; i++) teams.push(await addTeam(t.db, league, await addPlayer(t.db, `P${i}`)));
    await q(`insert into league_discord (league_id, channel_id, test) values ($1, '77', true) on conflict (league_id) do update set channel_id = '77'`, [league.id]);
    await q('update discord_settings set live_on = true, test_on = true');
    if (start) await call(host, 'live_draft_start', league.id);
}

beforeEach(async () => {
    await q('delete from leagues');
    refuse = null;
    accept = 0;
    vi.stubGlobal('fetch', async (input: any, init: any = {}) => {
        const url = String(input?.url ?? input);
        const body = init.body ? JSON.parse(init.body) : {};
        if (url.startsWith('http://discord')) {
            if (refuse && accept-- <= 0) return json(refuse[1], refuse[0]);
            posts.push({ path: url.slice('http://discord'.length), ...body });
            return json({ id: '1' });
        }
        if (!url.startsWith('http://db/')) return real(input, init);
        const fn = url.split('/').pop()!;
        const names = Object.keys(body);
        const rows = await q(`select * from ${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as v`, names.map((n) => (body[n] && typeof body[n] === 'object' ? JSON.stringify(body[n]) : body[n])));
        return json(fn === 'live_draft_rounds_due' ? rows.map((r: any) => ({ league_id: Number(r.league_id) })) : rows[0]?.v ?? null);
    });
});
afterEach(() => vi.unstubAllGlobals());

it('posts the start, each finished round once, and the end, without pinging anyone', async () => {
    await setUp();
    const [a, b] = [await who(teams[0]), await who(teams[1])];
    expect(await minute()).toEqual([`The live draft is starting! Make your picks in the [draft room](<https://site/beta/#/league/${league.id}/draft>). After each round, everyone's picks will show up here.`]);
    await pick(1);
    expect(await minute()).toEqual([]);
    await pick(2);
    expect(await minute()).toEqual([`**Round 1 of 5**\n${a}: ${await name(1)}\n${b}: ${await name(2)}`]);
    expect(posts[0]).toMatchObject({ path: '/channels/77/messages', allowed_mentions: { parse: [] } });
    expect(await minute()).toEqual([]);
    // Two quick rounds share a post. In a snake, whoever went last goes first.
    for (const g of [3, 4, 5, 6]) await pick(g);
    expect(await minute()).toEqual([`**Round 2 of 5**\n${b}: ${await name(3)}\n${a}: ${await name(4)}\n\n**Round 3 of 5**\n${a}: ${await name(5)}\n${b}: ${await name(6)}`]);
    for (const g of [7, 8, 9, 10]) await pick(g);
    const [end] = await minute();
    expect(end).toMatch(/^\*\*Round 4 of 5\*\*[^]*\*\*Round 5 of 5\*\*[^]*\n\nThe draft is done! See all the teams in the \[draft room\]/);
    expect(await minute()).toEqual([]);
});

it('stays quiet when the host didn’t ask, without a channel, in a slow draft, and when the bot is off', async () => {
    await setUp({ post_picks: false });
    expect(await minute()).toEqual([]);
    await settings({ post_picks: true });
    await q('update league_discord set channel_id = null where league_id = $1', [league.id]);
    expect(await due()).toEqual([]);
    await q(`update league_discord set channel_id = '77' where league_id = $1`, [league.id]);
    await q('update discord_settings set test_on = false');
    expect(await due()).toEqual([]);
    await q('update discord_settings set test_on = true');
    expect(await due()).toEqual([league.id]);
    await q('update live_drafts set slow = true where league_id = $1', [league.id]);
    expect(await due()).toEqual([]);
});

it('turned on or off during the draft: only the latest round, and the host’s choice is in League History', async () => {
    await setUp({ post_picks: false });
    for (const g of [1, 2, 3, 4, 5]) await pick(g);
    for (let i = 0; i < 4; i++) await minute();
    await expect(call(teams[1].player, 'update_league_settings', league.id, '{"post_picks": true}')).rejects.toThrow(/Only the league host/);
    await settings({ post_picks: true });
    const [now, ...more] = await minute();
    expect(more).toEqual([]);
    expect(now).toMatch(/^\*\*Round 2 of 5\*\*/);
    expect(now).not.toMatch(/starting|Round 1/);
    await settings({ post_picks: false });
    await pick(6);
    expect(await minute()).toEqual([]);
    const changes = (await q("select changes from league_transactions where league_id = $1 and kind = 'rules' order by id", [league.id])).flatMap((r: any) => r.changes);
    expect(changes).toMatchObject([{ what: 'post_picks', to: true }, { what: 'post_picks', to: false }]);
});

it('posts a round again when the host takes back one of its picks', async () => {
    await setUp();
    for (const g of [1, 2, 3, 4]) await pick(g);
    await minute();
    // Inside a round nobody has heard about: nothing to correct.
    await pick(5);
    await call(host, 'live_draft_undo', league.id, 5);
    expect(await minute()).toEqual([]);
    await call(host, 'live_draft_undo', league.id, 4);
    expect(await minute()).toEqual([]);
    await pick(9);
    const [again, ...more] = await minute();
    expect(more).toEqual([]);
    expect(again).toMatch(/^\*\*Round 2 of 5 \(changed\)\*\*/);
    expect(again).toContain(await name(9));
    expect(again).not.toContain('Round 1');
    expect(await minute()).toEqual([]);
});

it('tries again when Discord is down, never holds up the draft, and forgets a deleted channel', async () => {
    await setUp();
    await minute();
    await pick(1);
    await pick(2);
    refuse = [500, {}];
    expect(await minute()).toEqual([]);
    await pick(3);
    refuse = null;
    await minute();
    const later = [...posts.map((p) => p.content), ...(await minute())];
    expect(later).toHaveLength(1);
    expect(later[0]).toMatch(/^\*\*Round 1 of 5\*\*/);
    await pick(4);
    refuse = [404, { code: 10003 }];
    await minute();
    expect(await t.value('select channel_id from league_discord where league_id = $1', [league.id])).toBeNull();
    expect(await due()).toEqual([]);
});

it('Discord is down when the draft starts: nothing is lost, and nothing overtakes it', async () => {
    await setUp();
    refuse = [500, {}];
    for (const g of [1, 2, 3, 4]) {
        await minute();
        await pick(g);
    }
    for (let i = 0; i < 3; i++) await minute();
    refuse = null;
    const later = [...(await minute()), ...(await minute())];
    expect(later).toHaveLength(1);
    expect(later[0]).toMatch(/^\*\*Round 1 of 5\*\*[^]*\*\*Round 2 of 5\*\*/);
    // While one post is on its way, the next has to wait.
    for (const g of [5, 6]) await pick(g);
    await q('select live_draft_rounds_claim($1)', [league.id]);
    for (const g of [7, 8]) await pick(g);
    expect(await due()).toEqual([]);
});

it('when only some of the messages arrive, the rest comes a minute later', async () => {
    await setUp({ roster_size: 20 });
    await q("update gymnasts set last_name = rpad(last_name, 70, 'x') where id <= 40");
    await minute();
    for (let g = 1; g <= 40; g++) await pick(g);
    refuse = [500, {}];
    accept = 1;
    const first = await minute();
    expect(first).toHaveLength(1);
    refuse = null;
    const all = [...first, ...(await minute()), ...(await minute())].join('\n');
    expect([...all.matchAll(/Round (\d+) of 20/g)].map((m) => Number(m[1]))).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(all.match(/The draft is done!/g)).toHaveLength(1);
});

it('a pick that is being made goes first', async () => {
    await setUp();
    const { host: at, port, user, database } = t.db;
    const other = new pg.Client({ host: at, port, user, database });
    await other.connect();
    await other.query('begin');
    await other.query('select 1 from live_drafts where league_id = $1 for update', [league.id]);
    expect(await t.value('select live_draft_rounds_claim($1)', [league.id])).toBeNull();
    await other.query('rollback');
    await other.end();
    expect(await t.value('select live_draft_rounds_claim($1)', [league.id])).toMatchObject({ started: true });
});

it('a canceled draft starts over', async () => {
    await setUp();
    await pick(1);
    await pick(2);
    await minute();
    await call(host, 'live_draft_pause', league.id, true, 2, 0).catch(() => {});
    await q('update live_drafts set paused_ms = 1000 where league_id = $1', [league.id]);
    await call(host, 'live_draft_cancel', league.id, 2);
    expect(await minute()).toEqual([]);
    await call(host, 'live_draft_start', league.id);
    expect((await minute())[0]).toMatch(/^The live draft is starting!/);
});

const T = (theme: string | null, n = 'Theme') => (theme ? { t: theme, n } : {});

it('says what everyone spun, and when nobody was left who fit', async () => {
    const two = T('only:3,7', 'Transfers');
    await setUp({ themes_own: true, round_themes: JSON.stringify([two, two, two, two, two]) });
    const go = async (team: any, g: number) => {
        const { n } = await draft();
        if (n < 8) await call(team.player, 'live_draft_spin_theme', league.id, n);
        await call(team.player, 'live_draft_pick', league.id, n, g);
    };
    await go(teams[0], 3);
    await go(teams[1], 7);
    await go(teams[1], 1);
    await go(teams[0], 2);
    const [text] = await minute();
    expect(text).toContain(`${await who(teams[0])}: ${await name(3)}, spun Transfers\n`);
    expect(text).toContain(`${await who(teams[1])}: ${await name(1)}, spun Transfers but none were left\n`);
    for (const [team, g] of [[0, 4], [1, 5], [1, 6], [0, 8], [0, 9], [1, 10]]) await go(teams[team], g);
    expect((await minute())[0]).toContain(`${await who(teams[0])}: ${await name(9)}, had Transfers left`);
});

it('a theme for the whole round is in its title, with who spun it', async () => {
    const five = ['class:SR', 'class:JR', 'class:SO', 'freshmen', 'transfers'].map((x) => T(x === 'transfers' ? null : x, x));
    await setUp({ themes_spun: true, draft_order: 'rotating', round_themes: JSON.stringify(five) });
    await call(host, 'live_draft_spin_theme', league.id, 0);
    for (const team of teams) {
        const { n } = await draft();
        const g = await t.value('select min(id) from gymnasts where active and id not in (select gymnast_id from roster_gymnasts where league_id = $1) and id = any(coalesce(round_open($1, $2, 1), array[id]))', [league.id, team.id]);
        await call(team.player, 'live_draft_pick', league.id, n, Number(g));
    }
    const theme = ((await t.value('select round_slot($1, 1)', [league.id])) as any).n ?? 'Anyone';
    expect((await minute())[0]).toContain(`**Round 1 of 5: ${theme}, spun by ${await who(teams[0])}**\n`);
});

it('on a school wheel, says the school that was spun', async () => {
    await setUp({ draft_wheel: 'school' });
    for (let n = 0; n < 2; n++) {
        await call(teams[n].player, 'live_draft_spin', league.id, n);
        const g = await t.value('select min(g.id) from gymnasts g join live_draft_spins s on s.ncaa_team_id = g.ncaa_team_id and s.league_id = $1 and s.n = $2 where g.active and g.id not in (select gymnast_id from roster_gymnasts where league_id = $1)', [league.id, n]);
        await call(teams[n].player, 'live_draft_pick', league.id, n, Number(g));
    }
    const school = await t.value('select s.short_name from live_draft_spins x join ncaa_teams s on s.id = x.ncaa_team_id where x.league_id = $1 and x.n = 0', [league.id]);
    const [text] = await minute();
    expect(text).toMatch(new RegExp(`${await who(teams[0])}: [^(]+, spun ${school}\n`));
});

it('only the bot can read or mark the posts', async () => {
    await setUp();
    for (const sql of ['select live_draft_rounds_due()', `select live_draft_rounds_claim(${league.id})`, `select live_draft_rounds_said(${league.id}, 0)`, `select live_draft_rounds_not_said(${league.id}, '{}')`, 'select told_at from live_drafts'])
        for (const person of [host, teams[1].player, null]) await expect(t.as(person, sql)).rejects.toThrow(/permission denied/);
});

it('an alias never comes with a school, and long rounds are split at the line', () => {
    const p = { by: 'beam_queen', gymnast: 'Pikachu', school: null, site: false, wheel: null, spun: null, theme: null, last_theme: false, fits: true };
    const state = (picks: object[], more: object = {}) => ({ channel_id: '1', test: false, total: 20, teams: 2, n: 6, started: false, done: false, rounds: [{ round: 3, changed: false, theme: null, spun: false, picks }], ...more }) as RoundsState;
    expect(roundMessages(state([p, { ...p, gymnast: '@every\none', site: true }]), 'x')[0].content).toBe('**Round 3 of 20**\nbeam\\_queen: Pikachu\nbeam\\_queen: \\@every one, autopick');
    const long = roundMessages(state(Array.from({ length: 50 }, () => ({ ...p, gymnast: 'G'.repeat(80), school: 'S'.repeat(60) })), { done: true }), 'https://site/');
    expect(long.length).toBeGreaterThan(2);
    for (const m of long) expect(m.content.length).toBeLessThanOrEqual(2000);
    expect(long.flatMap((m) => m.content.split('\n')).filter((l) => l.startsWith('beam'))).toHaveLength(50);
});

it('can be undone', async () => {
    const fs = await import('node:fs');
    const sql = (f: string) => fs.readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), 'utf8');
    await q(sql('20270512_draft_round_posts_UNDO.sql'));
    expect(await t.value("select count(*)::int from information_schema.columns where column_name in ('post_picks', 'told_at')")).toBe(0);
    await q(sql('20270512_draft_round_posts.sql'));
    await q(sql('20270512_draft_round_posts_schedule.sql'));
    expect(await t.value("select count(*)::int from cron.job where jobname = 'gymcord-draft-rounds'")).toBe(1);
});
