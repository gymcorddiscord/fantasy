import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sitsOut } from '../../frontend/src/lib/wheel';
import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person, league: any, a: any, b: any;

const call = async (who: Person, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const spin = (who: Person, n: number) => call(who, 'live_draft_spin', league.id, n);
const pick = (who: Person, n: number, g: number) => call(who, 'live_draft_pick', league.id, n, g);
const spins = async () => (await t.db.query('select * from live_draft_spins where league_id = $1 order by n', [league.id])).rows;
const inSchool = async (school: number, count = 1) => (await t.db.query(`select id from gymnasts where ncaa_team_id = $1 and active and id not in (select gymnast_id from roster_gymnasts where league_id = $2) order by id limit $3`, [school, league.id, count])).rows.map((r: any) => Number(r.id));
const schoolOf = (g: number) => t.value('select ncaa_team_id from gymnasts where id = $1', [g]).then(Number);
const draft = async () => (await t.db.query('select * from live_drafts where league_id = $1', [league.id])).rows[0];

/** Two teams, the host first. */
async function setUp(wheel: string | null, settings = {}, start = true) {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
    league = await addLeague(t.db, host, { draft_style: 'live', draft_order: 'snake', roster_size: 5, up_count: 2, count_score: 1, draft_wheel: wheel, ...settings });
    a = league.host;
    b = await addTeam(t.db, league, await addPlayer(t.db, 'Bo'));
    if (start) await call(host, 'live_draft_start', league.id);
}
/** Runs the clock out for whoever is up. */
async function timeOut() {
    await call(host, 'live_draft_sync', league.id);
    await t.setNow(new Date(Date.parse((await draft()).auto_at) + 11_000).toISOString());
    await t.value('select process_live_drafts()');
}

describe('a school wheel', () => {
    beforeEach(() => setUp('school'));

    it('has to be spun first, by whoever is up, and the pick comes from that school', async () => {
        await expect(pick(host, 0, 10)).rejects.toThrow('Spin the wheel first');
        await expect(spin(b.player, 0)).rejects.toThrow('It\'s not your turn yet');
        await expect(spin(host, 1)).rejects.toThrow(/turn is over/);
        const view = await spin(host, 0);
        expect(view).toMatchObject({ wheel: 'school', n: 0, spin: { n: 0, team: a.id, gymnast: null } });
        expect(view.spin.options).toContain(view.spin.school);
        expect(view.spin.choices).toBe(view.spin.options.length);
        const elsewhere = Number(await t.value('select id from gymnasts where active and ncaa_team_id <> $1 limit 1', [view.spin.school]));
        await expect(pick(host, 0, elsewhere)).rejects.toThrow(/The wheel landed on .+\. Pick someone from there\./);
        const [g] = await inSchool(view.spin.school);
        expect((await pick(host, 0, g)).picks).toEqual([[a.id, g, false]]);
        await expect(pick(b.player, 1, g + 1)).rejects.toThrow('Spin the wheel first');
    });

    it('gives one spin a turn: not a new one for a second tap, or after an undo', async () => {
        const first = (await spin(host, 0)).spin.school;
        const taps = await t.together(Array.from({ length: 5 }, () => ({ who: host, sql: 'select live_draft_spin($1, 0) v', params: [league.id] })));
        for (const x of taps) expect(x.status === 'fulfilled' && x.value.rows[0].v.spin.school).toBe(first);
        await pick(host, 0, (await inSchool(first))[0]);
        await spin(b.player, 1);
        await call(host, 'live_draft_undo', league.id, 1);
        await call(host, 'live_draft_pause', league.id, false);
        expect((await call(host, 'live_draft_sync', league.id)).spin.school).toBe(first);
        expect((await spin(host, 0)).spin.school).toBe(first);
    });

    it('everyone in the room gets the same answer, and the clock waits while it turns', async () => {
        const before = +(await draft()).turn_ends_at;
        const mine = (await spin(host, 0)).spin;
        expect(+(await draft()).turn_ends_at - before).toBe(7000);
        await spin(host, 0);
        expect(+(await draft()).turn_ends_at - before).toBe(7000);
        const theirs = (await call(b.player, 'live_draft_sync', league.id)).spin;
        expect(theirs).toMatchObject({ n: 0, school: mine.school, options: mine.options });
        expect(theirs.ago).toBeGreaterThanOrEqual(mine.ago);
    });

    it('spins by itself when time runs out, and takes the top one on your list from that school', async () => {
        // Everyone in every school, the last ones first.
        const ids = (await t.db.query(`select id from gymnasts where active and injury_status is distinct from 'long_term' order by id desc limit 1000`)).rows.map((r: any) => Number(r.id));
        await call(host, 'save_draft_list', a.id, ids);
        await timeOut();
        const [s] = await spins();
        const [mine] = await roster(t.db, a);
        expect(s.by_site).toBe(true);
        const best = Number(await t.value(`select max(id) from gymnasts where active and ncaa_team_id = $1 and id = any($2)`, [s.ncaa_team_id, ids]));
        expect(mine).toBe(best);
    });

    it('uses your own spin when time runs out after it', async () => {
        const { school } = (await spin(host, 0)).spin;
        await timeOut();
        expect(await schoolOf((await roster(t.db, a))[0])).toBe(school);
        expect((await spins())[0].by_site).toBe(false);
    });

    it('can’t be spun while the draft is paused', async () => {
        await call(host, 'live_draft_pause', league.id, true);
        await expect(spin(host, 0)).rejects.toThrow('The draft is paused');
    });

    it('forgets its spins when the draft is canceled', async () => {
        await spin(host, 0);
        await call(host, 'live_draft_pause', league.id, true);
        await call(host, 'live_draft_cancel', league.id, 0);
        await call(host, 'live_draft_start', league.id);
        expect(await spins()).toEqual([]);
        expect(await call(host, 'live_draft_sync', league.id)).toMatchObject({ wheel: 'school', spin: null });
    });

    it('nobody can read or write spins themselves, or draw one behind the page’s back', async () => {
        await spin(host, 0);
        for (const who of [host, null]) {
            await expect(t.as(who, 'select * from live_draft_spins')).rejects.toThrow(/permission denied/);
            await expect(t.as(who, 'update live_draft_spins set ncaa_team_id = 1')).rejects.toThrow(/permission denied/);
            await expect(t.as(who, 'select live_draft_draw($1, false)', [league.id])).rejects.toThrow(/permission denied/);
            await expect(t.as(who, 'select live_draft_spin_view($1, 0)', [league.id])).rejects.toThrow(/permission denied/);
            await expect(t.as(who, "select wheel_pool_problem('freshmen', 5, 2)")).rejects.toThrow(/permission denied/);
            await expect(t.as(who, 'select * from wheel_gymnasts($1, $2)', [league.id, a.id])).rejects.toThrow(/permission denied/);
        }
        await expect(t.as(null, 'select live_draft_spin($1, 0)', [league.id])).rejects.toThrow(/permission denied/);
        await expect(spin(await addPlayer(t.db, 'Stranger'), 0)).rejects.toThrow();
    });
});

describe('who is on the wheel', () => {
    it('only schools in the draft pool with someone left', async () => {
        const [x, y] = (await t.db.query('select t.id, t.short_name from ncaa_teams t where exists (select 1 from gymnasts g where g.ncaa_team_id = t.id and g.active) order by t.id limit 2')).rows;
        await setUp('school', { pool_limit: `school:${x.short_name}+school:${y.short_name}` });
        const first = (await spin(host, 0)).spin;
        expect([...first.options].sort()).toEqual([Number(x.id), Number(y.id)].sort());
        // Leave nobody at the first school.
        await t.db.query('update gymnasts set active = false where ncaa_team_id = $1', [x.id]);
        try {
            const next = (await spin(host, 0)).spin; // the old spin may have been for the school that's now empty
            expect(next.school).toBe(Number(y.id));
            await pick(host, 0, (await inSchool(Number(y.id)))[0]);
            expect((await spin(b.player, 1)).spin.options).toEqual([Number(y.id)]);
        } finally {
            await t.db.query('update gymnasts set active = true where ncaa_team_id = $1', [x.id]);
        }
    });

    it('not a school you already have, with one gymnast per school', async () => {
        await setUp('school', { pool_limit: 'one_per_school' });
        const { school } = (await spin(host, 0)).spin;
        await pick(host, 0, (await inSchool(school))[0]);
        await pick(b.player, 1, (await inSchool((await spin(b.player, 1)).spin.school))[0]);
        expect((await spin(b.player, 2)).spin.options).toHaveLength((await spins())[1].options.length - 1);
        await pick(b.player, 2, (await inSchool((await spins())[2].ncaa_team_id))[0]);
        expect((await spin(host, 3)).spin.options).not.toContain(school);
    });

    describe('injured gymnasts, and anyone but a freshman without a score', () => {
        let x: any, all: any[], ids: number[];
        /** Everyone at one school sits out, a different reason for each, except the first two: a senior with scores and a freshman without. */
        beforeEach(async () => {
            [x] = (await t.db.query('select t.id, t.short_name from ncaa_teams t where (select count(*) from gymnasts g where g.ncaa_team_id = t.id and g.active) >= 12 order by t.id limit 1')).rows;
            all = (await t.db.query('select * from gymnasts where ncaa_team_id = $1 and active order by id', [x.id])).rows;
            ids = all.map((g) => Number(g.id));
            const none = 'vault_avg = null, bars_avg = null, beam_avg = null, floor_avg = null';
            await t.db.query(`update gymnasts set class_year = 'SR', injury_status = 'healthy' where ncaa_team_id = $1`, [x.id]);
            await t.db.query(`update gymnasts set class_year = 'FR', ${none} where id = $1`, [ids[1]]);
            await t.db.query(`update gymnasts set injury_status = 'short_term' where id = $1`, [ids[2]]);
            await t.db.query(`update gymnasts set injury_status = 'long_term' where id = $1`, [ids[3]]);
            await t.db.query(`update gymnasts set class_year = 'FR', injury_status = 'short_term', ${none} where id = $1`, [ids[4]]);
            await t.db.query(`update gymnasts set class_year = case when id % 2 = 0 then 'R-SO' else 'JR' end, ${none} where id = any ($1)`, [ids.slice(5)]);
        });
        afterEach(async () => {
            for (const g of all)
                await t.db.query('update gymnasts set injury_status = $2, class_year = $3, vault_avg = $4, bars_avg = $5, beam_avg = $6, floor_avg = $7 where id = $1', [g.id, g.injury_status, g.class_year, g.vault_avg, g.bars_avg, g.beam_avg, g.floor_avg]);
        });
        /** A pool the host already had before they got hurt. */
        const small = async (wheel: string, ready: boolean | null = true) => {
            await setUp(wheel, { wheel_ready_only: ready }, false);
            await t.db.query('alter table leagues disable trigger leagues_pool_limit');
            await t.db.query('update leagues set pool_limit = $2, slow_draft = true where id = $1', [league.id, `school:${x.short_name}`]);
            await t.db.query('alter table leagues enable trigger leagues_pool_limit');
            await t.db.query('select live_draft_begin($1)', [league.id]);
        };

        it('aren’t on a gymnast wheel, unless nobody else is left', async () => {
            await small('gymnast');
            const first = (await spin(host, 0)).picks[0][1];
            const second = (await spin(b.player, 1)).picks[1][1];
            expect([first, second].sort((p, q) => p - q)).toEqual(ids.slice(0, 2));
            expect((await spins()).map((s: any) => s.choices)).toEqual([2, 1]);
            expect((await spin(b.player, 2)).spin.choices).toBe(all.length - 2);
        });

        it('can be picked by you when the wheel lands on their school, but the site picks someone else while it can', async () => {
            await small('school');
            await call(host, 'save_draft_list', a.id, [ids[2], ids[6], ids[1], ids[0]]);
            await spin(host, 0);
            await timeOut();
            expect(await roster(t.db, a)).toEqual([ids[1]]);
            await spin(b.player, 1);
            await expect(pick(b.player, 1, ids[1])).rejects.toThrow(/already taken/);
            expect((await pick(b.player, 1, ids[3])).picks[1]).toEqual([b.id, ids[3], false]);
            await spin(b.player, 2);
            expect((await pick(b.player, 2, ids[6])).picks).toHaveLength(3);
            // Only one of them is left who isn't hurt, and the site takes her.
            await spin(host, 3);
            await timeOut();
            expect(await roster(t.db, a)).toContain(ids[0]);
        });

        it('come and go during the draft, and nobody leaves a team', async () => {
            await small('gymnast');
            await spin(host, 0);
            const [mine] = await roster(t.db, a);
            await t.db.query(`update gymnasts set injury_status = 'long_term' where id = $1`, [mine]);
            await t.db.query(`update gymnasts set injury_status = 'healthy' where id = $1`, [ids[2]]);
            await t.db.query('update gymnasts set floor_avg = 9.5 where id = $1', [ids[5]]);
            expect((await spin(b.player, 1)).spin.choices).toBe(3);
            expect(await roster(t.db, a)).toEqual([mine]);
        });

        it('don’t count toward a draft pool that’s big enough for a gymnast wheel', async () => {
            const pool_limit = `school:${x.short_name}`;
            await expect(setUp('gymnast', { pool_limit, wheel_ready_only: true }, false)).rejects.toThrow('That leaves 2 in this draft pool, and 2 teams of 5 need 10.');
            await setUp(null, { pool_limit }, false);
            // At a school you can pick anyone, so nothing is too small for that one.
            expect((await call(host, 'wheel_settings', league.id, 'school')).wheel_ready).toBe(true);
            await expect(call(host, 'wheel_settings', league.id, 'gymnast', true)).rejects.toThrow('That leaves 2 in this draft pool');
            expect((await call(host, 'wheel_settings', league.id, 'gymnast')).wheel_ready).toBe(false);
            await expect(call(host, 'wheel_settings', league.id, 'gymnast', true)).rejects.toThrow('That leaves 2 in this draft pool');
            await call(host, 'wheel_settings', league.id, null);
            expect((await call(host, 'wheel_settings', league.id, 'gymnast')).wheel_ready).toBe(false);
            await setUp('gymnast', { wheel_ready_only: true }, false);
            await expect(call(host, 'update_league_settings', league.id, { pool_limit })).rejects.toThrow('That leaves 2 in this draft pool');
            await expect(call(host, 'update_league_settings', league.id, { pool_limit: 'one_per_school' })).resolves.toBeDefined();
            await t.db.query('alter table leagues disable trigger leagues_pool_limit');
            await t.db.query('update leagues set pool_limit = $2 where id = $1', [league.id, pool_limit]);
            await t.db.query('alter table leagues enable trigger leagues_pool_limit');
            await expect(call(host, 'live_draft_start', league.id)).rejects.toThrow('That leaves 2 in this draft pool');
            await setUp('school', { pool_limit, wheel_ready_only: true });
        });

        it('get a turn a new spin when they’re all that’s left at a school, and others still have someone', async () => {
            await setUp('school', { wheel_ready_only: true, slow_draft: true }, false);
            await t.db.query('select live_draft_begin($1)', [league.id]);
            await t.db.query('insert into live_draft_spins (league_id, n, league_member_id, ncaa_team_id, choices) values ($1, 0, $2, $3, 1)', [league.id, a.id, x.id]);
            expect((await spin(host, 0)).spin.school).toBe(Number(x.id));
            await t.db.query(`update gymnasts set injury_status = 'short_term' where id = any ($1)`, [ids]);
            expect((await spin(host, 0)).spin.school).not.toBe(Number(x.id));
        });

        it('are in when the league doesn’t leave them out, apart from the ones out for the season', async () => {
            await small('gymnast', null);
            expect((await spin(host, 0)).spin.choices).toBe(all.length - 1);
            await small('school', null);
            await spin(host, 0);
            expect((await pick(host, 0, ids[3])).picks).toEqual([[a.id, ids[3], false]]);
        });

        it('are drafted as usual without a wheel', async () => {
            await setUp(null, { pool_limit: `school:${x.short_name}` });
            expect((await pick(host, 0, ids[6])).picks).toEqual([[a.id, ids[6], false]]);
        });

        it('the site leaves out the same people', async () => {
            const { rows } = await t.db.query('select id, class_year as "classYear", injury_status as "injuryStatus", json_build_object(\'vault\', vault_avg, \'bars\', bars_avg, \'beam\', beam_avg, \'floor\', floor_avg) as "eventAverages", wheel_sits_out(g) as out from gymnasts g');
            expect(rows.filter((g: any) => g.out).length).toBeGreaterThan(3);
            for (const g of rows) expect(sitsOut(g), g.id).toBe(g.out);
        });
    });

    it('every school has the same chance', async () => {
        await setUp('school');
        const seen = new Map<number, number>();
        await t.db.query('begin');
        for (let i = 0; i < 1500; i++) {
            await t.db.query('delete from live_draft_spins where league_id = $1', [league.id]);
            const s = Number(await t.value('select (live_draft_draw($1, false)).ncaa_team_id', [league.id]));
            seen.set(s, (seen.get(s) ?? 0) + 1);
        }
        const options = (await spins())[0].options.length;
        await t.db.query('rollback');
        expect(seen.size).toBe(options);
        const even = 1500 / options;
        // Far wider than chance allows, and narrow enough to catch a wheel that follows how many gymnasts a school has.
        for (const count of seen.values()) expect(Math.abs(count - even)).toBeLessThan(6 * Math.sqrt(even));
    });
});

describe('a gymnast wheel', () => {
    beforeEach(() => setUp('gymnast'));

    it('the spin is the pick, all the way to a finished draft', async () => {
        await expect(pick(host, 0, 10)).rejects.toThrow('The wheel picks in this draft. Spin it instead.');
        const order = [a, b, b, a, a, b, b, a, a, b];
        for (let n = 0; n < 10; n++) {
            const v = await spin(order[n].player, n);
            expect(v.n).toBe(n + 1);
            expect(v.spin).toMatchObject({ n, gymnast: v.picks[n][1], team: order[n].id });
        }
        expect((await call(host, 'live_draft_sync', league.id)).phase).toBe('done');
        expect(new Set([...(await roster(t.db, a)), ...(await roster(t.db, b))]).size).toBe(10);
    });

    it('two taps make one pick', async () => {
        const taps = await t.together(Array.from({ length: 4 }, () => ({ who: host, sql: 'select live_draft_spin($1, 0)', params: [league.id] })));
        expect(taps.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
        expect((await draft()).n).toBe(1);
    });

    it('can’t be undone, and spins by itself when time runs out', async () => {
        await timeOut();
        const [s] = await spins();
        expect(await roster(t.db, a)).toEqual([Number(s.gymnast_id)]);
        // The next player gets their whole minute after the wheel stops.
        const d = await draft();
        expect(+d.turn_ends_at - +s.spun_at).toBeGreaterThanOrEqual(67_000);
        expect(Math.abs(+d.auto_at - +d.turn_ends_at)).toBeLessThan(1000);
        await expect(call(host, 'live_draft_undo', league.id, 1)).rejects.toThrow('The wheel picked, so there\'s nothing to undo');
    });
});

describe('choosing a wheel', () => {
    it('is for live drafts, by the host, until the draft starts', async () => {
        await setUp(null, {}, false);
        await expect(call(b.player, 'wheel_settings', league.id, 'school')).rejects.toThrow();
        await expect(call(host, 'wheel_settings', league.id, 'other')).rejects.toThrow();
        expect((await call(host, 'wheel_settings', league.id, 'school')).wheel).toBe('school');
        await t.as(host, `update leagues set draft_wheel = 'gymnast' where id = $1`, [league.id]);
        expect(await t.value('select draft_wheel from leagues where id = $1', [league.id])).toBe('school');
        await call(host, 'live_draft_start', league.id);
        await expect(call(host, 'wheel_settings', league.id, null)).rejects.toThrow('The draft has already started');
        await expect(t.db.query('update leagues set draft_wheel = null where id = $1', [league.id])).rejects.toThrow(/wheel can't change/);
        await expect(addLeague(t.db, host, { draft_style: 'autodraft', draft_wheel: 'school' })).rejects.toThrow(/draft_wheel_check/);
    });

    it('leaves ordinary drafts alone', async () => {
        await setUp(null);
        await expect(spin(host, 0)).rejects.toThrow('This draft doesn\'t have a wheel');
        const v = await pick(host, 0, 10);
        expect(v).toMatchObject({ wheel: null, spin: null, picks: [[a.id, 10, false]] });
    });

    it('people with the spec link see the wheel too', async () => {
        await setUp('school');
        const code = await call(host, 'set_draft_watch_link', league.id, true);
        const { school } = (await spin(host, 0)).spin;
        const seen = await call(await addPlayer(t.db, 'Fan'), 'draft_watch', code, null, null);
        expect(seen).toMatchObject({ wheel: 'school', spin: { n: 0, school } });
        // Nothing that says who's on autopick.
        expect(Object.keys(seen.spin).sort()).toEqual(['ago', 'choices', 'gymnast', 'hold', 'luck', 'n', 'options', 'ring', 'school', 'team']);
    });
});

it('a new wheel starts with Division I and without them, and the host can change both until the start', async () => {
    await setUp(null, {}, false);
    const now = async () => (await t.db.query('select draft_wheel, wheel_ready_only, pool_limit from leagues where id = $1', [league.id])).rows[0];
    expect(await call(host, 'wheel_settings', league.id, 'school')).toMatchObject({ wheel: 'school', wheel_ready: true });
    expect(await now()).toEqual({ draft_wheel: 'school', wheel_ready_only: true, pool_limit: 'division:I' });
    await call(host, 'wheel_settings', league.id, 'school', false);
    await call(host, 'update_league_settings', league.id, { pool_limit: '' });
    // Another wheel keeps what the host chose.
    await call(host, 'wheel_settings', league.id, 'gymnast');
    expect(await now()).toEqual({ draft_wheel: 'gymnast', wheel_ready_only: false, pool_limit: null });
    expect((await t.db.query(`select changes from league_transactions where league_id = $1 and kind = 'rules' order by id`, [league.id])).rows.flatMap((r: any) => r.changes.map((c: any) => c.what))).toContain('wheel_ready_only');
    await expect(call(b.player, 'wheel_settings', league.id, 'gymnast', true)).rejects.toThrow();
    await call(host, 'wheel_settings', league.id, null);
    expect(await now()).toMatchObject({ draft_wheel: null, wheel_ready_only: null });
    await call(host, 'update_league_settings', league.id, { pool_limit: 'freshmen' });
    await call(host, 'wheel_settings', league.id, 'school');
    expect(await now()).toMatchObject({ pool_limit: 'freshmen' });
    // Where there's no room for it, a new wheel starts without what doesn't fit.
    await call(host, 'wheel_settings', league.id, null);
    await call(host, 'update_league_settings', league.id, { pool_limit: '', roster_size: 48 });
    await call(host, 'wheel_settings', league.id, 'school');
    expect(await now()).toEqual({ draft_wheel: 'school', wheel_ready_only: true, pool_limit: null });
    await call(host, 'update_league_settings', league.id, { roster_size: 5 });
    await call(host, 'live_draft_start', league.id);
    await expect(call(host, 'wheel_settings', league.id, 'school', false)).rejects.toThrow('already started');
});

it('in a slow draft the message says what they spun', async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    await t.db.query(`update discord_settings set live_on = true, test_on = true, live_channel_id = '300'`);
    await setUp('school', { slow_draft: true, roster_size: 20, autodraft_start_at: '2026-12-28T16:59:00Z' });
    await t.db.query(`insert into league_discord (league_id, status, channel_id) values ($1, 'closed', 'chan')`, [league.id]);
    await t.value('select slow_draft_next_message($1)', [league.id]);
    const { school } = (await spin(host, 0)).spin;
    await pick(host, 0, (await inSchool(school))[0]);
    const m = (await t.value('select slow_draft_next_message($1)', [league.id])) as any;
    expect(m.wheel).toBe('school');
    expect(m.picks[0].spun).toBe(await t.value('select short_name from ncaa_teams where id = $1', [school]));
    expect(m.picks[0].school).toBe(m.picks[0].spun);
});

it('a league comes back from a copy after someone who spun has deleted their account', async () => {
    await setUp('gymnast');
    await spin(host, 0);
    await spin(b.player, 1);
    await t.db.query('select league_backups.take()');
    await t.db.query('delete from auth.users where id = $1', [b.player.id]);
    await t.db.query('select league_backups.restore($1)', [league.id]);
    expect((await spins()).map((s: any) => Number(s.league_member_id))).toEqual([a.id]);
});

it('a small draft pool is worked out once, not for every gymnast', async () => {
    await setUp('school', { pool_limit: 'freshmen' });
    const plan = (await t.db.query("select pg_get_functiondef('public.wheel_gymnasts(bigint,bigint)'::regprocedure) d")).rows[0].d;
    expect(plan).toContain('pool_gymnasts((select');
});
