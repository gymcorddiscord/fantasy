import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person, league: any, a: any, b: any;

const call = async (who: Person | null, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const pick = (who: Person, n: number, g: number) => call(who, 'live_draft_pick', league.id, n, g);
const draft = async () => (await t.db.query('select * from live_drafts where league_id = $1', [league.id])).rows[0];
const saved = async () => (await t.db.query('select round_themes, themes_spun from leagues where id = $1', [league.id])).rows[0];
const settings = (patch: object) => call(host, 'update_league_settings', league.id, JSON.stringify(patch));
/** Every gymnast on a team with her round. */
const rounds = async (team: any) => Object.fromEntries((await t.db.query('select gymnast_id, round from roster_gymnasts where league_member_id = $1 order by round', [team.id])).rows.map((r: any) => [r.gymnast_id, r.round]));
async function timeOut() {
    await call(host, 'live_draft_sync', league.id);
    await t.setNow(new Date(Date.parse((await draft()).auto_at) + 11_000).toISOString());
    await t.value('select process_live_drafts()');
}

// In the made-up pool, gymnast n is a freshman, sophomore, junior or senior when n % 4 is 0, 1, 2 or 3, and at school 1 + (n - 1) % 10.
const T = (theme: string | null, name = 'Theme', wheel?: string) => ({ ...(theme ? { t: theme, n: name } : {}), ...(wheel ? { w: wheel } : {}) });
const FIVE = [T('class:SR', 'Seniors'), T('class:JR', 'Juniors'), T(null), T('school:Amberly', 'Amberly'), T('freshmen', 'Freshmen')];

async function setUp(extra: any = {}, start = true) {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
    league = await addLeague(t.db, host, { draft_style: 'live', draft_order: 'snake', roster_size: 5, up_count: 2, count_score: 1, trade_mode: 'waiver', ...extra, round_themes: extra.round_themes === null ? null : JSON.stringify(extra.round_themes ?? FIVE) });
    a = league.host;
    b = await addTeam(t.db, league, await addPlayer(t.db, 'Bo'));
    if (start) await call(host, 'live_draft_start', league.id);
}
/** Both teams draft all five rounds of FIVE: a gets 3, 6, 5, 1, 8 and b gets 7, 2, 9, 11, 4. */
async function drafted(extra: object = {}) {
    await setUp({ format: 'duel', ...extra });
    for (const [n, g] of [3, 7, 2, 6, 5, 9, 11, 1, 8, 4].entries()) await pick([0, 3, 4, 7, 8].includes(n) ? host : b.player, n, g);
    await t.setNow('2027-01-26T17:00:00Z');
}

describe('setting it up', () => {
    beforeEach(() => setUp({}, false));

    it('a new wheel limits the draft pool to Division I, unless that leaves a round with nobody', async () => {
        const wheel = async (w: string | null) => (await call(host, 'wheel_settings', league.id, w), t.value('select pool_limit from leagues where id = $1', [league.id]));
        await t.db.query("update ncaa_teams set division = 'Div III' where short_name = 'Amberly'");
        expect(await wheel('school')).toBeNull();
        await wheel(null);
        await t.db.query("update ncaa_teams set division = 'Div I' where short_name = 'Amberly'");
        expect(await wheel('school')).toBe('division:I');
    });

    it('refuses what the site doesn’t know, both kinds of themes at once, and leagues that draft elsewhere', async () => {
        const bad = (themes: unknown) => settings({ round_themes: themes });
        await expect(bad([T('class:XX')])).rejects.toThrow('Round 1: pick a theme from the list');
        await expect(bad([T(null), { t: 'class:SR' }])).rejects.toThrow('Round 2: pick a theme from the list');
        await expect(bad([T('one_per_school')])).rejects.toThrow('Round 1: pick a theme from the list');
        await expect(bad([T('class:SR', 'x'.repeat(41))])).rejects.toThrow('Round 1');
        await expect(bad([T('class:SR', 'Seniors', 'coin')])).rejects.toThrow('Round 1');
        await expect(bad([T(null)])).rejects.toThrow('Pick a theme for at least one round');
        for (const x of ['themes', {}, [], ['a']]) await expect(bad(x)).rejects.toThrow('Pick a theme for each round');
        await expect(settings({ every_team: ['transfers'] })).rejects.toThrow();
        await expect(settings({ pool_limit: 'school:Birchwood+school:Cedarville' })).rejects.toThrow('Nobody in the draft pool fits round 4 (Amberly)');
        await expect(addLeague(t.db, host, { draft_style: 'previously_drafted', round_themes: JSON.stringify(FIVE) })).rejects.toThrow('draft on the site');
        await expect(addLeague(t.db, host, { draft_style: 'autodraft', round_themes: JSON.stringify(FIVE), themes_spun: true })).rejects.toThrow('live or slow draft');
        expect((await saved()).round_themes).toEqual(FIVE);
    });

    it('keeps only what it needs, and has a row for every round', async () => {
        await settings({ round_themes: [{ ...T('class:SR', ' Seniors '), extra: 1 }] });
        expect((await saved()).round_themes).toEqual([T('class:SR', 'Seniors'), {}, {}, {}, {}]);
        await settings({ round_themes: FIVE });
        await settings({ roster_size: 7 });
        expect((await saved()).round_themes).toEqual([...FIVE, {}, {}]);
        await settings({ roster_size: 5 });
        expect((await saved()).round_themes).toEqual(FIVE);
        await settings({ round_themes: null });
        expect(await saved()).toEqual({ round_themes: null, themes_spun: false });
    });

    it('can’t change once the draft has started, and only the host can change it', async () => {
        await expect(call(b.player, 'update_league_settings', league.id, JSON.stringify({ round_themes: null }))).rejects.toThrow('Only the league host');
        await call(host, 'live_draft_start', league.id);
        await expect(settings({ round_themes: [...FIVE].reverse() })).rejects.toThrow('already started');
        await expect(settings({ themes_spun: true })).rejects.toThrow('already started');
        await t.as(host, 'update leagues set round_themes = null where id = $1', [league.id]).catch(() => null);
        expect((await saved()).round_themes).toEqual(FIVE);
        await settings({ name: 'Another name' });
    });
});

describe('a draft with themes in order', () => {
    it('only takes gymnasts who fit the round, for both teams, through the snake', async () => {
        await setUp();
        await expect(pick(host, 0, 1)).rejects.toThrow('Ada Archer doesn\'t fit this round\'s theme: Seniors');
        await pick(host, 0, 3);
        await expect(pick(b.player, 1, 2)).rejects.toThrow('Seniors');
        await pick(b.player, 1, 7);
        await expect(pick(b.player, 2, 11)).rejects.toThrow('Juniors');
        await pick(b.player, 2, 2);
        await pick(host, 3, 6);
        await pick(host, 4, 5); // anyone
        await pick(b.player, 5, 9);
        await pick(b.player, 6, 11);
        await pick(host, 7, 1);
        expect(await rounds(a)).toEqual({ 3: 1, 6: 2, 5: 3, 1: 4 });
        expect(await rounds(b)).toEqual({ 7: 1, 2: 2, 9: 3, 11: 4 });
    });

    it('undo goes back to the round before', async () => {
        await setUp();
        await pick(host, 0, 3);
        await pick(b.player, 1, 7);
        await call(host, 'live_draft_undo', league.id, 2);
        await call(host, 'live_draft_pause', league.id, false);
        await expect(pick(b.player, 1, 2)).rejects.toThrow('Seniors');
        await pick(b.player, 1, 11);
        expect(await rounds(b)).toEqual({ 11: 1 });
    });

    it('takes the best one on the list who fits when time runs out, or else the best who does', async () => {
        await setUp();
        await call(host, 'save_draft_list', a.id, [1, 2, 15, 3]);
        await timeOut();
        await timeOut();
        expect(await roster(t.db, a)).toEqual([15]);
        expect(await roster(t.db, b)).toEqual([3]);
    });

    it('lets a team pick anyone once nobody who fits is left, not counting anyone who’s out for the season', async () => {
        await setUp({ round_themes: [T('only:3,7,11', 'My list'), T(null), T(null), T(null), T(null)] });
        await t.db.query(`update gymnasts set injury_status = 'long_term' where id = 11`);
        try {
            await expect(pick(host, 0, 1)).rejects.toThrow('My list');
            await pick(host, 0, 11); // she fits, so you can still choose her
            await call(host, 'live_draft_undo', league.id, 1);
            await call(host, 'live_draft_pause', league.id, false);
            await pick(host, 0, 3);
            await expect(pick(b.player, 1, 1)).rejects.toThrow('My list');
            await pick(b.player, 1, 7);
            await call(host, 'live_draft_undo', league.id, 2);
            await t.db.query(`update gymnasts set injury_status = 'long_term' where id = 7`);
            await call(host, 'live_draft_pause', league.id, false);
            await pick(b.player, 1, 1);
            expect(await rounds(b)).toEqual({ 1: 1 });
        } finally {
            await t.db.query(`update gymnasts set injury_status = 'healthy' where id in (7, 11)`);
        }
    });

    it('follows one gymnast per school too', async () => {
        await setUp({ pool_limit: 'one_per_school', round_themes: [T('school:Amberly', 'Amberly'), T('school:Amberly+school:Birchwood', 'Two schools'), T('school:Amberly', 'Amberly'), T(null), T(null)] });
        await pick(host, 0, 1);
        await pick(b.player, 1, 11);
        await expect(pick(b.player, 2, 21)).rejects.toThrow();
        await pick(b.player, 2, 2);
        await pick(host, 3, 12);
        await pick(host, 4, 3); // nobody from Amberly is left for this team, so anyone
    });

    it('an injured round is anyone who was injured when the draft started or since', async () => {
        await setUp({ round_themes: [T('injured', 'Injured now'), T('injured+class:SO', 'Injured sophomores'), T(null), T(null), T(null)] }, false).catch(() => null);
        await t.db.query(`update gymnasts set injury_status = 'short_term' where id in (1, 2, 4)`);
        await setUp({ round_themes: [T('injured', 'Injured now'), T('injured+class:SO', 'Injured sophomores'), T(null), T(null), T(null)] });
        await t.setNow('2026-12-28T17:00:20Z');
        await t.db.query(`update gymnasts set injury_status = 'healthy' where id = 1`);
        await t.db.query(`update gymnasts set injury_status = 'short_term' where id = 5`);
        try {
            await expect(pick(host, 0, 3)).rejects.toThrow('Injured now');
            await pick(host, 0, 1);
            await pick(b.player, 1, 2);
            await expect(pick(b.player, 2, 4)).rejects.toThrow('Injured sophomores');
            await pick(b.player, 2, 5);
        } finally {
            await t.db.query(`update gymnasts set injury_status = 'healthy' where id in (1, 2, 4, 5)`);
        }
    });

    it('a watcher sees the names, and nobody outside can read who fits', async () => {
        await setUp();
        const mine = await call(b.player, 'round_themes_league', league.id);
        expect(Object.keys(mine.fits).sort()).toEqual(['class:JR', 'class:SR', 'freshmen', 'school:Amberly']);
        expect(mine.fits['class:SR'].slice(0, 3)).toEqual([3, 7, 11]);
        expect(mine).toMatchObject({ order: [], rounds: {} });
        await expect(call(null, 'round_themes_league', league.id)).rejects.toThrow(/permission denied/);
        for (const f of ['live_draft_draw_theme($1)', 'round_slot($1, 1)', 'theme_fits($1, \'class:SR\')', 'round_open($1, 1, 1)'])
            await expect(t.as(host, `select ${f}`, [league.id])).rejects.toThrow(/permission denied/);
        await expect(t.as(host, 'select theme_plan($1, array[1]::bigint[], array[]::bigint[])', [a.id])).rejects.toThrow(/permission denied/);
        await expect(t.as(host, 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id, round) values ($1, $2, 1, 3)', [league.id, a.id])).rejects.toThrow(/permission denied/);
    });
});

describe('a wheel for the theme', () => {
    const spinTheme = (who: Person, n: number) => call(who, 'live_draft_spin_theme', league.id, n);
    beforeEach(() => setUp({ themes_spun: true }));

    it('always uses the rotating order, so everyone gets to spin', async () => {
        const order = () => t.value('select draft_order from leagues where id = $1', [league.id]);
        expect(await order()).toBe('rotating'); // the league was made with a snake
        expect((await draft()).turn_order).toBe('rotating');
        await setUp({ themes_spun: false }, false);
        expect(await order()).toBe('snake');
        await call(host, 'live_draft_settings', league.id, null, 'fixed');
        expect(await order()).toBe('fixed');
        await settings({ themes_spun: true });
        expect(await order()).toBe('rotating');
        await call(host, 'live_draft_settings', league.id, null, 'snake');
        expect(await order()).toBe('rotating');
        await settings({ round_themes: null });
        await call(host, 'live_draft_settings', league.id, null, 'snake');
        expect(await order()).toBe('snake');
    });

    it('is spun once a round by whoever is first in it, and uses each theme once', async () => {
        await expect(pick(host, 0, 3)).rejects.toThrow('Spin for this round\'s theme first');
        await expect(spinTheme(b.player, 0)).rejects.toThrow('It\'s not your turn yet');
        const before = +(await draft()).turn_ends_at;
        const view = await spinTheme(host, 0);
        expect(view.theme_order).toHaveLength(1);
        expect(view.theme_ago).toBeLessThan(3000);
        expect(+(await draft()).turn_ends_at - before).toBe(7000);
        const taps = await t.together(Array.from({ length: 5 }, () => ({ who: host, sql: 'select live_draft_spin_theme($1, 0) v', params: [league.id] })));
        for (const x of taps) expect(x.status === 'fulfilled' && x.value.rows[0].v.theme_order).toEqual(view.theme_order);
        expect(+(await draft()).turn_ends_at - before).toBe(7000);
        for (let n = 0; n < 10; n++) {
            const who = [0, 3, 4, 7, 8].includes(n) ? host : b.player;
            const { theme_order } = await spinTheme(who, n);
            expect(theme_order).toHaveLength(Math.floor(n / 2) + 1);
            const theme = FIVE[theme_order.at(-1)] as any;
            const g = Number(await t.value(`select min(id) from gymnasts where id not in (select gymnast_id from roster_gymnasts where league_id = $1) and ($2::text is null or id in (select id from pool_gymnasts($2)))`, [league.id, theme.t ?? null]));
            await pick(who, n, g);
        }
        const d = await draft();
        expect(d.phase).toBe('done');
        expect([...d.theme_order].sort()).toEqual([0, 1, 2, 3, 4]);
    });

    it('stays after an undo, and is new after the draft is canceled', async () => {
        const [first] = (await spinTheme(host, 0)).theme_order;
        const theme = FIVE[first] as any;
        await pick(host, 0, Number(await t.value('select min(id) from gymnasts where $1::text is null or id in (select id from pool_gymnasts($1))', [theme.t ?? null])));
        await call(host, 'live_draft_undo', league.id, 1);
        await call(host, 'live_draft_pause', league.id, false);
        expect((await spinTheme(host, 0)).theme_order).toEqual([first]);
        await call(host, 'live_draft_pause', league.id, true);
        await call(host, 'live_draft_cancel', league.id, 0);
        await call(host, 'live_draft_start', league.id);
        expect((await call(host, 'live_draft_sync', league.id)).theme_order).toEqual([]);
    });

    it('spins by itself when time runs out', async () => {
        await timeOut();
        const { theme_order } = await draft();
        expect(theme_order).toHaveLength(1);
        const theme = FIVE[theme_order[0]] as any;
        const [g] = await roster(t.db, a);
        expect(await t.value('select $1::text is null or $2 in (select id from pool_gymnasts($1))', [theme.t ?? null, g])).toBe(true);
        expect(await rounds(a)).toEqual({ [g]: 1 });
    });
});

describe('with a wheel for schools or gymnasts', () => {
    const spin = (who: Person, n: number) => call(who, 'live_draft_spin', league.id, n);

    it('goes by the round: a school, a gymnast, or the same as the rest of the draft', async () => {
        await setUp({ draft_wheel: 'school', round_themes: [T('conference:Conference 1', 'Conference 1', 'school'), T('class:JR', 'Juniors', 'gymnast'), T('class:SR', 'Seniors'), T(null, '', 'school'), T(null)] });
        const schools = (await t.db.query(`select id from ncaa_teams where conference = 'Conference 1' order by short_name`)).rows.map((r: any) => Number(r.id));
        const v = await spin(host, 0);
        expect(v).toMatchObject({ wheel: 'school' });
        expect([...v.spin.options].sort((x: number, y: number) => x - y)).toEqual([...schools].sort((x: any, y: any) => x - y));
        await pick(host, 0, v.spin.school);
        await pick(b.player, 1, (await spin(b.player, 1)).spin.school + 20);
        await expect(pick(b.player, 2, 2)).rejects.toThrow('The wheel picks');
        const w = await spin(b.player, 2);
        expect(w.spin.choices).toBe(75 - (await t.db.query(`select 1 from roster_gymnasts r join gymnasts g on g.id = r.gymnast_id where r.league_id = $1 and r.gymnast_id <> $2 and g.class_year = 'JR'`, [league.id, w.spin.gymnast])).rowCount!);
        await expect(call(host, 'live_draft_undo', league.id, 3)).rejects.toThrow('The wheel picked');
        const z = await spin(host, 3);
        expect(z).toMatchObject({ n: 4, wheel: 'school' });
        for (const g of [w.spin.gymnast, z.spin.gymnast]) expect(await t.value('select class_year from gymnasts where id = $1', [g])).toBe('JR');
        const { school } = (await spin(host, 4)).spin;
        const from = async (senior: boolean) => t.value(`select min(id) from gymnasts g where ncaa_team_id = $1 and (class_year = 'SR') = $2 and active and not exists (select 1 from roster_gymnasts where league_id = $3 and gymnast_id = g.id)`, [school, senior, league.id]);
        await expect(pick(host, 4, Number(await from(false)))).rejects.toThrow('Seniors');
        await pick(host, 4, Number(await from(true)));
        // Not a gymnast wheel, so the pick can be taken back.
        await call(host, 'live_draft_undo', league.id, 5);
        expect((await draft()).n).toBe(4);
    });

    it('the league host can spin for someone who\'s away', async () => {
        await setUp({ themes_spun: true });
        await call(host, 'live_draft_spin_theme', league.id, 0);
        await pick(host, 0, Number(await t.value(`select min(id) from gymnasts g where active and ($1::text is null or id in (select id from pool_gymnasts($1)))`, [FIVE[(await draft()).theme_order[0]].t ?? null])));
        await timeOut();
        const { n } = await draft();
        expect(n).toBe(2);
        expect((await call(host, 'live_draft_spin_theme', league.id, 2)).theme_order).toHaveLength(2);
    });

    it('the theme comes first when both are spun, and the site does both when time runs out', async () => {
        await setUp({ draft_wheel: 'school', themes_spun: true, round_themes: FIVE.map((x) => ({ ...x, w: 'school' })) });
        await expect(spin(host, 0)).rejects.toThrow('Spin for this round\'s theme first');
        await timeOut();
        const d = await draft();
        const theme = FIVE[d.theme_order[0]] as any;
        const [g] = await roster(t.db, a);
        expect(await t.value('select $1::text is null or $2 in (select id from pool_gymnasts($1))', [theme.t ?? null, g])).toBe(true);
        expect(Number(await t.value('select ncaa_team_id from live_draft_spins where league_id = $1 and n = 0', [league.id]))).toBe(1 + ((g - 1) % 10));
        expect((await spin(b.player, 1)).theme_order).toHaveLength(1);
    });

    it('is ready for the bot', async () => {
        await setUp({ slow_draft: true, themes_spun: true }, false);
        await t.db.query(`insert into league_discord (league_id, channel_id, test) values ($1, '1', true) on conflict (league_id) do update set channel_id = '1'`, [league.id]);
        await t.db.query('update discord_settings set live_on = true, test_on = true');
        await call(host, 'live_draft_start', league.id);
        const m = await t.value(`select slow_draft_next_message($1)`, [league.id]) as any;
        expect(m).toMatchObject({ theme: null, spin_theme: true });
        await call(host, 'live_draft_spin_theme', league.id, 0);
        expect(await t.value('select round_slot($1, 1)', [league.id])).toBeTruthy();
    });

    const news = () => t.value(`select slow_draft_next_message($1)`, [league.id]) as Promise<any>;
    const forBot = async (settings: object) => {
        await setUp({ slow_draft: true, ...settings }, false);
        await t.db.query(`insert into league_discord (league_id, channel_id, test) values ($1, '1', true) on conflict (league_id) do update set channel_id = '1'`, [league.id]);
        await t.db.query('update discord_settings set live_on = true, test_on = true');
        await call(host, 'live_draft_start', league.id);
    };
    const go = async () => {
        const d = await draft();
        const fits = await t.value(`select min(g.id) from gymnasts g where g.active and g.id = any(coalesce(round_open($1, live_draft_team(d, d.n), round_now($1)), array(select id from gymnasts))) and g.id not in (select gymnast_id from roster_gymnasts where league_id = $1)`.replace('from gymnasts g where', 'from gymnasts g, live_drafts d where d.league_id = $1 and'), [league.id]);
        await pick(host, d.n, Number(fits));
    };

    it('tells the bot a spun theme once, with the first pick of the round', async () => {
        await forBot({ themes_spun: true });
        expect(await news()).toMatchObject({ theme: null, picks: [] });
        await call(host, 'live_draft_spin_theme', league.id, 0);
        await go();
        const name = (await t.value('select round_slot($1, 1)', [league.id]) as any).n ?? 'Anyone';
        expect(await news()).toMatchObject({ theme: null, picks: [{ spun_theme: { round: 1, name } }] });
        // Bo has two turns in a row, and spins for the second round. It's one message.
        await go();
        expect(await news()).toBeNull();
        await call(b.player, 'live_draft_spin_theme', league.id, 2);
        await go();
        expect(await news()).toMatchObject({ theme: null, picks: [{ spun_theme: null }, { by: { name: expect.stringMatching(/^Bo/) }, spun_theme: { round: 2 } }] });
        await t.db.query(`update live_drafts set turn_ends_at = now() + interval '1 minute' where league_id = $1`, [league.id]);
        expect(await news()).toMatchObject({ kind: 'reminder', theme: null, picks: [] });
    });

    it('still tells the bot a spun theme when the host takes a pick back first', async () => {
        await forBot({ themes_spun: true });
        await news();
        await call(host, 'live_draft_spin_theme', league.id, 0);
        await go();
        await go();
        await call(host, 'live_draft_undo', league.id, 2);
        await call(host, 'live_draft_pause', league.id, false);
        const name = (await t.value('select round_slot($1, 1)', [league.id]) as any).n ?? null;
        expect(await news()).toMatchObject({ undone: true, n: 1, theme: name, picks: [] });
        await go();
        await call(host, 'live_draft_undo', league.id, 2);
        await call(host, 'live_draft_pause', league.id, false);
        expect(await news()).toMatchObject({ undone: true, n: 1, theme: null });
    });

    it('tells the bot a theme the host set once, with the first turn of the round', async () => {
        await forBot({});
        expect(await news()).toMatchObject({ theme: FIVE[0].n, n: 0 });
        await go();
        expect(await news()).toMatchObject({ theme: null, n: 1 });
        await go();
        await go();
        expect(await news()).toMatchObject({ theme: FIVE[1].n, n: 3, picks: [{ spun_theme: null }, { spun_theme: null }] });
        await t.db.query(`update live_drafts set turn_ends_at = now() + interval '1 minute' where league_id = $1`, [league.id]);
        expect(await news()).toMatchObject({ kind: 'reminder', theme: null });
        for (let i = 0; i < 4; i++) await go();
        expect(await news()).toMatchObject({ theme: FIVE[3].n, n: 7 });
    });
});

describe('an autodraft', () => {
    it('fills every round with its theme, from the lists first', async () => {
        await setUp({ draft_style: 'autodraft', autodraft_start_at: '2026-12-29T17:00:00Z' }, false);
        await call(host, 'save_draft_list', a.id, [1, 2, 299, 300]);
        await t.value('select run_autodraft_internal($1)', [league.id]);
        expect(await rounds(a)).toEqual({ 299: 1, 6: 2, 1: 3, 21: 4, 300: 5 });
        expect(await rounds(b)).toEqual({ 3: 1, 2: 2, 4: 3, 11: 4, 8: 5 });
    });
});

describe('after the draft', () => {
    const claim = (team: any, add: number, drop: number | null) => t.as(team.player, 'insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank) values ($1, $2, $3, $4, 1)', [league.id, team.id, add, drop]);
    const run = () => t.as(host, 'select process_waivers_now($1, $2)', [league.id, randomUUID()]);
    const move = (moves: object[]) => call(host, 'commissioner_roster_move', league.id, JSON.stringify(moves), 'a fix');

    it('waivers: she has to fit the round of whoever she replaces, and takes over that round', async () => {
        await drafted();
        await expect(claim(a, 20, 3)).rejects.toThrow('Uma Archer doesn\'t fit the theme of that spot: Seniors');
        await claim(a, 15, 3);
        await claim(b, 20, 9); // anyone
        await run();
        expect(await rounds(a)).toEqual({ 15: 1, 6: 2, 5: 3, 1: 4, 8: 5 });
        expect(await rounds(b)).toEqual({ 7: 1, 2: 2, 20: 3, 11: 4, 4: 5 });
        await expect(claim(b, 12, 7)).rejects.toThrow('Seniors');
        // And again: the spot is still for seniors after a trade.
        await expect(claim(a, 12, 15)).rejects.toThrow('Seniors');
    });

    it('anyone can replace her when nobody else who fits is left', async () => {
        await drafted({ round_themes: [T('only:3,7,11', 'My list'), T('class:JR', 'Juniors'), T(null), T('school:Amberly', 'Amberly'), T('freshmen', 'Freshmen')] });
        await claim(a, 20, 3);
        await run();
        expect((await rounds(a))[20]).toBe(1);
        // Now 3 is free, so she's the only one b can have there.
        await expect(claim(b, 24, 7)).rejects.toThrow('My list');
        await claim(b, 3, 7);
    });

    it('host moves: not without a fit, and an open spot keeps its theme', async () => {
        await drafted();
        await expect(move([{ gymnast_id: 3, from_member_id: a.id }, { gymnast_id: 20, to_member_id: a.id }])).rejects.toThrow('Seniors');
        await move([{ gymnast_id: 3, from_member_id: a.id }]);
        await expect(move([{ gymnast_id: 20, to_member_id: a.id }])).rejects.toThrow('doesn\'t fit the theme of an open spot');
        await move([{ gymnast_id: 15, to_member_id: a.id }]);
        expect((await rounds(a))[15]).toBe(1);
        await expect(move([{ gymnast_id: 19, to_member_id: a.id }])).rejects.toThrow('Roster is full');
    });

    it('several at once: finds out who goes where, whatever the order', async () => {
        await drafted();
        // 21 fits Amberly and anyone, 13 only anyone. In this order 21 has to move over.
        await move([{ gymnast_id: 5, from_member_id: a.id }, { gymnast_id: 1, from_member_id: a.id }, { gymnast_id: 21, to_member_id: a.id }, { gymnast_id: 13, to_member_id: a.id }]);
        expect(await rounds(a)).toEqual({ 3: 1, 6: 2, 13: 3, 21: 4, 8: 5 });
        await expect(move([{ gymnast_id: 3, from_member_id: a.id }, { gymnast_id: 6, from_member_id: a.id }, { gymnast_id: 15, to_member_id: a.id }, { gymnast_id: 19, to_member_id: a.id }])).rejects.toThrow('Someone in this trade');
    });

    it('injury drafts: the replacement has to fit too', async () => {
        await drafted();
        await t.db.query('update leagues set trade_mode = $2 where id = $1', [league.id, 'waiver']);
        await t.setNow('2026-12-28T17:00:00Z');
        const { rows: [{ id }] } = await t.db.query(`insert into injury_drafts (league_id, season_year, run_at, team_ids) values ($1, 2027, now() + interval '2 hours', $2) returning id`, [league.id, [a.id, b.id]]);
        await t.db.query('insert into injury_draft_gymnasts (injury_draft_id, league_id, league_member_id, gymnast_id, on_list, marked) values ($1, $2, $3, 3, true, true)', [id, league.id, a.id]);
        await expect(claim(a, 20, 3)).rejects.toThrow('Seniors');
        await claim(a, 15, 3);
        await t.db.query(`update injury_drafts set run_at = now() - interval '1 minute' where id = $1`, [id]);
        await t.value('select run_injury_draft($1)', [id]);
        expect(await rounds(a)).toEqual({ 15: 1, 6: 2, 5: 3, 1: 4, 8: 5 });
    });

    it('trade requests: the same rule, checked again when the host says yes', async () => {
        await drafted();
        expect(await t.value('select trade_request_problem($1, $2, $3, $4)', [league.id, a.id, [3], [20]])).toBe('Uma Archer doesn\'t fit the theme of that spot: Seniors');
        expect(await t.value('select trade_request_problem($1, $2, $3, $4)', [league.id, a.id, [3, 5], [20, 15]])).toBeNull();
        const id = Number(await t.value(`insert into trade_requests (league_id, league_member_id, drop_ids, add_ids, reason) values ($1, $2, $3, $4, 'hurt') returning id`, [league.id, a.id, [3, 5], [20, 15]]));
        expect(await call(host, 'review_trade_request', id, true, null)).toBe('approved');
        expect(await rounds(a)).toEqual({ 15: 1, 6: 2, 20: 3, 1: 4, 8: 5 });
    });

    it('partner swaps: each one has to fit the round she goes to', async () => {
        await drafted();
        await t.db.query(`select set_config('gymcord.groups', 'on', false)`);
        await t.db.query('update league_members set group_no = 1 where league_id = $1', [league.id]);
        await t.db.query(`select set_config('gymcord.groups', '', false)`);
        await t.db.query(`update roster_gymnasts set created_at = '2026-12-28' where league_id = $1`, [league.id]);
        expect(await t.value('select partner_swap_problem($1, $2, 3, 2)', [a.id, b.id])).toMatch(/theme of that spot/);
        // Amberly's 11 is a senior too, but 3 isn't from Amberly.
        expect(await t.value('select partner_swap_problem($1, $2, 3, 11)', [a.id, b.id])).toMatch(/Amberly/);
        expect(await t.value('select partner_swap_problem($1, $2, 3, 7)', [a.id, b.id])).toBeNull();
        await t.value('select do_partner_swap($1, $2, $3, 1, 11)', [league.id, a.id, b.id]);
        expect((await rounds(a))[11]).toBe(4);
        expect((await rounds(b))[1]).toBe(4);
    });

    it('saving a new roster order keeps the rounds, and new rounds are for anyone', async () => {
        await drafted();
        const before = await rounds(a);
        await t.as(host, 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id, sort_order) values ($1, $2, 8, 1), ($1, $2, 3, 2) on conflict (league_member_id, gymnast_id) do update set sort_order = excluded.sort_order', [league.id, a.id]);
        expect(await rounds(a)).toEqual(before);
        await settings({ roster_size: 6 });
        await move([{ gymnast_id: 20, to_member_id: a.id }]);
        expect((await rounds(a))[20]).toBe(6);
    });

    it('adding one at a time keeps the spot for anyone until last', async () => {
        await drafted();
        await move([{ gymnast_id: 5, from_member_id: a.id }, { gymnast_id: 1, from_member_id: a.id }]);
        await move([{ gymnast_id: 21, to_member_id: a.id }]); // Amberly
        await move([{ gymnast_id: 13, to_member_id: a.id }]); // anyone
        expect(await rounds(a)).toEqual({ 3: 1, 6: 2, 13: 3, 21: 4, 8: 5 });
    });

    it('a team that’s removed and comes back has everyone in the same round', async () => {
        await drafted();
        await t.db.query('update roster_gymnasts set sort_order = 10 - round where league_member_id = $1', [b.id]);
        const before = await rounds(b);
        await call(host, 'host_remove_team', b.id);
        expect(await rounds(b)).toEqual({});
        await call(host, 'restore_removed_team', Number(await t.value('select id from removed_teams where league_member_id = $1', [b.id])));
        expect(await rounds(b)).toEqual(before);
    });

    it('a league copy from before theme rounds can still be put back', async () => {
        await setUp({ round_themes: null }, false);
        await t.db.query('select league_backups.take($1)', [league.id]);
        await t.db.query(`update league_backups.copies set data = jsonb_set(jsonb_set(data, '{leagues,0}', (data #> '{leagues,0}') - 'round_themes' - 'themes_spun'), '{live_drafts}',
            (select coalesce(jsonb_agg(d - 'theme_order' - 'theme_at'), '[]') from jsonb_array_elements(data -> 'live_drafts') d))`);
        await t.db.query('delete from leagues where id = $1', [league.id]);
        await t.db.query('select league_backups.restore($1)', [league.id]);
        expect(await saved()).toEqual({ round_themes: null, themes_spun: null });
        await call(host, 'update_league_settings', league.id, JSON.stringify({ round_themes: FIVE }));
        expect((await saved()).round_themes).toHaveLength(5);
    });

    it('smaller teams after the draft keep the themes of the last rounds', async () => {
        await drafted();
        await t.db.query('alter table leagues disable trigger user');
        await t.db.query('update leagues set round_themes = round_themes || $1::jsonb where id = $2', [JSON.stringify([T('class:SR', 'Seniors')]), league.id]); // six themes, teams of five now
        await t.db.query('alter table leagues enable trigger user');
        await t.db.query('update roster_gymnasts set round = 6 where league_member_id = $1 and gymnast_id = 8', [a.id]);
        expect(await t.value('select trade_request_problem($1, $2, $3, $4)', [league.id, a.id, [8], [15]])).toBeNull();
        expect(await t.value('select trade_request_problem($1, $2, $3, $4)', [league.id, a.id, [8], [10]])).not.toBeNull();
    });

    it('someone a team replaced in the injury draft isn\'t left for it', async () => {
        await drafted({ round_themes: [T('only:3,7,11', 'My list'), T(null), T(null), T(null), T(null)] });
        const problem = (add: number, drop: number) => t.value('select theme_problem($1, array[$2]::bigint[], array[$3]::bigint[])', [a.id, add, drop]);
        await t.db.query('update roster_gymnasts set gymnast_id = 20 where league_id = $1 and gymnast_id = 3', [league.id]);
        expect(await problem(24, 20)).toContain('My list');
        const draftId = await t.value(`insert into injury_drafts (league_id, season_year, status, run_at, team_ids) values ($1, current_season(), 'done', now(), '{}') returning id`, [league.id]);
        await t.db.query('insert into injury_draft_gymnasts (injury_draft_id, league_id, league_member_id, gymnast_id, on_list, marked, swapped_at) values ($1, $2, $3, 3, true, true, now())', [draftId, league.id, a.id]);
        expect(await problem(24, 20)).toBeNull();
        const { gone } = await call(host, 'round_themes_league', league.id);
        expect(gone).toHaveLength(1);
        expect(gone[0]).toMatchObject({ ids: [3], has: expect.arrayContaining([20]) });
    });

    it('a full team hears that it\'s full, not that she doesn\'t fit', async () => {
        await drafted();
        await claim(a, 20, null);
        await run();
        expect(await t.value('select result_note from waiver_claims where league_id = $1', [league.id])).toMatch(/full/);
    });

    it('nobody can keep the site busy with long lists or a huge roster', async () => {
        await t.db.query("insert into gymnasts (first_name, last_name, ncaa_team_id, class_year, active) select 'More', n::text, 1 + n % 10, 'SR', true from generate_series(1, 1800) n");
        const ids = (await t.db.query('select id from gymnasts order by id desc')).rows.map((r: any) => r.id);
        const lists = [...Array.from({ length: 49 }, (_, i) => T('only:' + ids.slice(i, i + 200).join(','), `List ${i}`)), T(null)];
        const quick = async (what: () => Promise<unknown>, most: number) => {
            const from = Date.now();
            await what();
            expect(Date.now() - from).toBeLessThan(most);
        };
        await quick(() => expect(setUp({ roster_size: 2_000_000_000 }, false)).rejects.toThrow('5 to 50'), 2000);
        await quick(() => expect(setUp({ round_themes: Array.from({ length: 1700 }, () => T('class:SR')) }, false)).rejects.toThrow('Pick a theme for each round'), 2000);
        // About 0.1 seconds alone. Comparing every gymnast with every list took minutes.
        await quick(() => setUp({ roster_size: 50, round_themes: lists }, false), 5000);
        await t.db.query('update leagues set autodraft_completed_at = now() where id = $1', [league.id]);
        await t.db.query('insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, 5)', [league.id, a.id]);
        // About 30 milliseconds each alone. A waiver run asks it once for each trade.
        await quick(async () => {
            for (let i = 0; i < 20; i++) expect(await t.value('select theme_problem($1, array[6]::bigint[], array[]::bigint[])', [a.id])).toContain('doesn\'t fit');
        }, 6000);
        // The same in one-per-school leagues where every list starts with the team's own schools, and with a long list as the draft pool.
        for (const limit of ['one_per_school', 'only:' + [5, 6, ...ids.slice(0, 800)].join(',')]) {
            await t.db.query('alter table leagues disable trigger user');
            await t.db.query('update leagues set pool_limit = $2 where id = $1', [league.id, limit]);
            await t.db.query('alter table leagues enable trigger user');
            await quick(async () => {
                for (let i = 0; i < 20; i++) await t.value('select theme_problem($1, array[6]::bigint[], array[]::bigint[])', [a.id]);
            }, 6000);
        }
    });

    it('a host can switch between one of each and theme rounds in one save, but not have both', async () => {
        await setUp({ round_themes: null }, false);
        const kinds = ['class:SR', 'freshmen'];
        await settings({ every_team: kinds });
        await expect(settings({ round_themes: FIVE })).rejects.toThrow();
        await settings({ round_themes: FIVE, every_team: [] });
        expect(await t.value('select every_team from leagues where id = $1', [league.id])).toBeNull();
        expect((await saved()).round_themes).toHaveLength(5);
        await settings({ round_themes: null, every_team: kinds });
        expect((await saved()).round_themes).toBeNull();
        expect(await t.value('select every_team from leagues where id = $1', [league.id])).toEqual(kinds);
    });

    it('nothing changes for a league without themes', async () => {
        await setUp({ round_themes: null }, false);
        await t.db.query('update leagues set round_themes = null where id = $1', [league.id]);
        await call(host, 'live_draft_start', league.id);
        await pick(host, 0, 1);
        await pick(b.player, 1, 2);
        expect(await rounds(a)).toEqual({ 1: null });
        expect(await call(host, 'live_draft_sync', league.id)).toMatchObject({ wheel: null, theme_order: null });
        expect(await call(host, 'round_themes_league', league.id)).toBeNull();
    });
});
