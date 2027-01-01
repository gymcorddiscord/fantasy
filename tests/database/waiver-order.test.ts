import { beforeEach, describe, expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
const people: Person[] = [];
beforeEach(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    people.length = 0;
    for (const n of ['A', 'B', 'C', 'D']) people.push(await addPlayer(t.db, n));
});

/** Four teams that drafted in the order A, B, C, D. */
async function leagueOf(settings = {}) {
    const league = await addLeague(t.db, people[0], settings);
    const teams = [league.host];
    for (const p of people.slice(1)) teams.push(await addTeam(t.db, league, p));
    for (const [i, m] of teams.entries()) await t.db.query('update league_members set draft_position = $1 where id = $2', [i + 1, m.id]);
    const letters = (ids: any[]) => ids.map((id) => 'ABCD'[teams.findIndex((m) => m.id === Number(id))]).join('');
    return { league, teams, order: async () => letters(await t.value('select waiver_base_order($1)', [league.id])), at: async (when: string) => letters(await t.value('select waiver_order_at($1, $2)', [league.id, when])) };
}
/** Just after waivers were due on a Wednesday night. Week 1 locks Friday, January 8, so run 1 is before the Week 2 lock. */
const run = (n: number) => new Date(Date.UTC(2027, 0, 14 + (n - 1) * 7, 5)).toISOString();
const before = (n: number) => new Date(Date.parse(run(n)) - 86400000).toISOString();
const ORDERS = { snake: ['DCBA', 'ABCD', 'DCBA', 'ABCD', 'DCBA'], rotating: ['DCBA', 'CBAD', 'BADC', 'ADCB', 'DCBA'] };

describe('who goes first in waivers', () => {
    it.each(['snake', 'rotating'] as const)('%s starts in reverse draft order and changes every week', async (waiver_first) => {
        const { order, at } = await leagueOf({ waiver_first });
        expect(await order()).toBe('DCBA'); // before the season
        for (const [i, want] of ORDERS[waiver_first].entries()) {
            expect(await at(run(i + 1))).toBe(want);
            await t.setNow(before(i + 1));
            expect(await order()).toBe(want);
            // Due but not run yet: still the same order. Once they've run, the page shows the next ones.
            await t.setNow(run(i + 1));
            expect(await order()).toBe(want);
            await t.value('select process_due_waivers()');
            expect(await order()).toBe(ORDERS[waiver_first][(i + 1) % (waiver_first === 'snake' ? 2 : 4)]);
        }
    });
    it('counts from the league’s first waiver week', async () => {
        const { at } = await leagueOf({ waiver_first: 'snake', waiver_start_week: 5 });
        expect(await at(run(4))).toBe('DCBA');
        expect(await at(run(5))).toBe('ABCD');
    });
    it('goes by the standings in leagues made before hosts could choose, and by what the host of a new one picks', async () => {
        const { league, order } = await leagueOf();
        expect(league.waiver_first).toBe('standings');
        await t.setNow(before(2));
        expect(await order()).toBe('DCBA');
        await t.as(people[0], `select update_league_settings($1, '{"waiver_first": "snake"}')`, [league.id]);
        expect(await order()).toBe('ABCD');
        expect(await t.value(`select changes from league_transactions where league_id = $1 and kind = 'rules'`, [league.id])).toEqual([{ what: 'waiver_first', from: 'standings', to: 'snake' }]);
        await expect(t.as(people[1], `select update_league_settings($1, '{"waiver_first": "rotating"}')`, [league.id])).rejects.toThrow(/Only the league host/);
        await expect(t.as(people[0], `select update_league_settings($1, '{"waiver_first": "me"}')`, [league.id])).rejects.toThrow(/leagues_waiver_first_check/);
    });
    it('puts back a league copy from before hosts could choose', async () => {
        const { league, order } = await leagueOf({ waiver_first: 'snake' });
        await t.db.query('update leagues set waiver_first = null where id = $1', [league.id]);
        await t.setNow(before(2));
        expect(await order()).toBe('DCBA');
    });
    it('keeps players away from the functions behind it', async () => {
        const { league } = await leagueOf({ waiver_first: 'snake' });
        await expect(t.as(people[1], 'select waiver_order_at($1, now())', [league.id])).rejects.toThrow(/permission denied/);
        await expect(t.as(people[1], 'select waiver_due_at($1)', [league.id])).rejects.toThrow(/permission denied/);
        await expect(t.as(people[1], 'select waiver_standings_order($1)', [league.id])).rejects.toThrow(/permission denied/);
        await expect(t.as(people[1], `update leagues set waiver_first = 'rotating' where id = $1`, [league.id]).then(() => t.value('select waiver_first from leagues where id = $1', [league.id]))).resolves.toBe('snake');
    });
    it.each([
        ['on time', '2027-01-21T05:00:00Z'],
        ['two days late, after the next lock', '2027-01-23T05:00:00Z']
    ])('a run gives the gymnast to whoever is first that week: %s', async (_, when) => {
        const { league, teams } = await leagueOf({ waiver_first: 'snake' });
        for (const [i, m] of teams.entries()) await addGymnasts(t.db, m, [1, 2, 3, 4, 5].map((g) => g + i * 10));
        await t.setNow('2027-01-19T17:00:00Z');
        for (const [i, m] of teams.entries()) await t.as(people[i], 'insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank) values ($1, $2, 100, $3, 1)', [league.id, m.id, 5 + i * 10]);
        await t.setNow(when);
        await t.value('select process_due_waivers()');
        expect(Number(await t.value(`select league_member_id from waiver_claims where league_id = $1 and status = 'won'`, [league.id]))).toBe(teams[0].id);
    });
    it.each([
        ['early', '2027-01-19T17:00:00Z'],
        ['when it’s overdue', '2027-01-21T05:02:00Z']
    ])('a run the host starts %s uses that week’s order', async (_, when) => {
        const { league, teams } = await leagueOf({ waiver_first: 'rotating' });
        for (const [i, m] of teams.entries()) await addGymnasts(t.db, m, [1, 2, 3, 4, 5].map((g) => g + i * 10));
        await t.setNow('2027-01-19T17:00:00Z');
        for (const [i, m] of teams.entries()) await t.as(people[i], 'insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank) values ($1, $2, 100, $3, 1)', [league.id, m.id, 5 + i * 10]);
        await t.setNow(when);
        await t.as(people[0], 'select process_waivers_now($1, gen_random_uuid())', [league.id]);
        expect(Number(await t.value(`select league_member_id from waiver_claims where league_id = $1 and status = 'won'`, [league.id]))).toBe(teams[2].id);
    });
});
