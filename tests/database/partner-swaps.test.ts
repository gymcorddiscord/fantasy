import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer, addTeam, putUp, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
const call = async (who: Person | null, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const ask = async (team: any, give: number, get: number) => Number(await call(team.player, 'ask_partner_swap', team.id, give, get));
const answer = (team: any, id: number, yes = true) => call(team.player, 'answer_partner_swap', id, yes);
const WEEK_4 = '2027-01-26T17:00:00Z';
const WEEK_5 = '2027-01-30T17:00:00Z';

let host: any, a: any, b: any, c: any, league: any;

/** Host and nobody, then Ann with 1, 2, 3 and Bea with 4, 5, 6 as partners, and Cat with 7 on her own. It's Week 4. */
async function world(settings: object = {}) {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
    league = await addLeague(t.db, host, { format: 'duel', ...settings });
    a = await addTeam(t.db, league, await addPlayer(t.db, 'Ann'));
    b = await addTeam(t.db, league, await addPlayer(t.db, 'Bea'));
    c = await addTeam(t.db, league, await addPlayer(t.db, 'Cat'));
    await addGymnasts(t.db, a, [1, 2, 3]);
    await addGymnasts(t.db, b, [4, 5, 6]);
    await addGymnasts(t.db, c, [7]);
    await pair(1, a, b);
    await t.setNow(WEEK_4);
}
async function pair(n: number | null, ...teams: any[]) {
    await t.db.query(`select set_config('gymcord.groups', 'on', false)`);
    for (const x of teams) await t.db.query('update league_members set group_no = $2 where id = $1', [x.id, n]);
    await t.db.query(`select set_config('gymcord.groups', '', false)`);
}
const swapRow = async (id: number) => (await t.db.query('select * from partner_swaps where id = $1', [id])).rows[0];

beforeEach(() => world());

describe('a swap between partners', () => {
    it('moves both gymnasts at once when the partner says yes', async () => {
        await putUp(t.db, a, 3, 'vault', [1]); // locked
        await putUp(t.db, a, 4, 'vault', [1, 2]);
        await putUp(t.db, b, 5, 'beam', [4]);
        const id = await ask(a, 1, 4);
        expect(await roster(t.db, a)).toEqual([1, 2, 3]); // asking changes nothing
        expect((await t.db.query('select gymnast_id::int as g from lineup_selections where league_member_id = $1 and week_number = 4 order by 1', [a.id])).rows.map((r) => r.g)).toEqual([1, 2]);
        expect(await answer(b, id)).toBe('done');
        expect((await roster(t.db, a)).sort()).toEqual([2, 3, 4]);
        expect((await roster(t.db, b)).sort()).toEqual([1, 5, 6]);
        const left = (await t.db.query('select league_member_id::int m, week_number w, gymnast_id::int g from lineup_selections where league_id = $1 order by 2, 3', [league.id])).rows;
        expect(left).toEqual([{ m: a.id, w: 3, g: 1 }, { m: a.id, w: 4, g: 2 }]);
        const log = (await t.db.query(`select x.id, x.note, count(*)::int n from league_transactions x join league_transaction_items i on i.transaction_id = x.id where x.league_id = $1 and x.kind = 'trade' group by x.id`, [league.id])).rows;
        expect(log).toEqual([{ id: (await swapRow(id)).transaction_id, note: 'Partner swap', n: 4 }]);
        expect(await answer(b, id)).toBe('done'); // a second tap changes nothing
    });

    it('is once a week, whoever asks', async () => {
        await answer(b, await ask(a, 1, 4));
        await expect(ask(b, 5, 2)).rejects.toThrow('You two already swapped this week');
        await t.setNow(WEEK_5);
        expect(await answer(a, await ask(b, 1, 2))).toBe('done');
    });

    it('a no, or taking it back, doesn’t use it up', async () => {
        expect(await answer(b, await ask(a, 1, 4), false)).toBe('declined');
        const id = await ask(a, 1, 5);
        await expect(call(b.player, 'cancel_partner_swap', id)).rejects.toThrow('Only the partner who asked');
        expect(await call(a.player, 'cancel_partner_swap', id)).toBe('cancelled');
        expect(await answer(b, id)).toBe('cancelled');
        expect(await answer(b, await ask(a, 1, 6))).toBe('done');
    });

    it('allows one open ask per pair', async () => {
        await ask(a, 1, 4);
        await expect(ask(a, 2, 5)).rejects.toThrow('already asked');
        await expect(ask(b, 5, 2)).rejects.toThrow('already asked');
    });

    it('an ask ends when the week locks', async () => {
        const id = await ask(a, 1, 4);
        await t.setNow(WEEK_5);
        expect(await answer(b, id)).toBe('failed');
        expect((await swapRow(id)).result_note).toBe('Week 4 has locked, so this swap is off');
        expect(await roster(t.db, a)).toEqual([1, 2, 3]);
        await ask(b, 4, 1); // and doesn't block a new one
    });

    it('two yeses at the same moment make one swap', async () => {
        const id = await ask(a, 1, 4);
        const both = await t.together([1, 2].map(() => ({ who: b.player, sql: 'select answer_partner_swap($1, true) v', params: [id] })));
        expect(both.map((r: any) => r.value?.rows[0].v)).toEqual(['done', 'done']);
        expect((await roster(t.db, a)).sort()).toEqual([2, 3, 4]);
    });

    it('two asks at the same moment leave one', async () => {
        const both = await t.together([
            { who: a.player, sql: 'select ask_partner_swap($1, 1, 4)', params: [a.id] },
            { who: b.player, sql: 'select ask_partner_swap($1, 5, 2)', params: [b.id] }
        ]);
        expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    });

    it('a lineup saved in the same moment never keeps the gymnast who left', async () => {
        for (let i = 0; i < 6; i++) {
            await world();
            const id = await ask(a, 1, 4);
            await t.together([
                { who: b.player, sql: 'select answer_partner_swap($1, true)', params: [id] },
                { who: a.player, sql: `select pg_sleep($4), replace_lineups($1, 2027, array[4], $2::jsonb) where $3::int is not null`, params: [a.id, JSON.stringify([{ gymnast_id: 1, event: 'vault' }]), 1, i / 1000] },
                { who: a.player, sql: `insert into lineup_selections (league_id, league_member_id, season_year, week_number, gymnast_id, event) values ($1, $2, 2027, 5, 1, 'beam')`, params: [league.id, a.id] }
            ]);
            expect((await swapRow(id)).status).toBe('done');
            expect(await t.value('select count(*)::int from lineup_selections where league_member_id = $1 and gymnast_id = 1', [a.id])).toBe(0);
        }
    });

    it.each(['host', 'waivers'])('a lineup saved during a %s move never keeps the gymnast who left', async (kind) => {
        if (kind === 'waivers') await t.db.query('insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank) values ($1, $2, 20, 1, 1)', [league.id, a.id]);
        await t.together([
            kind === 'host'
                ? { who: host, sql: `select commissioner_roster_move($1, $2, 'fix it'), pg_sleep(0.3)`, params: [league.id, JSON.stringify([{ gymnast_id: 1, from_member_id: a.id }])] }
                : { who: host, sql: 'select process_waivers_now($1, gen_random_uuid()), pg_sleep(0.3)', params: [league.id] },
            { who: a.player, sql: `select pg_sleep(0.1), replace_lineups($1, 2027, array[4], $2::jsonb)`, params: [a.id, JSON.stringify([{ gymnast_id: 1, event: 'vault' }])] }
        ]);
        expect(await roster(t.db, a)).not.toContain(1);
        expect(await t.value('select count(*)::int from lineup_selections where league_member_id = $1 and gymnast_id = 1', [a.id])).toBe(0);
    });

    it('a lock in daylight saving time doesn’t leave an hour for a second swap', async () => {
        const last = Number(await t.value('select max(week_number) from ncaa_meets where season_year = 2027'));
        await t.setNow('2027-03-19T13:20:00Z'); // Week 11 locked at 13:00
        await expect(ask(a, 1, 4)).rejects.toThrow(last >= 11 ? 'Week 11 just locked. Try again in an hour.' : /./);
    });

    it('ends quietly when one of them has left the team', async () => {
        const id = await ask(a, 1, 4);
        await t.db.query('delete from roster_gymnasts where league_member_id = $1 and gymnast_id = 1', [a.id]);
        expect(await answer(b, id)).toBe('failed');
        expect((await swapRow(id)).result_note).toMatch(/isn't on that team anymore$/);
        expect(await roster(t.db, b)).toEqual([4, 5, 6]);
    });
});

describe('who can', () => {
    it('only partners, and only for their own team', async () => {
        await expect(call(b.player, 'ask_partner_swap', a.id, 1, 4)).rejects.toThrow('your own team');
        await expect(call(host, 'ask_partner_swap', a.id, 1, 4)).rejects.toThrow('your own team');
        await expect(ask(a, 1, 7)).rejects.toThrow(/isn't on that team anymore/);
        await expect(ask(c, 7, 1)).rejects.toThrow('aren\'t partners');
        const id = await ask(a, 1, 4);
        for (const who of [a.player, c.player, host]) await expect(call(who, 'answer_partner_swap', id, true)).rejects.toThrow('Only the partner who was asked');
        for (const fn of ['ask_partner_swap(1, 1, 4)', 'answer_partner_swap(1, true)', 'cancel_partner_swap(1)', 'set_partner_swaps(1, true)']) await expect(t.as(null, `select ${fn}`)).rejects.toThrow('permission denied');
        for (const fn of ['do_partner_swap(1, 1, 2, 1, 4)', 'lock_for_swap(1, 1, 2)', 'partner_swap_problem(1, 2, 1, 4)']) await expect(t.as(a.player, `select ${fn}`)).rejects.toThrow('permission denied');
    });

    it('nobody else sees an ask, and nobody can write one by hand', async () => {
        const id = await ask(a, 1, 4);
        const seen = async (who: Person) => (await t.as(who, 'select id from partner_swaps where id = $1', [id])).length;
        expect([await seen(a.player), await seen(b.player), await seen(c.player), await seen(host)]).toEqual([1, 1, 0, 0]);
        const outsider = await addPlayer(t.db, 'Out', { member: false });
        await expect(t.as(null, 'select id from partner_swaps')).rejects.toThrow('permission denied');
        expect(await seen(outsider)).toBe(0);
        await expect(t.as(b.player, `update partner_swaps set status = 'done' where id = $1`, [id])).rejects.toThrow('permission denied');
        await expect(t.as(b.player, 'delete from partner_swaps where id = $1', [id])).rejects.toThrow('permission denied');
        await expect(t.as(a.player, `insert into partner_swaps (league_id, from_member_id, to_member_id, give_id, get_id, season_year, week_number) values ($1, $2, $3, 1, 4, 2027, 4)`, [league.id, a.id, b.id])).rejects.toThrow('permission denied');
    });

    it('stops when they stop being partners', async () => {
        const id = await ask(a, 1, 4);
        await pair(null, b);
        expect(await answer(b, id)).toBe('failed');
        expect((await swapRow(id)).result_note).toBe('You two aren\'t partners anymore');
    });

    it('a host still can’t move a gymnast straight between teams', async () => {
        await expect(call(host, 'commissioner_roster_move', league.id, JSON.stringify([{ gymnast_id: 1, from_member_id: a.id, to_member_id: b.id }]), 'partner trade')).rejects.toThrow('between a team and the draft pool');
    });

    it('has a daily limit', async () => {
        for (let i = 0; i < 20; i++) await call(a.player, 'cancel_partner_swap', await ask(a, 1, 4));
        await expect(ask(a, 1, 4)).rejects.toThrow('a lot of swap requests for one day');
    });
});

describe('the rules of the league', () => {
    it('is on until the host turns it off, which ends open asks', async () => {
        await expect(call(a.player, 'set_partner_swaps', league.id, false)).rejects.toThrow('Only the league host');
        const id = await ask(a, 1, 4);
        await call(host, 'set_partner_swaps', league.id, false);
        expect(await answer(b, id)).toBe('cancelled');
        await expect(ask(a, 1, 4)).rejects.toThrow('doesn\'t have partner swaps');
        await call(host, 'set_partner_swaps', league.id, true);
        await ask(a, 1, 4);
        const log = (await t.db.query(`select changes from league_transactions where league_id = $1 and kind = 'rules' order by id`, [league.id])).rows.map((r) => r.changes);
        expect(log).toEqual([[{ what: 'partner_swaps', from: true, to: false }], [{ what: 'partner_swaps', from: false, to: true }]]);
    });

    it('is on for a league restored from a copy made before the setting existed', async () => {
        await t.db.query('update leagues set partner_swaps = null where id = $1', [league.id]);
        await ask(a, 1, 4);
    });

    it('is only for Duel leagues with trades', async () => {
        const solo = await addLeague(t.db, host);
        await expect(call(host, 'set_partner_swaps', solo.id, false)).rejects.toThrow('only for Duel');
        await world({ trade_mode: 'none', waiver_process_day: null });
        await expect(ask(a, 1, 4)).rejects.toThrow('doesn\'t have partner swaps');
    });

    it('opens when Week 1 locks and closes after the last week', async () => {
        await t.setNow('2027-01-08T13:59:00Z');
        await expect(ask(a, 1, 4)).rejects.toThrow('open when Week 1 locks');
        await t.setNow('2027-01-08T14:09:00Z');
        await expect(ask(a, 1, 4)).rejects.toThrow('Week 1 just locked. Try again in 10 minutes.');
        await t.setNow('2027-01-08T14:11:00Z');
        await call(a.player, 'cancel_partner_swap', await ask(a, 1, 4));
        await t.setNow('2027-06-01T14:01:00Z');
        await expect(ask(a, 1, 4)).rejects.toThrow('The season is over');
    });

    it('someone who joined the team this week waits for the next lock', async () => {
        await addGymnasts(t.db, b, [8]);
        await expect(ask(a, 1, 8)).rejects.toThrow(/joined the team this week, so she can't be swapped until Week 4 locks/);
        await expect(ask(b, 8, 1)).rejects.toThrow(/joined the team this week/);
        await t.setNow(WEEK_5);
        expect(await answer(b, await ask(a, 1, 8))).toBe('done');
    });

    it('a gymnast in a waiver claim comes out of it first', async () => {
        const claim = (team: any, drop: number, add: number) => t.as(team.player, 'insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank) values ($1, $2, $3, $4, 1)', [league.id, team.id, add, drop]);
        await claim(a, 1, 20);
        await expect(ask(a, 1, 4)).rejects.toThrow('waiver claim');
        await claim(b, 4, 21);
        const id = await ask(a, 2, 4); // doesn't tell Ann about Bea's claim
        await expect(answer(b, id)).rejects.toThrow('waiver claim');
        expect((await swapRow(id)).status).toBe('pending');
    });

    it('keeps the one-per-school limit, at the ask and at the answer', async () => {
        const { rows } = await t.db.query('select array_agg(id::int order by id) g from gymnasts where active group by ncaa_team_id order by ncaa_team_id limit 3');
        const [x, y, z] = rows.map((r) => r.g);
        await t.setNow('2026-12-28T17:00:00Z');
        league = await addLeague(t.db, host, { format: 'duel', pool_limit: 'one_per_school' });
        a = await addTeam(t.db, league, await addPlayer(t.db));
        b = await addTeam(t.db, league, await addPlayer(t.db));
        await addGymnasts(t.db, a, [x[0], y[0]]);
        await addGymnasts(t.db, b, [y[1], z[0]]);
        await pair(1, a, b);
        await t.setNow(WEEK_4);
        await expect(ask(a, x[0], y[1])).rejects.toThrow(/school/i);
        expect(await roster(t.db, a)).toEqual([x[0], y[0]]);
        const id = await ask(a, y[0], y[1]);
        await t.db.query('delete from roster_gymnasts where league_member_id = $1 and gymnast_id = $2', [b.id, z[0]]);
        await addGymnasts(t.db, a, [z[0]]);
        expect(await answer(b, id)).toBe('done');
    });

    it('waits while the site is closed', async () => {
        await t.db.query('update site_switch set closed = true where id = 1');
        await expect(ask(a, 1, 4)).rejects.toThrow('closed for an update');
        await t.db.query('update site_switch set closed = false where id = 1');
    });
});

it('comes back with a league’s backup, also when a player is gone', async () => {
    await answer(b, await ask(a, 1, 4));
    await t.value('select league_backups.take($1)', [league.id]);
    await t.value('select league_backups.restore($1)', [league.id]);
    expect(await t.value('select count(*)::int from partner_swaps where league_id = $1', [league.id])).toBe(1);
    await t.db.query('delete from auth.users where id = $1', [b.player.id]);
    // Who made each move isn't what this checks.
    await t.db.query(`update league_backups.copies set data = jsonb_set(data, '{league_transactions}', (select coalesce(jsonb_agg(x - 'actor_id'), '[]') from jsonb_array_elements(data -> 'league_transactions') x)) where league_id = $1`, [league.id]);
    await t.value('select league_backups.restore($1)', [league.id]);
    expect(await t.value('select count(*)::int from partner_swaps where league_id = $1', [league.id])).toBe(0);
    expect(await t.value('select count(*)::int from league_members where id = $1', [a.id])).toBe(1);
});

it('can be undone', async () => {
    await t.db.query(readFileSync(new URL('../../db/migrations/20270328_partner_swaps_UNDO.sql', import.meta.url), 'utf8'));
    expect(await t.value(`select to_regclass('public.partner_swaps')`)).toBeNull();
    await t.db.query(readFileSync(new URL('../../db/migrations/20270328_partner_swaps.sql', import.meta.url), 'utf8'));
});
