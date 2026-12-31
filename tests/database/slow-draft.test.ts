import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { slowSeconds } from '../../frontend/src/lib/slowDraft';
import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person, league: any, teams: any[];
// Mon Dec 28, noon Eastern. The draft has to end by Thu Jan 7, noon Eastern.
const START = '2026-12-28T17:00:00Z';
const HOUR = 3_600_000;
const at = (hours: number, from = START) => t.setNow(new Date(Date.parse(from) + hours * HOUR).toISOString());

const call = async (who: Person, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const draft = async () => (await t.db.query('select * from live_drafts where league_id = $1', [league.id])).rows[0];
const job = () => t.value('select process_live_drafts()');
const say = () => t.value('select slow_draft_next_message($1)', [league.id]) as Promise<any>;

async function setUp(settings = {}) {
    await t.setNow(START);
    await t.db.query(`update discord_settings set live_on = true, test_on = true, live_channel_id = '300'`);
    host = await addPlayer(t.db, 'Host');
    league = await addLeague(t.db, host, { draft_style: 'live', slow_draft: true, draft_order: 'snake', roster_size: 20, autodraft_start_at: '2026-12-28T16:59:00Z', ...settings });
    teams = [league.host];
    for (const name of ['Bo', 'Cy', 'Di']) teams.push(await addTeam(t.db, league, await addPlayer(t.db, name)));
    await t.db.query(`insert into league_discord (league_id, status, channel_id) values ($1, 'closed', 'chan')`, [league.id]);
}
beforeEach(() => setUp());

describe('time for each pick', () => {
    it('is the same in the database as on the site', async () => {
        const moments = ['2026-12-28T17:00:00Z', '2026-12-29T04:59:00Z', '2026-12-29T08:00:00Z', '2027-01-02T13:00:00Z', '2027-03-13T20:00:00Z'];
        for (const from of moments) for (const days of [-1, 0.01, 0.3, 1, 9.97, 11]) {
            const to = new Date(Date.parse(from) + days * 24 * HOUR);
            const { rows } = await t.db.query('select slow_draft_seconds($1, $2, 400) s', [from, to]);
            expect(rows[0].s, `${from} for ${days} days`).toBe(slowSeconds(new Date(from), to, 400));
        }
    });

    it('a round of quick picks gives everyone more time, never less', async () => {
        await job();
        let before = (await draft()).seconds;
        expect(before).toBe(3 * 3600); // ten days for 80 picks
        for (let n = 0; n < 8; n++) {
            await call(host, 'live_draft_pick', league.id, n, 20 + n);
            const now = (await draft()).seconds;
            expect(now).toBeGreaterThanOrEqual(before);
            before = now;
        }
        expect(before).toBeGreaterThan(3 * 3600);
    });
});

describe('a league with its own time for each pick', () => {
    it('gives every pick that time, also in later rounds, and reminds halfway', async () => {
        await setUp({ slow_seconds: 12 * 3600 });
        await job();
        await call(host, 'live_draft_pick', league.id, 0, 20);
        expect((await draft()).seconds).toBe(12 * 3600);
        for (let n = 1; n < 9; n++) await call(host, 'live_draft_pick', league.id, n, 20 + n);
        const d = await draft();
        expect(d.seconds).toBe(12 * 3600);
        expect(Math.round((d.turn_ends_at - Date.parse(START)) / 60_000)).toBe(12 * 60);
        await say();
        await at(5.9);
        expect(await say()).toBeNull();
        await at(6.1);
        expect(await say()).toMatchObject({ kind: 'reminder' });
        expect(await say()).toBeNull();
    });

    it('takes 10 minutes to 12 hours, in whole minutes', async () => {
        for (const bad of [0, 599, 601, 43_260]) await expect(t.db.query('update leagues set slow_seconds = $1 where id = $2', [bad, league.id])).rejects.toThrow(/slow_seconds/);
        for (const good of [600, 43_200, null]) await t.db.query('update leagues set slow_seconds = $1 where id = $2', [good, league.id]);
    });
});

describe('the host changes the time', () => {
    const end = async () => +(await draft()).turn_ends_at;

    it('before the draft, and back to the worked out time', async () => {
        expect(await call(host, 'slow_draft_time', league.id, 4 * 3600)).toMatchObject({ slow_seconds: 4 * 3600, seconds: 4 * 3600 });
        expect((await t.value('select discord_league_state($1)', [league.id]) as any).slow.seconds).toBe(4 * 3600);
        expect(await call(host, 'slow_draft_time', league.id, null)).toMatchObject({ slow_seconds: null, seconds: 3 * 3600 });
    });

    it('during it: more time counts right away, less time starts with the next pick', async () => {
        await job(); // 3 hours each
        const first = await end();
        await at(1);
        await call(host, 'slow_draft_time', league.id, 6 * 3600);
        expect((await end()) - first).toBe(3 * HOUR); // 6 hours from when the turn began
        await call(host, 'slow_draft_time', league.id, 1800);
        expect((await end()) - first).toBe(3 * HOUR);
        // Going back and forth never adds up to more than a whole turn from now.
        await call(host, 'slow_draft_time', league.id, 6 * 3600);
        expect((await end()) - Date.parse(START)).toBeLessThan(7.01 * HOUR);
        await call(host, 'slow_draft_time', league.id, 1800);
        await call(host, 'live_draft_pick', league.id, 0, 20);
        expect(Math.round(((await end()) - Date.parse(START)) / HOUR * 10)).toBe(15);
    });

    it('a paused draft gets the extra time too', async () => {
        await job();
        await call(host, 'live_draft_pause', league.id, true);
        await call(host, 'slow_draft_time', league.id, 5 * 3600);
        expect(Math.round((await draft()).paused_ms / HOUR)).toBe(5);
        await call(host, 'live_draft_pause', league.id, false);
        expect(Math.round(((await end()) - Date.parse(START)) / HOUR)).toBe(5);
    });

    it('only the host, only a slow draft, only 10 minutes to 12 hours, and it’s in the league history', async () => {
        await expect(call(teams[1].player, 'slow_draft_time', league.id, 3600)).rejects.toThrow(/league host/);
        await expect(t.as(null, 'select slow_draft_time($1, 3600)', [league.id])).rejects.toThrow(/permission/);
        for (const bad of [0, -60, 599, 630, 43_260, 2_147_483_640]) await expect(call(host, 'slow_draft_time', league.id, bad)).rejects.toThrow(/10 minutes to 12 hours/);
        await call(host, 'slow_draft_time', league.id, 3600);
        expect(JSON.stringify((await t.db.query('select changes from league_transactions where league_id = $1', [league.id])).rows)).toContain('slow_seconds');
        await call(host, 'slow_draft_settings', league.id, false);
        await expect(call(host, 'slow_draft_time', league.id, 7200)).rejects.toThrow(/slow draft/);
    });
});

describe('the deadline', () => {
    const DEADLINE = '2027-01-07T17:00:00Z';

    for (const wheel of [null, 'school', 'gymnast']) it(`the site picks the rest at once, from draft lists first (wheel: ${wheel})`, async () => {
        await setUp({ slow_seconds: 12 * 3600, draft_wheel: wheel, roster_size: 10 });
        await t.setNow('2027-01-07T10:00:00Z');
        await t.db.query('update leagues set autodraft_start_at = now() where id = $1', [league.id]);
        await job();
        expect(new Date((await draft()).turn_ends_at).toISOString()).toBe('2027-01-07T17:00:00.000Z'); // not 12 hours
        const wants: number[] = wheel ? [] : [61, 62, 63];
        const up = Number(await t.value('select live_draft_team(d, d.n) from live_drafts d where league_id = $1', [league.id]));
        if (!wheel) await t.db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) select $1, g, row_number() over () from unnest($2::bigint[]) g', [up, wants]);
        await at(-0.01, DEADLINE);
        await job();
        expect((await draft()).n).toBe(0);
        await at(0.01, DEADLINE);
        await job();
        const d = await draft();
        expect(d).toMatchObject({ phase: 'done', n: 40 });
        const got = (await t.db.query('select gymnast_id from live_draft_picks where league_id = $1 and league_member_id = $2 order by n', [league.id, up])).rows.map((r: any) => Number(r.gymnast_id));
        expect(got.slice(0, wants.length)).toEqual(wants);
        expect(await say()).toMatchObject({ kind: 'done', over_deadline: true });
    });

    it('a turn cut short by it gets its reminder in the last hour, not right away', async () => {
        await setUp({ slow_seconds: 12 * 3600, autodraft_start_at: DEADLINE, roster_size: 5 });
        await at(-5, DEADLINE);
        await t.db.query('update leagues set autodraft_start_at = now() where id = $1', [league.id]);
        await job();
        expect(await say()).toMatchObject({ kind: 'turn' });
        await at(-4.9, DEADLINE);
        expect(await say()).toBeNull();
        await at(-0.9, DEADLINE);
        expect(await say()).toMatchObject({ kind: 'reminder' });
    });
});

describe('how quickly picks have to go', () => {
    beforeEach(() => t.db.query('update discord_settings set slow_pace_on = true'));
    const pickOne = async () => { const { n } = await draft(); await call(host, 'live_draft_pick', league.id, n, 20 + n); await say(); };

    it('is said once a day, and every 6 hours on the last day', async () => {
        await setUp({ slow_seconds: 12 * 3600 });
        await t.db.query('update discord_settings set slow_pace_on = true');
        await job();
        await say();
        const said: number[] = [];
        for (let h = 1; h < 240; h++) {
            await at(h + 0.01);
            await t.db.query('update live_draft_seats set autopick = false, missed = 0');
            await job();
            // A turn that ended seconds ago is picked a minute later, and nothing is said in between.
            await at(h + 0.03);
            await job();
            for (let m; (m = await say()); ) if (m.kind === 'pace') { said.push(h); expect(m.pace.each).toBeGreaterThan(0); expect(m.picks).toEqual([]); }
        }
        // A real clock: an hour's step here, so up to an hour late.
        expect(said).toHaveLength(12);
        const gaps = said.map((h, i) => h - (said[i - 1] ?? 0));
        for (const g of gaps.slice(0, 8)) expect([24, 25]).toContain(g);
        for (const g of gaps.slice(9)) expect([6, 7]).toContain(g);
    });

    it('is said two minutes after the host changes the time, once', async () => {
        await job();
        await say();
        await call(host, 'slow_draft_time', league.id, 3600);
        await call(host, 'slow_draft_time', league.id, 7200);
        expect(await say()).toBeNull();
        await at(0.05);
        const m = await say();
        expect(m).toMatchObject({ kind: 'pace', seconds: 7200, pace: { changed: true, own: true } });
        expect(await say()).toBeNull();
        // Discord refused it: again later.
        await t.value('select slow_draft_not_said($1, $2)', [league.id, JSON.stringify(m)]);
        await at(0.2);
        expect(await say()).toMatchObject({ kind: 'pace', pace: { changed: true } });
        expect(await say()).toBeNull();
    });

    it('doesn’t remind anyone twice, and says it once an hour at most, however often the time changes', async () => {
        await call(host, 'slow_draft_time', league.id, 3 * 3600);
        await job();
        await say();
        await at(1.6);
        const kinds: string[] = [];
        const listen = async () => { for (let m; (m = await say()); ) kinds.push(m.kind); };
        await listen();
        for (let i = 1; i <= 10; i++) {
            await call(host, 'slow_draft_time', league.id, 3 * 3600 + i * 60);
            await at(1.6 + i * 0.06);
            await listen();
        }
        expect(kinds).toEqual(['reminder', 'pace']);
    });

    it('isn’t said while it’s switched off, paused, or after the draft', async () => {
        await job();
        await pickOne();
        await at(25);
        await job();
        await call(host, 'live_draft_pause', league.id, true);
        expect(await say()).toBeNull();
        await call(host, 'live_draft_pause', league.id, false);
        await t.db.query('update discord_settings set slow_pace_on = false');
        for (let m; (m = await say()); ) expect(m.kind).not.toBe('pace');
    });
});

it('the deadline can be undone and put back', async () => {
    const all = async () => (await t.db.query(`select string_agg(proname || pg_get_functiondef(oid) || coalesce(proacl::text, ''), '' order by proname) f from pg_proc where pronamespace = 'public'::regnamespace and prokind = 'f'`)).rows[0].f;
    const file = (name: string) => t.db.query(readFileSync(new URL(`../../db/migrations/${name}`, import.meta.url), 'utf8'));
    const after = await all();
    // The old bot would mention people by mistake.
    await t.db.query('update discord_settings set slow_pace_on = true');
    await expect(file('20270424_slow_draft_deadline_UNDO.sql')).rejects.toThrow('Turn off slow_pace_on first');
    await t.db.query('rollback; update discord_settings set slow_pace_on = false');
    await file('20270425_slow_draft_when_full_UNDO.sql');
    await file('20270424_slow_draft_deadline_UNDO.sql');
    expect(await all()).not.toBe(after);
    await file('20270424_slow_draft_deadline.sql');
    await file('20270425_slow_draft_when_full.sql');
    expect(await all()).toBe(after);
});

describe('a slow draft', () => {
    it('starts by itself at its time, not before', async () => {
        await setUp({ autodraft_start_at: '2026-12-28T18:00:00Z' });
        await job();
        expect(await draft()).toBeUndefined();
        await at(1.01);
        await job();
        expect(await draft()).toMatchObject({ phase: 'live', slow: true });
    });

    it('doesn’t start when a pick would get under 10 minutes, and says why', async () => {
        await setUp({ autodraft_start_at: '2027-01-07T16:00:00Z' });
        await t.setNow('2027-01-07T16:00:30Z');
        await job();
        expect((await draft())?.phase ?? 'lobby').toBe('lobby');
        await expect(call(host, 'live_draft_start', league.id)).rejects.toThrow(/enough time/);
        // Turning it into an ordinary live draft gets it going.
        await call(host, 'slow_draft_settings', league.id, false);
        expect((await call(host, 'live_draft_start', league.id)).seconds).toBe(60);
    });

    it('waits for a second team, and one person can make it a live draft instead', async () => {
        await t.db.query('delete from league_members where league_id = $1 and id <> $2', [league.id, league.host.id]);
        await job();
        expect((await draft())?.phase ?? 'lobby').toBe('lobby');
        await expect(call(host, 'live_draft_start', league.id)).rejects.toThrow('A slow draft needs at least two teams. To draft by yourself, make it a live draft.');
        await call(host, 'slow_draft_settings', league.id, false);
        await call(host, 'live_draft_start', league.id);
        expect(await draft()).toMatchObject({ phase: 'live', slow: false, seconds: 60 });
    });

    it('ends on time even if nobody ever shows up', async () => {
        await setUp({ roster_size: 5 });
        // Five rounds of four, all missed. Autopick is kept off so every turn runs its full time.
        await job();
        for (let i = 0; i < 20; i++) {
            const d = await draft();
            await t.setNow(new Date(Date.parse(d.auto_at) + 61_000).toISOString());
            await t.db.query('update live_draft_seats set missed = 0, autopick = false');
            await job();
        }
        const d = await draft();
        expect(d.phase).toBe('done');
        expect(+d.completed_at).toBeLessThan(+d.finish_by + 30 * 60_000);
        for (const x of teams) expect(await roster(t.db, x)).toHaveLength(5);
    });

    it('keeps going with nobody on the page, and stops waiting for someone after three missed turns', async () => {
        await setUp({ roster_size: 10 });
        await job();
        for (let missed = 1; missed <= 3; missed++) {
            for (;;) {
                const up = Number(await t.value('select live_draft_team(d, d.n) from live_drafts d where league_id = $1', [league.id]));
                const n = (await draft()).n;
                if (up !== teams[1].id) await call(host, 'live_draft_pick', league.id, n, 20 + n);
                else break;
            }
            expect((await draft()).paused_ms).toBeNull();
            await t.setNow(new Date(Date.parse((await draft()).auto_at) + 11_000).toISOString());
            await job();
            expect(await t.value('select autopick from live_draft_seats where league_member_id = $1', [teams[1].id])).toBe(missed === 3);
        }
    });

    it('the clock runs all night', async () => {
        await setUp({ autodraft_start_at: '2026-12-29T04:29:00Z' }); // 11:30 PM Eastern
        await t.setNow('2026-12-29T04:30:00Z');
        await job();
        const d = await draft();
        expect(+d.turn_ends_at).toBeCloseTo(Date.parse('2026-12-29T04:30:00Z') + d.seconds * 1000, -4);
    });

    it('a pause keeps the time left, and a long one shortens the turns so it still ends on time', async () => {
        await job();
        await at(1);
        await call(host, 'live_draft_pause', league.id, true);
        expect((await draft()).paused_ms).toBeCloseTo(2 * HOUR, -4);
        await at(24 * 5);
        await call(host, 'live_draft_pause', league.id, false);
        const d = await draft();
        expect(d.seconds).toBeLessThan(5500);
        expect(d.seconds).toBeGreaterThan(4500);
    });

    it('goes on by itself after the site was closed, and tells whoever is up the new time', async () => {
        const admin = await addPlayer(t.db, 'Admin', { admin: true });
        await job();
        await say();
        await at(1.55);
        await say(); // the halfway reminder
        await call(admin, 'set_site_closed', true);
        expect((await draft()).paused_ms).not.toBeNull();
        expect(await say()).toBeNull();
        await at(5);
        await call(admin, 'set_site_closed', false);
        await job();
        const d = await draft();
        expect(d).toMatchObject({ n: 0, paused_ms: null, auto_paused: false });
        expect(+d.turn_ends_at - Date.parse(START) - 5 * HOUR).toBeCloseTo(d.seconds * 1000, -4);
        await at(6.6);
        expect(await say()).toMatchObject({ kind: 'reminder', n: 0 });
        // A pause by the host stays.
        await call(host, 'live_draft_pause', league.id, true);
        await job();
        expect((await draft()).paused_ms).not.toBeNull();
    });

    it('only the host changes how it runs, and only before it starts', async () => {
        await expect(call(teams[1].player, 'slow_draft_settings', league.id, false)).rejects.toThrow(/Only the league host/);
        const view = await call(host, 'slow_draft_settings', league.id, false);
        expect(view).toMatchObject({ slow: false });
        await call(host, 'slow_draft_settings', league.id, true);
        await job();
        await expect(call(host, 'slow_draft_settings', league.id, true)).rejects.toThrow(/already started/);
    });

    it('a canceled one starts over, and can become an ordinary live draft', async () => {
        await job();
        await say();
        for (let n = 0; n < 5; n++) await call(host, 'live_draft_pick', league.id, n, 10 + n);
        await say();
        await call(host, 'live_draft_pause', league.id, true);
        await call(host, 'live_draft_cancel', league.id, 5);
        await job();
        expect(await draft()).toMatchObject({ phase: 'lobby', slow: false, finish_by: null, told_n: null });
        expect(await say()).toBeNull();
        // Starting again is news, not a pick taken back.
        await call(host, 'live_draft_start', league.id);
        expect(await say()).toMatchObject({ kind: 'turn', n: 0, started: true, undone: false, picks: [] });
        await call(host, 'live_draft_pause', league.id, true);
        await call(host, 'live_draft_cancel', league.id, 0);
        expect(await call(host, 'slow_draft_settings', league.id, false)).toMatchObject({ slow: false, seconds: 60 });
        expect(await call(host, 'live_draft_start', league.id)).toMatchObject({ slow: false, seconds: 60 });
    });

    it('an ordinary live draft is unchanged', async () => {
        await setUp({ slow_draft: false });
        await job();
        expect(await draft()).toBeUndefined();
        const view = await call(host, 'live_draft_start', league.id);
        expect(view).toMatchObject({ seconds: 60, slow: false, finish_by: null });
        await expect(call(host, 'live_draft_settings', league.id, null, null, 5000)).rejects.toThrow();
    });
});

describe('what the bot says', () => {
    it('mentions each turn once, with the picks since the last one', async () => {
        await job();
        const first = await say();
        expect(first).toMatchObject({ kind: 'turn', n: 0, total: 80, started: true, picks: [], channel_id: 'chan' });
        expect(first.up.discord_id).toBeTruthy();
        expect(await say()).toBeNull();
        await call(host, 'live_draft_pick', league.id, 0, 10);
        await call(host, 'live_draft_pick', league.id, 1, 11);
        const second = await say();
        expect(second).toMatchObject({ kind: 'turn', n: 2, started: false, undone: false });
        expect(second.picks).toHaveLength(2);
    });

    it('says when someone has two picks in a row', async () => {
        await job();
        for (let n = 0; n < 3; n++) await call(host, 'live_draft_pick', league.id, n, 10 + n);
        expect((await say()).again).toBe(true);
    });

    it('waits for both picks when someone has two in a row, then says them together', async () => {
        await job();
        await say();
        for (let n = 0; n < 3; n++) await call(host, 'live_draft_pick', league.id, n, 10 + n);
        await say();
        await call(host, 'live_draft_pick', league.id, 3, 13);
        expect(await say()).toBeNull();
        // Still reminded about the second one, and the first isn't lost.
        await t.setNow(new Date(Date.parse((await draft()).turn_ends_at) - 0.5 * HOUR).toISOString());
        expect(await say()).toMatchObject({ kind: 'reminder', n: 4 });
        expect(await say()).toBeNull();
        await call(host, 'live_draft_pick', league.id, 4, 14);
        const both = await say();
        expect(both).toMatchObject({ kind: 'turn', n: 5, again: false });
        expect(both.picks).toHaveLength(2);
        expect(both.picks[0].by).toEqual(both.picks[1].by);
        expect(both.up).not.toEqual(both.picks[1].by);
    });

    it('doesn’t wait after a pick the site made, or after an undo', async () => {
        await job();
        await say();
        for (let n = 0; n < 3; n++) await call(host, 'live_draft_pick', league.id, n, 10 + n);
        await say();
        await t.setNow(new Date(Date.parse((await draft()).auto_at) + 11_000).toISOString());
        await job();
        const missed = await say();
        expect(missed).toMatchObject({ n: 4, picks: [{ timed_out: true }] });
        expect(missed.up).toEqual(missed.picks[0].by);
        await call(host, 'live_draft_pick', league.id, 4, 14);
        await say();
        await call(host, 'live_draft_undo', league.id, 5);
        await call(host, 'live_draft_pause', league.id, false);
        expect(await say()).toMatchObject({ n: 4, undone: true });
    });

    it('says the last two picks with the end of the draft', async () => {
        await setUp({ roster_size: 5 });
        await job();
        for (let n = 0; n < 19; n++) await call(host, 'live_draft_pick', league.id, n, 10 + n);
        await say();
        await call(host, 'live_draft_pick', league.id, 19, 30);
        expect(await say()).toMatchObject({ kind: 'done', n: 20 });
    });

    it('reminds once, halfway through the turn', async () => {
        await job();
        await say();
        await at(1.4);
        expect(await say()).toBeNull();
        await at(1.55);
        expect(await say()).toMatchObject({ kind: 'reminder', picks: [] });
        expect(await say()).toBeNull();
    });

    it('tags people at night too, because players are in different time zones', async () => {
        await setUp({ autodraft_start_at: '2026-12-29T04:29:00Z' });
        await t.setNow('2026-12-29T04:30:00Z');
        await job();
        await say();
        await t.setNow('2026-12-29T05:30:00Z'); // 12:30 AM Eastern
        await call(host, 'live_draft_pick', league.id, 0, 10);
        expect(await say()).toMatchObject({ kind: 'turn', n: 1 });
    });

    it('skips teams on autopick, says who ran out of time, and says when it’s over', async () => {
        await setUp({ roster_size: 5, draft_order: 'fixed' });
        await job();
        const order = (await draft()).team_ids.map(Number);
        const team = (id: number) => teams.find((x) => x.id === id);
        await say();
        await call(team(order[1]).player, 'live_draft_set_autopick', league.id, true);
        await t.setNow(new Date(Date.parse((await draft()).auto_at) + 11_000).toISOString());
        await job();
        const m = await say();
        expect(m.n).toBe(2);
        expect(m.picks.map((p: any) => p.timed_out)).toEqual([true, false]);
        for (const id of order) await call(team(id).player, 'live_draft_set_autopick', league.id, true);
        await t.setNow(new Date(Date.parse((await draft()).auto_at) + 11_000).toISOString());
        await job();
        expect(await say()).toMatchObject({ kind: 'done', n: 20 });
        expect(await say()).toBeNull();
    });

    it('says it again after an undo, and later if Discord refused it', async () => {
        await job();
        await say();
        await call(host, 'live_draft_pick', league.id, 0, 10);
        const refused = await say();
        await t.value('select slow_draft_not_said($1, $2)', [league.id, JSON.stringify(refused)]);
        expect(await say()).toBeNull();
        await at(0.1);
        expect(await say()).toMatchObject({ n: 1, picks: [{ timed_out: false }] });
        await call(host, 'live_draft_undo', league.id, 1);
        expect(await say()).toBeNull(); // paused until the host resumes
        await call(host, 'live_draft_pause', league.id, false);
        expect(await say()).toMatchObject({ n: 0, undone: true, picks: [] });
    });

    it('makes a channel only for the host of a slow draft, and browsers can’t reach any of this', async () => {
        const begin = (who: Person) => t.value('select discord_begin_channel($1, $2, true)', [league.id, who.id]);
        await t.db.query('delete from league_discord where league_id = $1', [league.id]);
        await expect(begin(teams[1].player)).rejects.toThrow(/Only the league host/);
        expect(await begin(host)).toMatchObject({ slow: { seconds: expect.any(Number) }, discord: { status: 'closed', channel_id: null } });
        // It counts toward the day's limit on new channels, like posting a league.
        expect(Number(await t.value('select count(*) from league_discord_channels where league_id = $1', [league.id]))).toBe(1);
        for (const sql of ['select live_draft_begin($1)', 'select slow_draft_next_message($1)', 'select slow_draft_tune($1)', 'select discord_begin_channel($1, null, true)']) {
            await expect(t.as(host, sql, [league.id]), sql).rejects.toThrow(/permission denied/);
        }
    });
});

it('a league copy from before slow drafts still restores, as an ordinary live draft', async () => {
    await setUp({ slow_draft: false });
    await call(host, 'live_draft_start', league.id);
    await t.db.query('select league_backups.take($1)', [league.id]);
    await t.db.query(`update league_backups.copies set data = data #- '{leagues,0,slow_draft}' #- '{live_drafts,0,slow}'`);
    await t.db.query('select league_backups.restore($1)', [league.id]);
    await job();
    expect((await draft())?.slow ?? false).toBe(false);
});

it('says nothing while the bot is switched off', async () => {
    await job();
    await t.db.query('update discord_settings set live_on = false, test_on = false');
    expect(await say()).toBeNull();
    await t.db.query('update discord_settings set live_on = true, test_on = true');
    expect(await say()).toMatchObject({ kind: 'turn' });
});
