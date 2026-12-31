import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { held, letGo, pathOf, pressWheel } from '../../frontend/src/lib/wheel';
import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person, league: any, a: any, b: any;

const call = async (who: Person | null, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const press = (who: Person, n: number, theme = false) => call(who, 'live_draft_hold', league.id, n, theme);
/** What the page sends when the button is let go. */
const release = (who: Person, n: number, hold: number | null, fn = 'live_draft_spin') => call(who, fn, league.id, n, null, null, hold);
const saved = async () => (await t.db.query('select * from live_draft_holds where league_id = $1 order by n', [league.id])).rows;
const draft = async () => (await t.db.query('select * from live_drafts where league_id = $1', [league.id])).rows[0];
/** As if the button was pressed this long ago. */
const ago = (ms: number) => t.db.query(`update live_draft_holds set pressed_at = clock_timestamp() - $2 * interval '1 ms' where league_id = $1`, [league.id, ms]);
const at = (ring: number[], i: number) => ring[((i % ring.length) + ring.length) % ring.length];
const freeAt = (school: number) => t.value('select min(id) from gymnasts where active and ncaa_team_id = $1 and id not in (select gymnast_id from roster_gymnasts where league_id = $2)', [school, league.id]).then(Number);

async function setUp(settings = {}) {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
    league = await addLeague(t.db, host, { draft_style: 'live', draft_order: 'snake', roster_size: 5, up_count: 2, count_score: 1, draft_wheel: 'school', ...settings });
    a = league.host;
    b = await addTeam(t.db, league, await addPlayer(t.db, 'Bo'));
    await call(host, 'live_draft_start', league.id);
}
async function timeOut() {
    await call(host, 'live_draft_sync', league.id);
    await t.setNow(new Date(Date.parse((await draft()).auto_at) + 11_000).toISOString());
    await t.value('select process_live_drafts()');
}

describe('holding the wheel', () => {
    beforeEach(() => setUp());

    it('lands where it was let go, plus the luck that was saved at the press', async () => {
        for (const [n, who, hold] of [[0, () => host, 0], [1, () => b.player, 2345], [2, () => b.player, 8000]] as const) {
            const { ring, ...rest } = await press(who(), n);
            const [h] = await saved();
            await ago(9000);
            const { spin } = await release(who(), n, hold);
            expect(spin).toMatchObject({ n, hold, luck: h.luck, options: ring, choices: ring.length, school: at(ring, Math.round(held(hold)) + h.luck) });
            expect(Object.keys(rest).sort()).toEqual(['ago', 'spun']);
            expect(await saved()).toEqual([]);
            await call(who(), 'live_draft_pick', league.id, n, await freeAt(spin.school));
        }
    });

    it('nobody hears about the luck, or that there is any, before it’s let go', async () => {
        const code = await call(host, 'set_draft_watch_link', league.id, true);
        const answer = await press(host, 0);
        expect(Object.keys(answer).sort()).toEqual(['ago', 'ring', 'spun']);
        const fan = await addPlayer(t.db, 'Fan');
        for (const v of [await call(host, 'live_draft_sync', league.id), await call(b.player, 'live_draft_sync', league.id), await call(fan, 'draft_watch', code, null, null)]) {
            expect(v.spin).toBeNull();
            expect(JSON.stringify(v)).not.toMatch(/luck|ring|pressed/);
        }
        for (const who of [host, b.player, null]) {
            for (const sql of ['select luck from live_draft_holds', 'update live_draft_holds set luck = 0', 'delete from live_draft_holds', 'select luck from live_draft_spins'])
                await expect(t.as(who, sql)).rejects.toThrow(/permission denied/);
            for (const f of ['live_draft_draw($1, false, 5)', 'wheel_let_go($1, 0, false, array[1]::bigint[], 5)', 'live_draft_draw_theme($1, 5)', 'wheel_choices($1, 1, \'school\')', 'live_draft_spin_time($1, now())'])
                await expect(t.as(who, `select ${f}`, [league.id])).rejects.toThrow(/permission denied/);
        }
        await expect(call(null, 'live_draft_hold', league.id, 0, false)).rejects.toThrow(/permission denied/);
    });

    it('pressing again, a refresh or five taps at once keep the same order and the same luck', async () => {
        const first = await press(host, 0);
        const [h] = await saved();
        const taps = await t.together(Array.from({ length: 5 }, () => ({ who: host, sql: 'select live_draft_hold($1, 0) v', params: [league.id] })));
        for (const x of taps) expect(x.status === 'fulfilled' && x.value.rows[0].v.ring).toEqual(first.ring);
        expect(await saved()).toEqual([h]);
        const spun = (await release(host, 0, 100)).spin;
        expect(await press(host, 0)).toEqual({ spun: true });
        expect((await release(host, 0, 7000)).spin).toMatchObject({ school: spun.school, hold: spun.hold, luck: spun.luck });
    });

    it('can’t have been held longer than since the press, and what the page says can’t break it', async () => {
        await press(host, 0);
        const { spin } = await release(host, 0, 8000);
        expect(spin.hold).toBeLessThan(3000);
        for (const wrong of [-5, 2147483647, -2147483648]) {
            await t.db.query('delete from live_draft_spins where league_id = $1', [league.id]);
            await press(host, 0);
            await ago(20_000);
            expect((await release(host, 0, wrong)).spin.hold).toBe(wrong < 0 ? 0 : 8000);
        }
    });

    it('a press that’s left alone counts as the full 8 seconds, for the player and for the site', async () => {
        const { ring } = await press(host, 0);
        await ago(40_000);
        const [h] = await saved();
        const { spin } = await release(host, 0, 1200);
        expect(spin).toMatchObject({ hold: 8000, school: at(ring, 62 + h.luck) });
        await call(host, 'live_draft_pick', league.id, 0, await freeAt(spin.school));
        const next = await press(b.player, 1);
        const luck = (await saved())[0].luck;
        await timeOut();
        const { rows } = await t.db.query('select * from live_draft_spins where league_id = $1 and n = 1', [league.id]);
        expect(rows[0]).toMatchObject({ by_site: true, hold: 8000, luck });
        expect(Number(rows[0].ncaa_team_id)).toBe(at(next.ring, 62 + luck));
    });

    it('is only for whoever is up, on their own turn, while the draft runs', async () => {
        await expect(press(b.player, 0)).rejects.toThrow('It\'s not your turn yet');
        await expect(press(host, 1)).rejects.toThrow(/turn is over/);
        await expect(press(host, 0, true)).resolves.toEqual({ spun: true }); // no themes to spin for
        await expect(press(await addPlayer(t.db, 'Stranger'), 0)).rejects.toThrow('It\'s not your turn yet');
        await call(host, 'live_draft_pause', league.id, true);
        await expect(press(host, 0)).rejects.toThrow('The draft is paused');
        expect(await saved()).toEqual([]);
    });

    it('a page from before this spins without holding, and gets an even draw', async () => {
        const v = await call(host, 'live_draft_spin', league.id, 0, null, null);
        expect(v.spin.options).toContain(v.spin.school);
        expect(v.spin.hold).toBeLessThan(3000);
        expect(v.spin.school).toBe(at(v.spin.options, Math.round(held(v.spin.hold)) + v.spin.luck));
    });

    it('holding doesn’t cost time, and pressing many times doesn’t give more', async () => {
        const start = +(await draft()).turn_ends_at;
        for (let i = 0; i < 4; i++) await press(host, 0);
        expect(+(await draft()).turn_ends_at - start).toBe(8000);
        await ago(3000);
        await release(host, 0, 3000);
        const more = +(await draft()).turn_ends_at - start;
        expect(more).toBeGreaterThanOrEqual(10_000);
        expect(more).toBeLessThan(11_500);
        await release(host, 0, 3000);
        expect(+(await draft()).turn_ends_at - start).toBe(more);
    });

    it('moves on when nobody can be picked there any more', async () => {
        const { ring } = await press(host, 0);
        const [h] = await saved();
        const gone = at(ring, h.luck);
        await t.db.query('update gymnasts set active = false where ncaa_team_id = $1', [gone]);
        try {
            const { spin } = await release(host, 0, 0);
            expect(spin).toMatchObject({ school: at(ring, h.luck + 1), luck: h.luck + 1 });
        } finally {
            await t.db.query('update gymnasts set active = true where ncaa_team_id = $1', [gone]);
        }
    });

    it('a canceled draft forgets a press, and a copy of the league keeps it', async () => {
        await press(host, 0);
        await t.db.query('select league_backups.take()');
        await t.db.query('select league_backups.restore($1)', [league.id]);
        expect(await saved()).toHaveLength(1);
        await call(host, 'live_draft_pause', league.id, true);
        await call(host, 'live_draft_cancel', league.id, 0);
        await call(host, 'live_draft_start', league.id);
        expect(await saved()).toEqual([]);
    });
});

describe('a gymnast wheel', () => {
    it('shows 120 of them in a new order, and the one it lands on joins the team', async () => {
        await setUp({ draft_wheel: 'gymnast' });
        const { ring } = await press(host, 0);
        expect(ring).toHaveLength(120);
        expect(new Set(ring).size).toBe(120);
        const [h] = await saved();
        await ago(9000);
        const v = await release(host, 0, 4000);
        const won = at(ring, Math.round(held(4000)) + h.luck);
        expect(v.spin).toMatchObject({ gymnast: won, ring, options: [], hold: 4000 });
        expect(v.spin.choices).toBeGreaterThan(200);
        expect(await roster(t.db, a)).toEqual([won]);
        const time = +(await draft()).turn_ends_at - Date.parse(new Date(v.now).toISOString());
        expect(Math.abs(time - 67_000)).toBeLessThan(1500); // the next player's own minute, after the wheel
        await t.db.query(`update live_draft_spins set spun_at = spun_at - interval '2 minutes' where league_id = $1`, [league.id]);
        expect((await call(host, 'live_draft_sync', league.id)).spin.ring).toBeNull();
    });
});

describe('the wheel for a round’s theme', () => {
    const FIVE = [{ t: 'class:SR', n: 'Seniors' }, { t: 'class:JR', n: 'Juniors' }, { t: 'class:SO', n: 'Sophomores' }, {}, {}];
    it('is held the same way, also by the host for someone who’s away', async () => {
        await setUp({ draft_wheel: null, themes_spun: true, round_themes: JSON.stringify(FIVE), roster_size: 5 });
        const { ring } = await press(host, 0, true);
        expect([...ring].sort()).toEqual([0, 1, 2, 3, 4]);
        const before = await call(b.player, 'live_draft_sync', league.id);
        expect(before.theme_spin).toBeNull();
        const [h] = await saved();
        await ago(5000);
        const v = await release(host, 0, 1000, 'live_draft_spin_theme');
        expect(v.theme_order).toEqual([at(ring, 5 + h.luck)]);
        expect(v.theme_spin).toEqual({ ring, hold: 1000, luck: h.luck });
        expect(await press(host, 0, true)).toEqual({ spun: true });
        await expect(press(b.player, 0, true)).rejects.toThrow('It\'s not your turn yet');
    });
});

describe('how fair it is', () => {
    it('the page and the database agree on how far it goes, and the drawing stops on the winner', async () => {
        await setUp();
        const { rows } = await t.db.query('select ms, wheel_held(ms) as far from generate_series(0, 8000, 7) ms');
        for (const r of rows) expect(Math.abs(r.far - held(r.ms))).toBeLessThanOrEqual(0.500001);
        for (let i = 0; i < 2000; i++) {
            const p = pressWheel(Array.from({ length: 1 + (i % 140) }, (_, x) => x));
            const { won, ring, hold } = letGo(p, (i * 37) % 8001);
            const { to, at: who } = pathOf(ring.length, ring.indexOf(won), hold);
            expect(ring[who(to)]).toBe(won);
            // Always a real spin, and never a blur. What's on the screen when it's let go doesn't change.
            expect(to - held(hold)).toBeGreaterThan(40);
            expect(to - held(hold)).toBeLessThan(77);
            for (let k = -7; k <= 8; k++) expect(who(Math.round(held(hold)) + k)).toBe((((Math.round(held(hold)) + k) % ring.length) + ring.length) % ring.length);
        }
    });

    it('timing it perfectly gains little: a script that wants one school gets it about 1 time in 41, on a wheel of 61', async () => {
        await setUp();
        const { rows } = await t.db.query('select wheel_luck(61) as luck, count(*)::int as n from generate_series(1, 8200) group by 1');
        expect(rows).toHaveLength(41);
        for (const r of rows) {
            expect(Math.abs(r.luck)).toBeLessThanOrEqual(20);
            expect(Math.abs(r.n - 200)).toBeLessThan(90);
        }
        // On a small wheel it can be any of them, so there's nothing to time.
        for (const size of [1, 2, 3, 4, 5]) expect(await t.value('select count(distinct wheel_luck($1))::int from generate_series(1, 500)', [size])).toBe(size);
        for (const size of [6, 10, 30, 120]) expect(await t.value('select count(distinct wheel_luck($1))::int from generate_series(1, 4000)', [size])).toBe(Math.min(41, Math.max(5, Math.ceil((size * 2) / 3))));
    });

    it('every school has the same chance when it’s held without knowing the order', async () => {
        await setUp();
        const seen = new Map<number, number>();
        for (let i = 0; i < 600; i++) {
            const w = Number(await t.value('select won from wheel_let_go($1, 99, false, (select array_agg(g) from generate_series(1, 12) g), 4000)', [league.id]));
            seen.set(w, (seen.get(w) ?? 0) + 1);
        }
        expect(seen.size).toBe(12);
        for (const n of seen.values()) expect(Math.abs(n - 50)).toBeLessThan(42);
    });
});

it('the undo file puts every rule back', async () => {
    const file = (x: string) => t.db.query(readFileSync(new URL(`../../db/migrations/20270423_hold_to_spin${x}.sql`, import.meta.url), 'utf8'));
    const all = () => t.value(`select jsonb_object_agg(oid::regprocedure::text, pg_get_functiondef(oid) || coalesce(proacl::text, '')) from pg_proc where pronamespace = 'public'::regnamespace and prokind = 'f'`) as Promise<any>;
    await t.db.query('delete from live_drafts');
    const now = await all();
    // It came later and changed some of the same rules.
    const own = (x: string) => t.db.query(readFileSync(new URL(`../../db/migrations/20270501_own_themes${x}.sql`, import.meta.url), 'utf8'));
    await own('_UNDO');
    await file('_UNDO');
    const before = await all();
    expect(Object.keys(before).filter((f) => f.startsWith('live_draft_spin('))).toEqual(['live_draft_spin(bigint,integer,integer,integer)']);
    expect(before['live_draft_hold(bigint,integer,boolean)']).toBeUndefined();
    await file('');
    await own('');
    expect(await all()).toEqual(now);
});
