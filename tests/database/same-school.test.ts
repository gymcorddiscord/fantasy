import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person, bo: Person, league: any, a: any, b: any;
/** Schools with everyone in them. Bo's team has two from the first, one from the second, and two from the last who stay. */
let S: number, T: number, U: number, s: number[], u: number[], w: number[], x: number[];

const call = async (who: Person | null, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const claim = (team: any, add: number, drop: number | null = null, rank = 1) =>
    t.as(team.player, `insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank, status) values ($1, $2, $3, $4, $5, 'pending') returning id`, [league.id, team.id, add, drop, rank]);
const claims = async (team: any) => (await t.db.query('select add_gymnast_id::int as add, status, result_note as note from waiver_claims where league_member_id = $1 order by rank, id', [team.id])).rows;
const ask = (team: any, adds: number[], drops: number[] = []) => call(team.player, 'request_trade', league.id, drops, adds, 'Because');
const approve = (id: unknown) => call(host, 'review_trade_request', id, true, null);
const move = (gone: number[], here: number[]) =>
    call(host, 'commissioner_roster_move', league.id, JSON.stringify([...gone.map((g) => ({ gymnast_id: g, from_member_id: b.id, to_member_id: null })), ...here.map((g) => ({ gymnast_id: g, from_member_id: null, to_member_id: b.id }))]), 'By hand');
const drop = (who: any, g: number) => t.as(who.player, 'delete from roster_gymnasts where league_member_id = $1 and gymnast_id = $2', [who.id, g]);
const add = (who: any, g: number) => t.as(who.player, 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, $3)', [league.id, who.id, g]);
/** Bo's team without the two who stay. */
const team = async () => (await roster(t.db, b)).filter((g: number) => !x.includes(g)).sort();
const spots = async () => (await t.db.query('select ncaa_team_id::int as school from school_spots where league_id = $1 order by id', [league.id])).rows.map((r: any) => r.school);
const wednesday = async () => {
    await t.setNow('2027-01-14T05:00:30Z');
    await t.value('select process_due_waivers()');
};
/** Everyone else from a school goes to the host's team, so nobody is left. */
async function takeAll(rest: number[]) {
    await t.db.query('update leagues set roster_size = 50 where id = $1', [league.id]);
    await addGymnasts(t.db, a, rest);
    await t.db.query('update leagues set roster_size = 5 where id = $1', [league.id]);
}

const BEFORE = '2027-01-05T17:00:00Z';
const OPEN = '2027-01-11T17:00:00Z';

// After a draft here teams can't drop anyone before Week 1 (20270509_injury_requests). The school rule has to hold without that too.
beforeEach(() => t.db.query('create or replace function public.drafted_here_lock(p_league bigint) returns boolean language sql stable as $$ select false $$'));

async function setUp(patch: object = {}, now = OPEN) {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
    bo = await addPlayer(t.db, 'Bo');
    league = await addLeague(t.db, host, { draft_style: 'live', draft_wheel: 'school', roster_size: 5, ...patch });
    a = { ...league.host, player: host };
    b = await addTeam(t.db, league, bo);
    const big = (await t.db.query(`select ncaa_team_id::int as id, array_agg(id::int order by id) as g from gymnasts where active and injury_status = 'healthy' group by 1 having count(*) >= 4 order by 1 limit 4`)).rows;
    [S, T, U] = big.map((x: any) => x.id);
    [s, u, w, x] = big.map((y: any) => y.g);
    if (!('trade_wheel' in patch)) {
        await t.db.query(`select set_config('gymcord.live_draft', 'on', false)`);
        await addGymnasts(t.db, b, [s[0], s[1], u[0], x[0], x[1]]);
        await t.db.query(`select set_config('gymcord.live_draft', '', false)`);
        await t.db.query('update leagues set autodraft_completed_at = now() where id = $1', [league.id]);
    } else await addGymnasts(t.db, b, [s[0], s[1], u[0], x[0], x[1]]);
    await t.setNow(now);
}

describe('waivers', () => {
    beforeEach(() => setUp());

    it('need someone from the same school, without a spin', async () => {
        await expect(claim(b, w[0], s[0])).rejects.toThrow(/^Pick someone from .+, the same school as .+\.$/);
        await expect(claim(b, u[1], s[0])).rejects.toThrow('Pick someone from');
        await claim(b, s[2], s[0]);
        await wednesday();
        expect(await team()).toEqual([s[1], s[2], u[0]].sort());
        expect(await spots()).toEqual([]);
        await expect(call(bo, 'spin_for_trade', b.id)).rejects.toThrow('This league doesn\'t spin');
    });

    it('let you add anyone once nobody from there is left', async () => {
        const others = (await t.db.query('select id::int from gymnasts where active and ncaa_team_id = $1 and id <> all ($2)', [S, s.slice(0, 2)])).rows.map((r: any) => r.id);
        await takeAll(others);
        await claim(b, w[0], s[0]);
        await expect(claim(b, w[1], u[0], 2)).rejects.toThrow('Pick someone from');
        await wednesday();
        expect(await roster(t.db, b)).toContain(w[0]);
        expect(await spots()).toEqual([]);
    });

    it('someone who’s out for the season doesn’t count as left, but can be added', async () => {
        const rest = (await t.db.query('select id::int, injury_status as was from gymnasts where active and ncaa_team_id = $1 and id <> all ($2)', [S, s.slice(0, 2)])).rows;
        await t.db.query(`update gymnasts set injury_status = 'long_term' where id = any ($1)`, [rest.map((r: any) => r.id)]);
        await claim(b, w[0], s[0]);
        await claim(b, s[2], s[1], 2);
        for (const r of rest) await t.db.query('update gymnasts set injury_status = $2 where id = $1', [r.id, r.was]);
        await wednesday();
        // They're healthy again when waivers run, so the first one doesn't fit anymore.
        expect((await claims(b)).map((c: any) => c.status)).toEqual(['invalid', 'won']);
        expect((await claims(b))[0].note).toMatch(/^Pick someone from .+, the same school as /);
    });

    it('fill a spot that never had anyone with anyone', async () => {
        await t.db.query('update leagues set roster_size = 6 where id = $1', [league.id]);
        await claim(b, w[0]);
        await wednesday();
        expect(await roster(t.db, b)).toHaveLength(6);
        expect(await spots()).toEqual([]);
    });
});

describe('trade requests', () => {
    beforeEach(() => setUp({ trade_mode: 'no_trades', late_roster_adds: true }));

    it('match every gymnast with one from her school', async () => {
        await expect(ask(b, [s[2], s[3]], [s[0], u[0]])).rejects.toThrow('Everyone you add has to come from the same school');
        expect(await approve(await ask(b, [u[1], s[2]], [s[0], u[0]]))).toBe('approved');
        expect(await team()).toEqual([s[1], s[2], u[1]].sort());
    });

    it('an open spot remembers its school, so dropping two first doesn’t get around it', async () => {
        expect(await approve(await ask(b, [s[2]], [s[0], u[0]]))).toBe('approved');
        expect(await spots()).toEqual([T]);
        await expect(ask(b, [w[0]])).rejects.toThrow('That open spot needs someone from');
        await expect(add(b, w[0])).rejects.toThrow(/^That open spot needs someone from .+\.$/);
        // Someone for the open spot can't take another gymnast's place instead.
        await expect(ask(b, [u[1]], [s[1]])).rejects.toThrow('Pick someone from');
        expect(await approve(await ask(b, [u[1], s[3]], [s[1]]))).toBe('approved');
        expect(await spots()).toEqual([]);
        expect(await team()).toEqual([s[2], s[3], u[1]].sort());
    });

    it('takes the last one from a school together with someone else, in any order', async () => {
        const left = (await t.db.query('select id::int from gymnasts where active and ncaa_team_id = $1 and id <> all ($2)', [S, [s[0], s[1], s[2]]])).rows.map((r: any) => r.id);
        await takeAll(left);
        expect(await approve(await ask(b, [w[0], s[2]], [s[0], s[1]]))).toBe('approved');
        expect(await team()).toEqual([s[2], u[0], w[0]].sort());
        expect(await spots()).toEqual([]);
    });
});

describe('before Week 1 locks', () => {
    it('a team that drafted here keeps its schools when it changes its roster', async () => {
        await setUp({}, BEFORE);
        await drop(b, s[0]);
        await expect(add(b, w[0])).rejects.toThrow('That open spot needs someone from');
        await add(b, s[0]);
        await drop(b, s[0]);
        await add(b, s[2]);
        expect(await spots()).toEqual([]);
    });

    it('two adds at once can’t both take the spot', async () => {
        await setUp({}, BEFORE);
        await drop(b, s[0]);
        await drop(b, u[0]);
        const both = await t.together([s[2], s[3]].map((g) => ({ who: bo, sql: 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, $3)', params: [league.id, b.id, g] })));
        expect(both.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
        expect(await spots()).toEqual([T]);
    });

    it('the same gymnast sent twice at once uses up one spot', async () => {
        await setUp({}, BEFORE);
        for (let i = 0; i < 8; i++) {
            await drop(b, s[i % 2]);
            await drop(b, s[2 + (i % 2)]).catch(() => {});
            const sent = { who: bo, sql: 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, $3) on conflict (league_id, gymnast_id) do update set sort_order = excluded.sort_order', params: [league.id, b.id, s[i % 2]] };
            const before = (await spots()).length;
            await t.together([sent, sent]);
            expect(await spots()).toHaveLength(before - 1);
        }
    });

    it('adding someone who’s on another team, ignoring that she is, uses up nothing', async () => {
        await setUp({}, BEFORE);
        await addGymnasts(t.db, a, [s[2]]);
        await drop(b, s[0]);
        await t.as(bo, 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, $3) on conflict do nothing', [league.id, b.id, s[2]]);
        expect(await spots()).toEqual([S]);
    });

    it('two at once can replace two from a school with nobody left', async () => {
        await setUp({ trade_mode: 'no_trades', late_roster_adds: true });
        await takeAll([...s.slice(2)]);
        const id = await ask(b, [w[0], w[1]], [s[0], s[1]]);
        expect(await approve(id)).toBe('approved');
        expect(await spots()).toEqual([]);
    });

    it('smaller rosters take the open spots that no longer fit', async () => {
        await setUp({ roster_size: 6 }, BEFORE);
        await drop(b, s[0]);
        expect(await spots()).toEqual([S]);
        await t.db.query('update leagues set roster_size = 4 where id = $1', [league.id]).catch(() => t.db.query('update leagues set roster_size = 5 where id = $1', [league.id]));
        const { n, size } = (await t.db.query('select (select count(*)::int from roster_gymnasts where league_member_id = $1) + (select count(*)::int from school_spots where league_member_id = $1) as n, roster_size::int as size from leagues where id = $2', [b.id, league.id])).rows[0];
        expect(n).toBeLessThanOrEqual(size);
    });

    it('several at once are checked together', async () => {
        await setUp({}, BEFORE);
        await drop(b, s[0]);
        await drop(b, u[0]);
        const two = (g: number, h: number) => t.as(bo, 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, $3), ($1, $2, $4)', [league.id, b.id, g, h]);
        await expect(two(s[2], s[3])).rejects.toThrow('That open spot needs someone from');
        await two(u[1], s[2]);
        expect(await spots()).toEqual([]);
    });

    it('leaving and joining again needs the league host', async () => {
        await setUp({}, BEFORE);
        await t.as(bo, 'delete from league_members where id = $1', [b.id]);
        await expect(call(bo, 'join_league', league.join_code, 'Again', '#dc2626', '#f5f5fa')).rejects.toThrow('Ask your league host to let you rejoin');
    });

    it('a team that drafted somewhere else can still fill in anyone', async () => {
        await setUp({ draft_style: 'previously_drafted', draft_wheel: null, trade_wheel: 'school' }, BEFORE);
        await drop(b, s[0]);
        await add(b, w[0]);
        expect(await spots()).toEqual([]);
        await t.setNow(OPEN);
        await expect(claim(b, u[1], s[1])).rejects.toThrow('Pick someone from');
        await claim(b, w[1], w[0]);
    });
});

describe('around it', () => {
    it('the host can move anyone by hand, and that doesn’t leave a spot behind', async () => {
        await setUp();
        await move([s[0]], [w[0]]);
        expect(await roster(t.db, b)).toContain(w[0]);
        expect(await spots()).toEqual([]);
        await claim(b, w[1], w[0]);
    });

    it('only the site writes the spots, and people who aren’t logged in can’t read them', async () => {
        await setUp({}, BEFORE);
        await drop(b, s[0]);
        expect(await t.as(host, 'select ncaa_team_id from school_spots where league_id = $1', [league.id])).toHaveLength(1);
        await expect(t.as(null, 'select * from school_spots')).rejects.toThrow(/permission denied/);
        await expect(t.as(bo, 'delete from school_spots')).rejects.toThrow(/permission denied/);
        await expect(t.as(bo, `insert into school_spots (league_id, league_member_id, ncaa_team_id, gymnast_id) values (${league.id}, ${b.id}, ${S}, ${s[0]})`)).rejects.toThrow(/permission denied/);
        for (const fn of [`school_problem(${b.id}, '{}', '{}')`, `same_school_rule(${league.id})`, `school_left(${b.id}, ${S}, '{}', '{}')`]) await expect(t.as(bo, `select ${fn}`)).rejects.toThrow(/permission denied/);
    });

    it('comes back with a league copy, and goes when the league or team does', async () => {
        await setUp({}, BEFORE);
        await drop(b, s[0]);
        await t.db.query('select league_backups.take()');
        await add(b, s[2]);
        await t.db.query('select league_backups.restore($1)', [league.id]);
        expect(await spots()).toEqual([S]);
        await t.db.query('delete from league_members where id = $1', [b.id]);
        expect(await spots()).toEqual([]);
    });

    it('a removed team that comes back has everyone it had', async () => {
        await setUp({}, BEFORE);
        await call(host, 'host_remove_team', b.id);
        expect(await roster(t.db, b)).toEqual([]);
        await call(host, 'restore_removed_team', Number(await t.value('select id from removed_teams where league_member_id = $1', [b.id])));
        expect(await roster(t.db, b)).toHaveLength(5);
        expect(await spots()).toEqual([]);
    });

    it('leaves a gymnast wheel, theme rounds and leagues without a wheel alone', async () => {
        for (const patch of [{ draft_wheel: null }, { round_themes: JSON.stringify([{ t: 'freshmen', n: 'Freshmen' }]) }, { draft_wheel: 'gymnast' }]) {
            await setUp(patch);
            expect(await t.value('select same_school_rule($1)', [league.id])).toBe(false);
        }
        await setUp({ draft_wheel: null });
        await claim(b, w[0], s[0]);
    });
});

it('can be taken back', async () => {
    await setUp({}, BEFORE);
    await drop(b, s[0]);
    const file = (x: string) => readFileSync(new URL(`../../db/migrations/20270507_same_school${x}.sql`, import.meta.url), 'utf8');
    await t.db.query(readFileSync(new URL('../../db/migrations/20270509_injury_requests_UNDO.sql', import.meta.url), 'utf8')); // it changed one of them later
    await t.db.query(file('_UNDO'));
    await add(b, w[0]);
    await t.db.query(file(''));
    await drop(b, w[0]);
    await expect(add(b, u[1])).rejects.toThrow('That open spot needs');
});
