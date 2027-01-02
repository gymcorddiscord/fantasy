import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

/** Every player spins for their own theme on every turn (db/migrations/20270501_own_themes.sql). */
const t = useDatabase();
let host: Person, league: any, a: any, b: any;

const call = async (who: Person | null, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const pick = (who: Person, n: number, g: number) => call(who, 'live_draft_pick', league.id, n, g);
const spin = (who: Person, n: number) => call(who, 'live_draft_spin_theme', league.id, n);
const draft = async () => (await t.db.query('select * from live_drafts where league_id = $1', [league.id])).rows[0];
const settings = (patch: object) => call(host, 'update_league_settings', league.id, JSON.stringify(patch));
const rounds = async (team: any) => Object.fromEntries((await t.db.query('select gymnast_id, round from roster_gymnasts where league_member_id = $1 order by round', [team.id])).rows.map((r: any) => [r.gymnast_id, r.round]));
async function timeOut() {
    await call(host, 'live_draft_sync', league.id);
    await t.setNow(new Date(Date.parse((await draft()).auto_at) + 11_000).toISOString());
    await t.value('select process_live_drafts()');
}

const T = (theme: string | null, name = 'Theme') => (theme ? { t: theme, n: name } : {});
const FIVE = [T('class:SR', 'Seniors'), T('class:JR', 'Juniors'), T(null), T('school:Amberly', 'Amberly'), T('freshmen', 'Freshmen')] as { t?: string; n?: string }[];
const fits = async (row: number, g: number) => t.value('select $1::text is null or $2 in (select id from pool_gymnasts($1))', [FIVE[row].t ?? null, g]);
/** The first free gymnast who fits this row, or who doesn't. */
const someone = async (row: number, fit = true) =>
    Number(await t.value(`select min(id) from gymnasts where active and id not in (select gymnast_id from roster_gymnasts where league_id = $1) and ($2::text is null or id in (select id from pool_gymnasts($2))) = $3`, [league.id, FIVE[row].t ?? null, fit]));
const SNAKE = [0, 3, 4, 7, 8];
const up = (n: number) => (SNAKE.includes(n) ? host : b.player);

async function setUp(extra: any = {}, start = true) {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
    league = await addLeague(t.db, host, { draft_style: 'live', draft_order: 'snake', roster_size: 5, up_count: 2, count_score: 1, trade_mode: 'waiver', themes_own: true, round_themes: JSON.stringify(FIVE), ...extra });
    a = league.host;
    b = await addTeam(t.db, league, await addPlayer(t.db, 'Bo'));
    if (start) await call(host, 'live_draft_start', league.id);
}
async function drafted() {
    await setUp();
    for (let n = 0; n < 10; n++) {
        if (n < 8) await spin(up(n), n);
        await pick(up(n), n, await someone((await draft()).theme_order[n]));
    }
    await t.setNow('2027-01-26T17:00:00Z');
}

describe('setting it up', () => {
    it('is one kind of wheel at a time, needs themes and a live draft', async () => {
        await setUp({}, false);
        await expect(settings({ themes_spun: true })).rejects.toThrow('not more than one');
        await expect(call(host, 'wheel_settings', league.id, 'school')).rejects.toThrow('not more than one');
        await expect(settings({ every_team: ['transfers'] })).rejects.toThrow();
        await expect(addLeague(t.db, host, { draft_style: 'autodraft', themes_own: true, round_themes: JSON.stringify(FIVE) })).rejects.toThrow('live or slow draft');
        await settings({ themes_spun: true, themes_own: false });
        await settings({ themes_spun: false, themes_own: true });
        expect(await t.value('select themes_own from leagues where id = $1', [league.id])).toBe(true);
        await settings({ round_themes: null });
        expect(await t.value('select themes_own from leagues where id = $1', [league.id])).toBe(false);
    });

    it('can’t change once the draft has started, and only the host can change it', async () => {
        await setUp();
        await expect(settings({ themes_own: false })).rejects.toThrow('already started');
        await expect(call(b.player, 'update_league_settings', league.id, JSON.stringify({ themes_own: false }))).rejects.toThrow();
        await t.as(host, 'update leagues set themes_own = false where id = $1', [league.id]).catch(() => null);
        expect(await t.value('select themes_own from leagues where id = $1', [league.id])).toBe(true);
        for (const f of ['own_themes_left((select d from live_drafts d limit 1), 0)', 'own_theme_at(null, 0, 1)']) await expect(t.as(host, `select ${f}`)).rejects.toThrow(/permission denied/);
    });
});

describe('the draft', () => {
    beforeEach(() => setUp());

    it('gives every team each theme once, with a spin on every turn but the last', async () => {
        for (let n = 0; n < 10; n++) {
            if (n < 8) {
                await expect(pick(up(n), n, await someone(2))).rejects.toThrow('theme first');
                if (up(n) === host) await expect(spin(b.player, n)).rejects.toThrow('not your turn');
                const v = await spin(up(n), n);
                expect(v.theme_order).toHaveLength(n + 1);
                expect((await spin(up(n), n)).theme_order).toEqual(v.theme_order);
            } else {
                // The only one left is there already, and no page plays a spin for it.
                const v = await call(up(n), 'live_draft_sync', league.id);
                expect(v.theme_order).toHaveLength(n + 1);
                expect(v.theme_spin).toBeNull();
                expect(v.theme_ago).toBeGreaterThan(60_000);
            }
            const row = (await draft()).theme_order[n];
            if (FIVE[row].t) await expect(pick(up(n), n, await someone(row, false))).rejects.toThrow('theme');
            await pick(up(n), n, await someone(row));
        }
        const d = await draft();
        expect(d.phase).toBe('done');
        for (const [team, turns] of [[a, SNAKE], [b, [1, 2, 5, 6, 9]]] as const) {
            expect(turns.map((n) => d.theme_order[n]).sort()).toEqual([0, 1, 2, 3, 4]);
            const got = await rounds(team);
            expect(Object.values(got).sort()).toEqual([1, 2, 3, 4, 5]);
            for (const [g, r] of Object.entries(got)) expect(await fits(Number(r) - 1, Number(g))).toBe(true);
        }
    });

    it('two teams can have the same theme in the same round, and a spin adds the time it takes', async () => {
        const before = +(await draft()).turn_ends_at;
        await spin(host, 0);
        expect(+(await draft()).turn_ends_at - before).toBe(7000);
        await pick(host, 0, await someone((await draft()).theme_order[0]));
        const held = await call(b.player, 'live_draft_hold', league.id, 1, true);
        expect([...held.ring].map(Number).sort()).toEqual([0, 1, 2, 3, 4]);
        await spin(b.player, 1);
        await pick(b.player, 1, await someone((await draft()).theme_order[1]));
        const again = await call(b.player, 'live_draft_hold', league.id, 2, true);
        expect(again.ring.map(Number)).not.toContain((await draft()).theme_order[1]);
        expect(again.ring).toHaveLength(4);
    });

    it('stays after an undo, and is new after the draft is canceled', async () => {
        for (const n of [0, 1, 2]) {
            await spin(up(n), n);
            await pick(up(n), n, await someone((await draft()).theme_order[n]));
        }
        const was = (await draft()).theme_order;
        for (const n of [3, 2]) await call(host, 'live_draft_undo', league.id, n);
        await call(host, 'live_draft_pause', league.id, false);
        expect((await spin(b.player, 1)).theme_order).toEqual(was);
        await pick(b.player, 1, await someone(was[1]));
        await pick(b.player, 2, await someone(was[2]));
        expect(Object.values(await rounds(b)).sort()).toEqual([was[1] + 1, was[2] + 1].sort());
        expect((await spin(host, 3)).theme_order).toHaveLength(4);
        await call(host, 'live_draft_pause', league.id, true);
        await call(host, 'live_draft_cancel', league.id, 3);
        await call(host, 'live_draft_start', league.id);
        expect((await draft()).theme_order).toEqual([]);
    });

    it('goes on by itself when nobody is there, to the end', async () => {
        for (const p of [host, b.player]) await call(p, 'live_draft_autopick_set', league.id, true).catch(() => null);
        for (let i = 0; i < 30 && (await draft()).phase === 'live'; i++) {
            if ((await draft()).paused_ms !== null) await call(host, 'live_draft_pause', league.id, false);
            await call(b.player, 'live_draft_sync', league.id);
            await timeOut();
        }
        const d = await draft();
        expect(d.phase).toBe('done');
        expect(d.theme_order).toHaveLength(10);
        for (const team of [a, b]) {
            const got = await rounds(team);
            expect(Object.values(got).sort()).toEqual([1, 2, 3, 4, 5]);
            for (const [g, r] of Object.entries(got)) expect(await fits(Number(r) - 1, Number(g))).toBe(true);
        }
    });

    it('five taps at once are one spin', async () => {
        const taps = await t.together(Array.from({ length: 5 }, () => ({ who: host, sql: 'select live_draft_spin_theme($1, 0) v', params: [league.id] })));
        const seen = new Set(taps.map((x) => x.status === 'fulfilled' && JSON.stringify(x.value.rows[0].v.theme_order)));
        expect(seen.size).toBe(1);
        expect((await draft()).theme_order).toHaveLength(1);
    });
});

it('can land on every theme, wherever it was let go', async () => {
    for (const size of [1, 2, 5, 10, 15, 50]) {
        const { rows } = await t.db.query('select own_theme_luck($1) as luck, count(*)::int as n from generate_series(1, $2::int) group by 1', [size, size * 200]);
        expect(new Set(rows.map((r: any) => ((r.luck % size) + size) % size)).size).toBe(size);
        for (const r of rows as any[]) expect(r.n).toBeGreaterThan(110);
    }
    await setUp();
    await call(host, 'live_draft_hold', league.id, 0, true);
    expect(Math.abs((await t.db.query('select luck from live_draft_holds')).rows[0].luck)).toBeLessThanOrEqual(2);
});

it('fills up turns nobody took, and a league copy without the setting can still be saved', async () => {
    expect(await t.value(`select to_jsonb(own_theme_at('{}', 2, 3))`)).toEqual([null, null, 3]);
    await setUp({ themes_own: null });
    await t.value('select update_league_settings($1, $2)', [league.id, '{"themes_own": false}']).catch((e: Error) => expect(e.message).not.toMatch(/themes can/));
});

it('lets a team pick anyone when nobody who fits is left', async () => {
    await setUp({ round_themes: JSON.stringify([T('only:3', 'Gia'), T('only:3,7', 'Two'), T('only:3,7', 'Two'), T('only:3,7', 'Two'), T('only:3,7', 'Two')]) });
    await spin(host, 0);
    await expect(pick(host, 0, 1)).rejects.toThrow('theme');
    await pick(host, 0, 3);
    await spin(b.player, 1);
    const one = (await t.value('select round_themes -> (theme_order[2]) ->> $2 from leagues l join live_drafts d on d.league_id = l.id where l.id = $1', [league.id, 'n']));
    if (one === 'Two') await pick(b.player, 1, 7);
    else await pick(b.player, 1, 1);
    await spin(b.player, 2);
    if (one === 'Two') await pick(b.player, 2, 2);
});

it('is ready for the bot: who spun what, on every turn', async () => {
    await setUp({ slow_draft: true }, false);
    await t.db.query(`insert into league_discord (league_id, channel_id, test) values ($1, '1', true) on conflict (league_id) do update set channel_id = '1'`, [league.id]);
    await t.db.query('update discord_settings set live_on = true, test_on = true');
    await call(host, 'live_draft_start', league.id);
    const next = () => t.value(`select slow_draft_next_message($1)`, [league.id]) as Promise<any>;
    expect(await next()).toMatchObject({ own_themes: true, theme: null, spin_theme: true, picks: [] });
    await spin(host, 0);
    const row = (await draft()).theme_order[0];
    await pick(host, 0, await someone(row));
    const m = await next();
    expect(m).toMatchObject({ own_themes: true, theme: null, spin_theme: true });
    expect(m.picks).toMatchObject([{ n: 0, theme: FIVE[row].n ?? 'Anyone', wheel: null, spun: null }]);
    // On a team's last turn nothing is left to spin, so the message says which theme it is.
    for (let n = 1; n < 8; n++) {
        await spin(up(n), n);
        await pick(up(n), n, await someone((await draft()).theme_order[n]));
    }
    await pick(up(8), 8, await someone((await draft()).theme_order[8]));
    const last = (await draft()).theme_order[9];
    expect(await next()).toMatchObject({ n: 9, spin_theme: false, theme: FIVE[last].n ?? 'Anyone' });
});

it('the site finishes a slow draft at the deadline, one of each theme per team', async () => {
    await setUp({ slow_draft: true, slow_seconds: 12 * 3600, autodraft_start_at: '2027-01-07T10:00:00Z' }, false);
    await t.setNow('2027-01-07T10:00:30Z');
    await t.value('select process_live_drafts()');
    await spin(up(0), 0);
    const first = (await draft()).theme_order[0];
    await t.setNow('2027-01-07T17:00:30Z');
    await t.value('select process_live_drafts()');
    const d = await draft();
    expect(d).toMatchObject({ phase: 'done', n: 10 });
    expect(d.theme_order[0]).toBe(first);
    for (const team of [a, b]) for (const [g, r] of Object.entries(await rounds(team))) expect(await fits(Number(r) - 1, Number(g))).toBe(true);
    for (const team of [a, b]) expect(Object.values(await rounds(team)).sort()).toEqual([1, 2, 3, 4, 5]);
});

it('a watcher sees the themes', async () => {
    await setUp();
    await spin(host, 0);
    await t.db.query('update draft_watch_settings set is_on = true');
    const code = await t.value(`insert into draft_watch_links (league_id, code) values ($1, 'own1') returning code`, [league.id]).catch(() => null);
    if (!code) return;
    const v = await call(b.player, 'draft_watch', code);
    expect(v.theme_order).toHaveLength(1);
    expect(v.league).toMatchObject({ themes_own: true, themes_spun: false });
});

describe('after the draft', () => {
    it('a replacement has to fit the theme of whoever she replaces', async () => {
        await drafted();
        const mine = await rounds(b);
        const senior = Number(Object.keys(mine).find((g) => mine[g] === 1));
        const claim = (add: number, drop: number) => t.as(b.player, 'insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id) values ($1, $2, $3, $4) returning id', [league.id, b.id, add, drop]);
        await expect(claim(await someone(0, false), senior)).rejects.toThrow('theme');
        const fit = await someone(0);
        await claim(fit, senior);
        const moves = (add: number, drop: number) => call(host, 'commissioner_roster_move', league.id, JSON.stringify([{ gymnast_id: drop, from_member_id: b.id, to_member_id: null }, { gymnast_id: add, from_member_id: null, to_member_id: b.id }]), 'test');
        await moves(fit, senior);
        expect((await rounds(b))[fit]).toBe(1);
        expect(await roster(t.db, b)).toHaveLength(5);
    });
});

it('changes nothing for a league with one spin a round, and the undo file puts every rule back', async () => {
    await setUp({ themes_own: false, themes_spun: true });
    expect((await spin(host, 0)).theme_order).toHaveLength(1);
    const file = (x: string) => t.db.query(readFileSync(new URL(`../../db/migrations/20270501_own_themes${x}.sql`, import.meta.url), 'utf8'));
    const all = () => t.value(`select jsonb_object_agg(oid::regprocedure::text, pg_get_functiondef(oid) || coalesce(proacl::text, '')) from pg_proc where pronamespace = 'public'::regnamespace and prokind = 'f'`) as Promise<any>;
    await expect(file('_UNDO')).rejects.toThrow('A live draft is running');
    await t.db.query('rollback');
    await t.db.query('delete from live_drafts');
    await t.db.query(readFileSync(new URL('../../db/migrations/20270512_draft_round_posts_UNDO.sql', import.meta.url), 'utf8')); // it came later and reads themes_own
    const now = await all();
    await file('_UNDO');
    const before = await all();
    expect(Object.keys(before).filter((f) => f.startsWith('own_theme'))).toEqual([]);
    expect(JSON.stringify(before)).not.toContain('themes_own');
    await file('');
    expect(await all()).toEqual(now);
});
