import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { held } from '../../frontend/src/lib/wheel';
import { addGymnasts, addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person, bo: Person, league: any, a: any, b: any;

const OPEN = '2027-01-11T17:00:00Z'; // the Monday after Week 1 locks. Waivers run Wednesday night.
const call = async (who: Person | null, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
/** The spin makes the trade: for the trade list, or with a reason for the league host. 0 drops nobody. */
const spin = (who: Person, team: any, drop = 0, why: string | null = null) => call(who, 'spin_for_trade', team.id, null, drop, why !== null, why);
const press = (who: Person, team: any, drop = 0) => call(who, 'trade_spin_hold', team.id, drop);
const letGo = (who: Person, team: any, hold: number | null) => call(who, 'spin_for_trade', team.id, hold, 0);
const presses = async () => (await t.db.query('select * from trade_spin_holds where league_id = $1', [league.id])).rows;
const pressed = (ago: string) => t.db.query(`update trade_spin_holds set pressed_at = clock_timestamp() - $2::interval where league_id = $1`, [league.id, ago]);
const at = (ring: number[], i: number) => ring[((i % ring.length) + ring.length) % ring.length];
const mine = (who: Person, team: any) => call(who, 'my_trade_spin', team.id);
const settings = (patch: object, who = host) => call(who, 'update_league_settings', league.id, JSON.stringify(patch));
const claim = (team: any, add: number, drop: number | null = null, rank = 1) =>
    t.as(team.player, `insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank, status) values ($1, $2, $3, $4, $5, 'pending') returning id`, [league.id, team.id, add, drop, rank]);
const ask = (team: any, adds: number[], drops: number[] = []) => call(team.player, 'request_trade', league.id, drops, adds, 'Because');
const review = (id: unknown, yes = true) => call(host, 'review_trade_request', id, yes, null);
const asked = async (team: any) => (await t.db.query('select id::int, status, add_ids[1]::int as add, drop_ids[1]::int as drop, result_note as note from trade_requests where league_member_id = $1 order by id', [team.id])).rows;
const claims = async (team: any) => (await t.db.query('select add_gymnast_id::int as add, status, result_note as note from waiver_claims where league_member_id = $1 order by rank, id', [team.id])).rows;
const spins = async () => (await t.db.query('select * from trade_spins where league_id = $1 order by id', [league.id])).rows;
const elsewhere = async (school: number) => Number(await t.value('select id from gymnasts where ncaa_team_id <> $1 and active and id not in (select gymnast_id from roster_gymnasts where league_id = $2) order by id limit 1', [school, league.id]));
/** Waivers run on their own Wednesday night. */
async function wednesday(day = '2027-01-14') {
    await t.setNow(`${day}T05:00:30Z`);
    await t.value('select process_due_waivers()');
}

async function setUp(patch: object = {}) {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
    bo = await addPlayer(t.db, 'Bo');
    league = await addLeague(t.db, host, { draft_style: 'previously_drafted', trade_wheel: 'gymnast', ...patch });
    a = { ...league.host, player: host };
    b = await addTeam(t.db, league, bo);
    const ids = (await t.db.query('select id from gymnasts where active order by id limit 6')).rows.map((r: any) => Number(r.id));
    if (!('draft_wheel' in patch)) {
        await addGymnasts(t.db, a, ids.slice(0, 3));
        await addGymnasts(t.db, b, ids.slice(3));
    }
    await t.setNow(OPEN);
}

describe('a spin', () => {
    beforeEach(() => setUp());

    it('has to come before adding anyone', async () => {
        const any = await elsewhere(0);
        await expect(claim(b, any)).rejects.toThrow('In this league, you spin the wheel to add a gymnast');
        const s = await spin(bo, b);
        expect(s).toMatchObject({ team: b.id, used: false, state: 'waiting', ask: false, drop: null });
        expect(s.ring).toContain(s.gymnast);
        for (const g of [any, s.gymnast]) await expect(claim(b, g)).rejects.toThrow('In this league, you spin the wheel');
    });

    it('gives one spin until waivers run, however often you tap, even at the same moment', async () => {
        const taps = await t.together(Array.from({ length: 5 }, () => ({ who: bo, sql: 'select spin_for_trade($1, null, 0) v', params: [b.id] })));
        expect(new Set(taps.map((x) => x.status === 'fulfilled' && x.value.rows[0].v.id)).size).toBe(1);
        expect(await spins()).toHaveLength(1);
        const first = await mine(bo, b);
        await t.setNow('2027-01-13T17:00:00Z');
        expect((await spin(bo, b)).id).toBe(first.id);
        await wednesday();
        expect(await mine(bo, b)).toBeNull();
        expect((await spin(bo, b)).id).not.toBe(first.id);
    });

    it('gets you one gymnast', async () => {
        const s = await spin(bo, b);
        await wednesday();
        expect(await claims(b)).toEqual([{ add: s.gymnast, status: 'won', note: 'Round 1' }]);
        expect(await roster(t.db, b)).toHaveLength(4);
        expect((await spins())[0]).toMatchObject({ used_at: expect.anything(), ended_at: expect.anything() });
    });

    it('can’t be spun for someone else, before trades open, or by someone outside', async () => {
        await expect(spin(host, b)).rejects.toThrow('That isn\'t your team');
        await expect(spin(await addPlayer(t.db, 'Outsider'), b)).rejects.toThrow('That isn\'t your team');
        await expect(call(null, 'spin_for_trade', b.id)).rejects.toThrow(/permission denied/);
        await t.setNow('2027-01-07T17:00:00Z');
        await expect(spin(bo, b)).rejects.toThrow('You can\'t spin until trades open');
    });

    it('keeps spins private', async () => {
        await spin(bo, b);
        expect(await mine(host, b)).toBeNull();
        await expect(t.as(host, 'select * from trade_spins')).rejects.toThrow(/permission denied/);
        await expect(t.as(bo, 'delete from trade_spins')).rejects.toThrow(/permission denied/);
        await expect(t.as(bo, 'select * from trade_spin_holds')).rejects.toThrow(/permission denied/);
        for (const fn of [`trade_spin_state(null::trade_spins)`, `use_trade_spin(${league.id}, ${b.id}, 1, null)`, `trade_spin_now(${b.id}, 'gymnast')`])
            await expect(t.as(bo, `select ${fn}`)).rejects.toThrow(/permission denied/);
    });

    it('switching the setting off and on, or the kind and back, gives no new spin', async () => {
        const s = await spin(bo, b);
        await settings({ trade_wheel: '' });
        await settings({ trade_wheel: 'gymnast' });
        expect((await spin(bo, b)).id).toBe(s.id);
        await settings({ trade_wheel: 'school' });
        await expect(spin(bo, b)).rejects.toThrow('This league doesn\'t spin');
        await settings({ trade_wheel: 'gymnast' });
        expect((await spin(bo, b)).id).toBe(s.id);
    });

    it('gives no new spin when the host changes the waiver day', async () => {
        const s = await spin(bo, b);
        await settings({ waiver_process_day: 'thu_2359' });
        await t.setNow('2027-01-14T17:00:00Z');
        const later = await spin(bo, b);
        expect(later.id).toBe(s.id);
        expect(new Date(later.until).toISOString()).toBe('2027-01-15T04:59:00.000Z');
    });

    it('tells nobody else what a team spun, not even in an error', async () => {
        const s = await spin(bo, b);
        const g = await elsewhere(s.school);
        for (const who of [host, await addPlayer(t.db, 'Outsider')])
            await expect(claim({ ...b, player: who }, g)).rejects.toThrow('You can only file claims for your own team');
    });

    it('still counts as used when waivers run late', async () => {
        await t.db.query('update leagues set manual_injury_trades = true, any_reason_swaps = true where id = $1', [league.id]);
        const s = await spin(bo, b);
        await t.setNow('2027-01-14T12:00:00Z');
        expect((await spin(bo, b)).id).toBe(s.id);
        await t.value('select process_due_waivers()');
        expect(await roster(t.db, b)).toHaveLength(4);
    });

    it('doesn’t get stuck when a trade is changed while waivers run, or the team taps Spin again', async () => {
        await t.db.query('update leagues set manual_injury_trades = true, any_reason_swaps = true where id = $1', [league.id]);
        for (let i = 0; i < 6; i++) {
            const s = await spin(bo, b);
            const id = await t.value(`select id from waiver_claims where league_member_id = $1 and status = 'pending'`, [b.id]);
            const size = (await roster(t.db, b)).length;
            const done = await t.together([
                { who: host, sql: 'select process_waivers_now($1, gen_random_uuid())', params: [league.id] },
                { who: bo, sql: 'update waiver_claims set rank = 2 where id = $1', params: [id] },
                { who: bo, sql: 'select spin_for_trade($1, null, 0)', params: [b.id] }
            ]);
            expect(done.map((d: any) => d.reason?.code)).not.toContain('40P01');
            expect((await roster(t.db, b)).length).toBe(size + 1);
            await t.db.query('update trade_spins set ended_at = now() where league_id = $1', [league.id]);
            await t.db.query('delete from roster_gymnasts where league_member_id = $1 and gymnast_id = $2', [b.id, s.gymnast]);
        }
    });

    it('gives a host no extra spins for running waivers early', async () => {
        const s = await spin(host, a);
        await call(host, 'process_waivers_now', league.id, '00000000-0000-4000-8000-000000000001');
        expect(await roster(t.db, a)).toHaveLength(4);
        expect(await spin(host, a)).toMatchObject({ id: s.id, used: true });
        await wednesday();
        expect((await spin(host, a)).id).not.toBe(s.id);
    });

    it('lets the host still move anyone', async () => {
        const g = await elsewhere(0);
        await call(host, 'commissioner_roster_move', league.id, JSON.stringify([{ gymnast_id: g, from_member_id: null, to_member_id: b.id }]), 'By hand');
        expect(await roster(t.db, b)).toContain(g);
    });

    it('comes back with a league copy, also after someone deleted their account', async () => {
        await spin(host, a);
        await spin(bo, b);
        await t.db.query('select league_backups.take()');
        await t.db.query('delete from auth.users where id = $1', [bo.id]);
        await t.db.query('select league_backups.restore($1)', [league.id]);
        expect((await spins()).map((s: any) => Number(s.league_member_id))).toEqual([a.id]);
    });
});

describe('a gymnast wheel', () => {
    beforeEach(() => setUp({ trade_wheel: 'gymnast' }));

    it('only lets you add her, and two teams don’t get the same one', async () => {
        const [x, y] = [await spin(host, a), await spin(bo, b)];
        expect(x.options).toEqual([]);
        expect(x.gymnast).not.toBe(y.gymnast);
        await wednesday();
        expect(await roster(t.db, b)).toContain(Number(y.gymnast));
    });

    it('gives another spin only if she’s gone', async () => {
        const s = await spin(bo, b);
        await addGymnasts(t.db, a, [s.gymnast]);
        expect((await spin(bo, b)).gymnast).not.toBe(s.gymnast);
    });

    it('gives no new spin for picking her up in another league', async () => {
        await setUp({ trade_wheel: 'gymnast', pool_limit: 'leftovers' });
        const s = await spin(bo, b);
        const other = await addLeague(t.db, bo, { draft_style: 'previously_drafted' });
        await addGymnasts(t.db, { ...other.host }, [s.gymnast]);
        expect((await spin(bo, b)).id).toBe(s.id);
    });

    it('leaves out anyone who’s out for the season', async () => {
        const keep = await elsewhere(0);
        await t.db.query('create temp table was as select id, injury_status from gymnasts');
        await t.db.query(`update gymnasts set injury_status = 'long_term' where id <> $1`, [keep]);
        const s = await spin(bo, b);
        await t.db.query('update gymnasts g set injury_status = was.injury_status from was where was.id = g.id');
        expect(Number(s.gymnast)).toBe(keep);
        expect(s.choices).toBe(1);
    });

    it('leaves out anyone injured or who sat out last season, while others are left', async () => {
        const keep = await elsewhere(0);
        await t.db.query('create temp table hurt as select id, injury_status from gymnasts');
        await t.db.query(`update gymnasts set injury_status = 'short_term' where id <> $1`, [keep]);
        await t.db.query(`update gymnasts set injury_status = 'healthy', class_year = 'FR' where id = $1`, [keep]);
        const s = await spin(bo, b);
        await t.db.query('update gymnasts g set injury_status = hurt.injury_status from hurt where hurt.id = g.id');
        expect(Number(s.gymnast)).toBe(keep);
        expect(s.choices).toBe(1);
    });
});

describe('you keep who you spin', () => {
    const team = async (x: any) => (await roster(t.db, x)).map(Number);
    /** Bo's team is full, so someone has to go. */
    async function full(patch: object = {}) {
        await setUp({ roster_size: 5, ...patch });
        for (let i = 0; i < 2; i++) await addGymnasts(t.db, b, [await elsewhere(0)]);
        return team(b);
    }

    it('says who goes before the spin, and that\u2019s the trade', async () => {
        const [x, y] = await full();
        await expect(call(bo, 'spin_for_trade', b.id)).rejects.toThrow('Refresh the page');
        for (const go of [spin, press]) {
            await expect(go(bo, b)).rejects.toThrow('Your team is full, so pick who you\'d drop first');
            await expect(go(bo, b, (await team(a))[0])).rejects.toThrow('You can only drop a gymnast on your roster');
        }
        expect(await presses()).toEqual([]);
        const s = await spin(bo, b, x);
        expect(s).toMatchObject({ drop: x, state: 'waiting' });
        // A second try with someone else changes nothing.
        expect(await spin(bo, b, y)).toMatchObject({ id: s.id, drop: x });
        expect(await claims(b)).toEqual([{ add: s.gymnast, status: 'pending', note: null }]);
        await wednesday();
        expect((await team(b)).sort()).toEqual([...(await team(b)).filter((g) => g !== s.gymnast), s.gymnast].sort());
        expect(await team(b)).not.toContain(x);
        expect(await team(b)).toHaveLength(5);
        expect((await spin(bo, b, y)).id).not.toBe(s.id);
    });

    it('never says who came up when something goes wrong after the wheel picked', async () => {
        const [x] = await full({ manual_injury_trades: true, any_reason_swaps: true });
        const asks = (why: string) => call(bo, 'spin_for_trade', b.id, 500, x, true, why);
        await call(bo, 'trade_spin_hold', b.id, x, true, 'Injured');
        await expect(asks('x'.repeat(2001))).rejects.toThrow('Use up to 2,000 characters');
        // Whatever else could fail from there on says nothing either, and it isn't a free try.
        await t.db.query(`alter table trade_requests add constraint scratch check (reason <> 'Breaks')`);
        const said = await asks('Breaks').then(() => null, (e: any) => e);
        await t.db.query('alter table trade_requests drop constraint scratch');
        expect(said.message).toMatch(/^That didn't work, and nothing was changed/);
        expect(said.detail).toBeUndefined();
        expect(await spins()).toEqual([]);
        expect(await asked(b)).toEqual([]);
        expect(await presses()).toHaveLength(1);
    });

    it('can\u2019t be taken back or changed, but the list can still be put in order', async () => {
        const [x, y] = await full();
        await spin(bo, b, x);
        const id = await t.value('select id from waiver_claims where league_member_id = $1', [b.id]);
        const change = (set: string) => t.as(bo, `update waiver_claims set ${set} where id = ${id}`);
        await expect(t.as(bo, 'delete from waiver_claims where id = $1', [id])).rejects.toThrow('You have to keep who you spin');
        await expect(change(`status = 'cancelled'`)).rejects.toThrow('You have to keep who you spin');
        await expect(change(`drop_gymnast_id = ${y}`)).rejects.toThrow('You have to keep who you spin');
        await expect(change('drop_gymnast_id = null')).rejects.toThrow('You have to keep who you spin');
        await change('rank = 4');
        await call(bo, 'order_trade_list', b.id, [id]);
        expect((await claims(b))[0].status).toBe('pending');
        // Without the wheel it's a normal trade again.
        await settings({ trade_wheel: '' });
        await t.as(bo, 'delete from waiver_claims where id = $1', [id]);
        expect(await claims(b)).toEqual([]);
    });

    it('can\u2019t be taken back from the host either, and a no means the team waits', async () => {
        const [x, y] = await full({ manual_injury_trades: true, any_reason_swaps: true });
        const s = await spin(bo, b, x, 'Injured');
        const [req] = await asked(b);
        expect(req).toMatchObject({ add: s.gymnast, drop: x, status: 'pending' });
        await expect(call(bo, 'cancel_trade_request', req.id)).rejects.toThrow('Only your league host can say no now');
        // One spin for both kinds.
        expect((await spin(bo, b, y)).id).toBe(s.id);
        expect(await claims(b)).toEqual([]);
        expect(await review(req.id, false)).toBe('declined');
        expect(await mine(bo, b)).toMatchObject({ id: s.id, state: 'no' });
        expect((await spin(bo, b, y)).id).toBe(s.id);
        expect((await team(b)).sort()).toEqual([x, y, ...(await team(b)).filter((g) => g !== x && g !== y)].sort());
        await wednesday();
        expect((await spin(bo, b, y)).id).not.toBe(s.id);
    });

    it('if the host moves her first, the team spins again and the old trade is gone', async () => {
        await setUp({ manual_injury_trades: true, any_reason_swaps: true });
        for (const why of [null, 'Injured']) {
            const s = await spin(bo, b, 0, why);
            await addGymnasts(t.db, a, [s.gymnast]);
            expect(await mine(bo, b)).toMatchObject({ state: 'gone' });
            const next = await spin(bo, b, 0, why);
            expect(next.id).not.toBe(s.id);
            expect(next.state).toBe('waiting');
            await t.db.query('update trade_spins set ended_at = now() where id = $1', [next.id]);
        }
        expect((await claims(b)).map((c: any) => c.status)).toEqual(['invalid', 'pending']);
        expect((await asked(b)).map((c: any) => c.status)).toEqual(['failed', 'pending']);
    });

    it('a yes to last week\u2019s request leaves this week\u2019s trade alone', async () => {
        const [x, y] = await full({ manual_injury_trades: true, any_reason_swaps: true });
        const s = await spin(bo, b, x, 'Injured');
        const [req] = await asked(b);
        await wednesday();
        await expect(spin(bo, b, x)).rejects.toThrow('Pick someone else to drop');
        const next = await spin(bo, b, y);
        expect(next.ring).not.toContain(s.gymnast);
        expect(await review(req.id)).toBe('approved');
        expect(await mine(bo, b)).toMatchObject({ id: next.id, state: 'waiting' });
        await wednesday('2027-01-21');
        expect(await team(b)).toEqual(expect.arrayContaining([s.gymnast, next.gymnast]));
        expect(await team(b)).toHaveLength(5);
    });

    it('partners can\u2019t swap away who\u2019s about to go, and hear nothing about the spin', async () => {
        await setUp({ format: 'duel' });
        await t.db.query(`select set_config('gymcord.groups', 'on', false)`);
        await t.db.query('update league_members set group_no = 1 where league_id = $1', [league.id]);
        await t.db.query(`select set_config('gymcord.groups', '', false)`);
        await t.db.query(`update roster_gymnasts set created_at = '2026-12-28' where league_id = $1`, [league.id]);
        const [x, y] = await team(b);
        const [theirs] = await team(a);
        const problem = (give: number) => t.value('select partner_swap_problem($1, $2, $3, $4)', [b.id, a.id, give, theirs]);
        expect(await problem(x)).toBeNull();
        await spin(bo, b, x);
        expect(await problem(x)).toMatch(/^\S+ \S+ can't be swapped right now$/);
        expect(await problem(y)).toBeNull();
    });
});

describe('an injured gymnast before Week 1 locks', () => {
    async function early(patch: object = {}) {
        await setUp({ draft_style: 'live', draft_wheel: 'gymnast', trade_wheel: null, manual_injury_trades: true, roster_size: 5, ...patch });
        const ids = (await t.db.query(`select id::int from gymnasts where active and injury_status = 'healthy' order by id limit 5`)).rows.map((r: any) => r.id);
        await t.db.query(`select set_config('gymcord.live_draft', 'on', false)`);
        await addGymnasts(t.db, b, ids);
        await t.db.query(`select set_config('gymcord.live_draft', '', false)`);
        await t.db.query('update leagues set autodraft_completed_at = now() where id = $1', [league.id]);
        await t.db.query(`update gymnasts set injury_status = 'long_term' where id = $1`, [ids[0]]);
        await t.setNow('2027-01-02T17:00:00Z');
        return ids;
    }

    it('can be replaced with a spin, and the season starts with a new one', async () => {
        const [hurt, healthy] = await early();
        await expect(spin(bo, b, hurt)).rejects.toThrow('You can\'t spin until trades open');
        await expect(spin(bo, b, healthy, 'Just because')).rejects.toThrow('isn\'t marked injured');
        const s = await spin(bo, b, hurt, 'Achilles');
        expect(s).toMatchObject({ early: true, state: 'waiting', drop: hurt });
        expect(new Date(s.until).toISOString()).toBe('2027-01-08T14:00:00.000Z');
        const [req] = await asked(b);
        expect(await review(req.id)).toBe('approved');
        expect(await mine(bo, b)).toMatchObject({ state: 'used' });
        expect((await roster(t.db, b)).map(Number)).toContain(s.gymnast);
        await t.setNow(OPEN);
        expect(await mine(bo, b)).toBeNull();
        expect((await spin(bo, b, healthy)).id).not.toBe(s.id);
        await t.db.query(`update gymnasts set injury_status = 'healthy' where id = $1`, [hurt]);
    });

    it('a host who answers after the lock doesn\u2019t undo the new trade', async () => {
        const [hurt, healthy] = await early();
        const s = await spin(bo, b, hurt, 'Achilles');
        const [req] = await asked(b);
        await t.setNow(OPEN);
        const next = await spin(bo, b, healthy);
        expect(next.ring).not.toContain(s.gymnast);
        expect(await review(req.id)).toBe('approved');
        expect(await claims(b)).toEqual([{ add: next.gymnast, status: 'pending', note: null }]);
        await t.db.query(`update gymnasts set injury_status = 'healthy' where id = $1`, [hurt]);
    });

    it('not in a league without injury trades, or before the draft is done', async () => {
        const [hurt] = await early({ manual_injury_trades: false });
        await expect(spin(bo, b, hurt, 'Achilles')).rejects.toThrow('waiver claims');
        await t.db.query(`update gymnasts set injury_status = 'healthy' where id = $1`, [hurt]);
    });
});

describe('trade requests', () => {
    beforeEach(() => setUp({ trade_mode: 'no_trades' }));

    it('use the spin when the host approves, one gymnast at a time', async () => {
        await expect(ask(b, [await elsewhere(0)])).rejects.toThrow('In this league, you spin the wheel');
        await expect(spin(bo, b)).rejects.toThrow('You can\'t spin until trades open');
        await expect(spin(bo, b, 0, ' ')).rejects.toThrow('Tell your league host why');
        const s = await spin(bo, b, 0, 'Because');
        await expect(ask(b, [s.gymnast])).rejects.toThrow('In this league, you spin the wheel');
        const [first] = await asked(b);
        expect(first).toMatchObject({ add: s.gymnast, status: 'pending' });
        expect(await review(first.id)).toBe('approved');
        expect(await mine(bo, b)).toMatchObject({ used: true });
    });

    it('start over when lineups lock, and one that still waits can be approved', async () => {
        const s = await spin(bo, b, 0, 'Because');
        const [{ id }] = await asked(b);
        await t.setNow('2027-01-15T14:30:00Z');
        expect(await mine(bo, b)).toBeNull();
        const next = await spin(bo, b, 0, 'Because');
        expect(next.ring).not.toContain(s.gymnast);
        expect(next.id).not.toBe(s.id);
        expect(await review(id)).toBe('approved');
        expect(await mine(bo, b)).toMatchObject({ id: next.id, used: false });
    });

    it('can’t be skipped by filling an open spot', async () => {
        await t.db.query('update leagues set late_roster_adds = true where id = $1', [league.id]);
        const g = await elsewhere(0);
        await expect(t.as(bo, 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, $3)', [league.id, b.id, g])).rejects.toThrow('This league spins for new gymnasts');
        const theirs = Number(await t.value('select gymnast_id from roster_gymnasts where league_member_id = $1 limit 1', [a.id]));
        await expect(t.as(bo, 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, $3)', [league.id, b.id, theirs])).rejects.toThrow('This league spins for new gymnasts');
    });
});

describe('the setting', () => {
    it('is only for hosts, and only for leagues that drafted somewhere else', async () => {
        await setUp({ trade_wheel: null });
        await expect(settings({ trade_wheel: 'school' }, bo)).rejects.toThrow('Only the league host');
        await t.as(host, `update leagues set trade_wheel = 'school' where id = $1`, [league.id]).catch(() => {});
        expect(await t.value('select trade_wheel from leagues where id = $1', [league.id])).toBeNull();
        await expect(settings({ trade_wheel: 'anything' })).rejects.toThrow();
        await settings({ trade_wheel: 'gymnast' });
        expect((await t.as(bo, 'select trade_wheel from leagues where id = $1', [league.id]))[0].trade_wheel).toBe('gymnast');
        await setUp({ draft_style: 'autodraft', trade_wheel: null });
        await expect(settings({ trade_wheel: 'school' })).rejects.toThrow();
    });

    it('cancels trades that were waiting, and leaves other leagues alone', async () => {
        await setUp({ trade_wheel: null });
        await claim(b, await elsewhere(0));
        await settings({ trade_wheel: 'school' });
        expect((await claims(b))[0]).toMatchObject({ status: 'cancelled', note: 'The league host changed how teams add a gymnast' });
        await settings({ trade_wheel: '' });
        await claim(b, await elsewhere(0));
        await expect(spin(bo, b)).rejects.toThrow('This league doesn\'t spin for new gymnasts');
    });

    it('is in the league’s history', async () => {
        await setUp({ trade_wheel: null });
        await settings({ trade_wheel: 'school' });
        const { rows } = await t.db.query('select * from league_transactions where league_id = $1', [league.id]);
        expect(JSON.stringify(rows)).toContain('trade_wheel');
    });

    it('is a wheel or aliases, never both', async () => {
        await setUp({ trade_wheel: 'gymnast' });
        const s = await spin(bo, b);
        await settings({ alias_mode: 'site' });
        expect((await t.db.query('select trade_wheel, alias_mode from leagues where id = $1', [league.id])).rows[0]).toEqual({ trade_wheel: null, alias_mode: 'site' });
        expect((await claims(b))[0].status).toBe('invalid');
        expect(await mine(bo, b)).toBeNull();
        await expect(spin(bo, b)).rejects.toThrow('This league doesn\'t spin for new gymnasts');
        await expect(settings({ trade_wheel: 'school' })).rejects.toThrow('Turn aliases off first');
        await expect(t.db.query(`update leagues set trade_wheel = 'school' where id = $1`, [league.id])).rejects.toThrow('Turn aliases off first');
        // Back to the wheel in one go, with the spin from before.
        await settings({ alias_mode: '', trade_wheel: 'gymnast' });
        expect((await spin(bo, b)).id).toBe(s.id);
        await settings({ alias_mode: 'site', trade_wheel: 'school' });
        expect(await t.value('select trade_wheel from leagues where id = $1', [league.id])).toBeNull();
    });

    it('ends requests by name when aliases come on, but not for gymnasts everyone knows', async () => {
        await setUp({ trade_wheel: null, trade_mode: 'no_trades' });
        const { rows } = await t.db.query('select league_member_id::int as team, gymnast_id::int as id from roster_gymnasts where league_id = $1 order by id', [league.id]);
        const id = await ask(b, [await elsewhere(0)], [rows.find((r: any) => r.team === Number(b.id)).id]);
        await settings({ alias_mode: 'site' });
        expect((await t.db.query('select status, result_note from trade_requests where id = $1', [id])).rows[0]).toEqual({ status: 'cancelled', result_note: 'The league host changed how teams add a gymnast' });
    });

    it('a request from before the wheel went off leaves the new trade list alone', async () => {
        await setUp({ trade_wheel: 'gymnast', manual_injury_trades: true, any_reason_swaps: true });
        const drop = Number((await roster(t.db, b))[0]);
        const s = await spin(bo, b, drop, 'Because');
        const [{ id }] = await asked(b);
        await settings({ trade_wheel: '' });
        const other = Number(await t.value('select id from gymnasts where active and id <> $1 and id not in (select gymnast_id from roster_gymnasts where league_id = $2) order by id limit 1', [s.gymnast, league.id]));
        await claim(b, other);
        expect(await review(id)).toBe('approved');
        expect((await claims(b))[0].status).toBe('pending');
        expect((await spins())[0].used_at).not.toBeNull();
    });

    it('a trade sent in while the host saves is checked against the new rules', async () => {
        for (const patch of [{ alias_mode: 'site' }, { trade_wheel: 'gymnast' }]) {
            await setUp({ trade_wheel: null });
            const g = await elsewhere(0);
            await t.db.query('begin');
            await t.db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: host.id, role: 'authenticated' })]);
            await t.db.query('select update_league_settings($1, $2)', [league.id, JSON.stringify(patch)]);
            const late = t.together([{ who: bo, sql: `insert into waiver_claims (league_id, league_member_id, add_gymnast_id, rank, status) values ($1, $2, $3, 1, 'pending')`, params: [league.id, b.id, g] }]);
            await new Promise((done) => setTimeout(done, 500));
            await t.db.query('commit');
            const [r] = await late;
            expect(r.status === 'rejected' && String(r.reason)).toMatch('alias_mode' in patch ? /Pick an alias/ : /you spin the wheel/);
        }
    });

    it('a trade by name that slipped past aliases doesn’t stop everyone’s waivers', async () => {
        await setUp({ trade_wheel: null });
        await settings({ alias_mode: 'site' });
        await t.db.query('set session_replication_role = replica');
        await t.db.query(`insert into waiver_claims (league_id, league_member_id, add_gymnast_id, rank, status) values ($1, $2, $3, 1, 'pending')`, [league.id, b.id, await elsewhere(0)]);
        await t.db.query('set session_replication_role = origin');
        await wednesday();
        expect((await claims(b))[0]).toMatchObject({ status: 'invalid', note: 'This league uses aliases for new gymnasts' });
        expect(await t.value('select count(*)::int from waiver_runs where league_id = $1 and finished_at is not null', [league.id])).toBe(1);
    });

    it('stays off in a league with theme rounds, where a replacement has to fit her round', async () => {
        await setUp({ draft_style: 'live', draft_wheel: 'school', trade_wheel: null, round_themes: JSON.stringify([{ t: 'freshmen', n: 'Freshmen' }]) });
        await expect(spin(bo, b)).rejects.toThrow('This league doesn\'t spin for new gymnasts');
        await claim(b, Number(await t.value(`select id from gymnasts where active and class_year = 'FR' and injury_status = 'healthy' and id not in (select gymnast_id from roster_gymnasts where league_id = $1) order by id limit 1`, [league.id])));
        expect((await claims(b))[0].status).toBe('pending');
    });

    it('follows a league that keeps gymnasts who sit out off its wheel, and a spin from before still counts', async () => {
        await setUp({ draft_style: 'live', draft_wheel: 'gymnast', trade_wheel: null });
        const s = await spin(bo, b);
        await t.db.query('update leagues set wheel_ready_only = true where id = $1', [league.id]);
        await t.db.query(`update gymnasts set injury_status = 'short_term' where id = $1`, [s.gymnast]);
        expect((await spin(bo, b)).id).toBe(s.id);
        const ready = Number(await t.value('select count(*) from wheel_gymnasts($1, $2) where not out_long', [league.id, a.id]));
        const other = await spin(host, a);
        expect(other.choices).toBeLessThanOrEqual(ready);
        expect(await t.value('select wheel_sits_out(g) from gymnasts g where id = $1', [other.gymnast])).toBe(false);
        await t.db.query(`update gymnasts set injury_status = 'healthy' where id = $1`, [s.gymnast]);
    });

    it('comes on by itself in a league that drafted on the site with a wheel', async () => {
        await setUp({ draft_style: 'live', draft_wheel: 'gymnast', trade_wheel: null });
        expect(await spin(bo, b)).toMatchObject({ gymnast: expect.anything() });
    });
});

describe('holding the button', () => {
    it('lands where it was let go, plus the luck from the press', async () => {
        await setUp();
        const { ring, ...rest } = await press(bo, b);
        expect(Object.keys(rest).sort()).toEqual(['ago', 'spun']); // nobody hears about the luck
        const [h] = await presses();
        await pressed('9 seconds');
        const s = await letGo(bo, b, 2345);
        expect(s).toMatchObject({ hold: 2345, luck: h.luck, gymnast: at(ring, Math.round(held(2345)) + h.luck) });
        expect(s.ring).toEqual(ring);
        expect(await presses()).toEqual([]);
        expect(await press(bo, b)).toEqual({ spun: true });
        expect((await letGo(bo, b, 100)).id).toBe(s.id);
    });

    it('keeps the same order and luck when it’s pressed again, and only for that team', async () => {
        await setUp();
        const one = await press(bo, b);
        const [h] = await presses();
        expect((await press(bo, b)).ring).toEqual(one.ring);
        await press(host, a);
        expect((await presses()).find((x: any) => Number(x.league_member_id) === b.id)).toEqual(h);
        await pressed('5 minutes');
        expect(await letGo(bo, b, 0)).toMatchObject({ hold: 8000, luck: h.luck });
        expect(await presses()).toHaveLength(1);
    });

    it('keeps its wheel until waivers run, whatever the host changes, so nobody can wait for a better one', async () => {
        await setUp({ trade_wheel: 'gymnast' });
        const { ring } = await press(bo, b);
        await pressed('2 days');
        expect((await press(bo, b)).ring).toEqual(ring);
        await settings({ trade_wheel: '' });
        await settings({ trade_wheel: 'gymnast' });
        expect((await press(bo, b)).ring).toEqual(ring);
        await wednesday();
        expect(await presses()).toEqual([]);
    });

    it('without the waiver wire, it keeps its wheel until lineups lock', async () => {
        await setUp({ trade_wheel: 'gymnast', trade_mode: 'no_trades' });
        const asks = () => call(bo, 'trade_spin_hold', b.id, 0, true, 'Because');
        await asks();
        const [h] = await presses();
        await t.setNow('2027-01-14T17:00:00Z');
        await asks();
        expect((await presses())[0].pressed_at).toEqual(h.pressed_at);
        await t.setNow('2027-01-15T17:00:00Z');
        await asks();
        expect((await presses())[0].pressed_at).not.toEqual(h.pressed_at);
    });

    it('never lands on someone who’s gone by the time it’s let go', async () => {
        await setUp({ trade_wheel: 'gymnast' });
        const { ring } = await press(bo, b);
        const [h] = await presses();
        const gone = at(ring, h.luck);
        await addGymnasts(t.db, a, [gone]);
        expect((await letGo(bo, b, 0)).gymnast).not.toBe(gone);
    });

    it('is only for your own team, once trades are open', async () => {
        await setUp();
        await expect(press(host, b)).rejects.toThrow('That isn\'t your team');
        await expect(call(null, 'trade_spin_hold', b.id)).rejects.toThrow(/permission denied/);
        for (const fn of [`trade_spin_turn(${b.id}, true, null, 0, false, null)`, `trade_wheel_choices(${league.id}, ${b.id}, 'gymnast')`]) await expect(t.as(bo, `select ${fn}`)).rejects.toThrow(/permission denied/);
        await t.setNow('2027-01-07T17:00:00Z');
        await expect(press(bo, b)).rejects.toThrow('You can\'t spin until trades open');
        expect(await presses()).toEqual([]);
    });
});

it('a waiting press doesn’t stop a league copy after someone deleted their account', async () => {
    await setUp();
    await press(host, a);
    await press(bo, b);
    const [h] = (await presses()).filter((x: any) => Number(x.league_member_id) === a.id);
    await t.db.query('select league_backups.take()');
    await t.db.query('delete from auth.users where id = $1', [bo.id]);
    await t.db.query('select league_backups.restore($1)', [league.id]);
    expect(await presses()).toEqual([h]);
});

it('can be taken back', async () => {
    await setUp();
    await spin(bo, b);
    await press(host, a);
    const file = (x: string) => t.db.query(readFileSync(new URL(`../../db/migrations/${x}.sql`, import.meta.url), 'utf8'));
    await file('20270511_keep_who_you_spin_UNDO');
    await file('20270509_injury_requests_UNDO');
    await file('20270507_same_school_UNDO'); // it changed one of them later
    await file('20270425_trade_wheel_UNDO');
    await claim(b, await elsewhere(0));
    await wednesday();
    expect(await roster(t.db, b)).toHaveLength(5); // the spun trade went through too
    await file('20270425_trade_wheel');
    await file('20270507_same_school');
    await file('20270509_injury_requests');
    await file('20270511_keep_who_you_spin');
});
