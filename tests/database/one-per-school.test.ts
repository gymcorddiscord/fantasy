import { beforeEach, describe, expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

// Made-up data: 10 schools of 30. Gymnasts 1, 11, 21... are from the same school.
const ONE = 'one_per_school';
const school = (id: number) => id % 10;
const allDifferent = (ids: number[]) => new Set(ids.map(school)).size === ids.length;

const t = useDatabase();
let host: Person;

const call = async (who: Person, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const change = (league: any, patch: object) => call(host, 'update_league_settings', league.id, JSON.stringify(patch));

async function setUp(settings: object, players = 1) {
    const league = await addLeague(t.db, host, { pool_limit: ONE, ...settings });
    const teams = [league.host];
    for (let i = 0; i < players; i++) teams.push(await addTeam(t.db, league, await addPlayer(t.db)));
    return { league, teams };
}
beforeEach(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
});

describe('drafts', () => {
    it('the autodraft skips schools a team already has, on its list and after it', async () => {
        const { league, teams } = await setUp({ draft_style: 'autodraft', draft_order: 'snake', roster_size: 10 }, 3);
        await call(host, 'save_draft_list', teams[0].id, [101, 111, 121, 102, 112]);
        await call(host, 'run_autodraft_now', league.id);
        for (const x of teams) {
            const r = await roster(t.db, x);
            expect(r).toHaveLength(10);
            expect(allDifferent(r)).toBe(true);
        }
        expect((await roster(t.db, teams[0])).slice(0, 2)).toEqual([101, 102]);
    });

    it('a live draft refuses a second gymnast from a school, and autopick skips her', async () => {
        const { league, teams } = await setUp({ draft_style: 'live', draft_order: 'fixed', random_draft_order: false });
        await call(host, 'save_draft_list', teams[0].id, [101, 111, 102]);
        await call(host, 'live_draft_start', league.id);
        await call(host, 'live_draft_pick', league.id, 0, 1);
        await call(teams[1].player, 'live_draft_pick', league.id, 1, 11);
        await expect(call(host, 'live_draft_pick', league.id, 2, 21)).rejects.toThrow('Each team can have one gymnast per school, and this one already has Ada Archer');
        expect(await t.value('select n from live_drafts where league_id = $1', [league.id])).toBe(2);
        for (const x of teams) await call(x.player, 'live_draft_set_autopick', league.id, true);
        await t.setNow('2026-12-28T17:30:00Z');
        await t.value('select process_live_drafts()');
        for (const x of teams) {
            const r = await roster(t.db, x);
            expect(r).toHaveLength(5);
            expect(allDifferent(r)).toBe(true);
        }
        expect((await roster(t.db, teams[0])).slice(0, 2)).toEqual([1, 102]);
    });
});

describe('after the draft', () => {
    async function season() {
        const made = await setUp({ draft_style: 'previously_drafted', manual_injury_trades: true });
        await addGymnasts(t.db, made.teams[0], [1, 2, 3, 4, 5]);
        await t.setNow('2027-01-12T17:00:00Z');
        return made;
    }

    it('adding by hand, one or several at once', async () => {
        const { league, teams } = await setUp({ draft_style: 'previously_drafted' });
        const add = (...ids: number[]) => t.as(host, `insert into roster_gymnasts (league_id, league_member_id, gymnast_id) select $1, $2, unnest($3::bigint[])`, [league.id, teams[0].id, ids]);
        await expect(add(1, 11)).rejects.toThrow(/one gymnast per school/);
        await add(1, 2);
        await expect(add(12)).rejects.toThrow(/one gymnast per school/);
        // Another team can still have someone from that school.
        await addGymnasts(t.db, teams[1], [11]);
    });

    it('a claim works when it drops the gymnast from that school', async () => {
        const { league, teams } = await season();
        const claim = (g: number, drop: number, rank: number) =>
            t.as(host, `insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank, status) values ($1, $2, $3, $4, $5, 'pending') returning id`, [league.id, teams[0].id, g, drop, rank]);
        await expect(claim(11, 2, 1)).rejects.toThrow(/already has Ada Archer/);
        const [{ id }] = await claim(11, 1, 1);
        await expect(t.as(host, 'update waiver_claims set drop_gymnast_id = 2 where id = $1', [id])).rejects.toThrow(/one gymnast per school/);
        // Fine when made, but not once the claim above has gone through: the run marks it and carries on.
        await claim(21, 1, 2);
        await claim(16, 2, 3);
        // The other team's claims in the same run still go through.
        await addGymnasts(t.db, teams[1], [6]);
        await t.as(teams[1].player, `insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank, status) values ($1, $2, 26, 6, 1, 'pending')`, [league.id, teams[1].id]);
        await t.setNow('2027-01-14T12:00:00Z');
        await t.value('select process_due_waivers()');
        expect(await roster(t.db, teams[0])).toEqual(expect.arrayContaining([11, 16, 3, 4, 5]));
        expect(await roster(t.db, teams[1])).toEqual([26]);
    });

    it('a claim that stopped fitting is marked, and doesn’t stop the rest', async () => {
        const { league, teams } = await season();
        await t.as(host, `insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank, status) values ($1, $2, 16, 2, 1, 'pending'), ($1, $2, 26, 3, 2, 'pending'), ($1, $2, 17, 4, 3, 'pending')`, [league.id, teams[0].id]);
        await t.setNow('2027-01-14T12:00:00Z');
        await t.value('select process_due_waivers()');
        const { rows } = await t.db.query('select status, result_note from waiver_claims where league_id = $1 order by rank', [league.id]);
        expect(rows[1]).toEqual({ status: 'invalid', result_note: 'You already had a gymnast from that school' });
        expect(new Set(await roster(t.db, teams[0]))).toEqual(new Set([1, 3, 5, 16, 17]));
    });

    it('trade requests and host moves count who is leaving', async () => {
        const { league, teams } = await season();
        await expect(call(host, 'request_trade', league.id, [2], [11], 'hurt her ankle')).rejects.toThrow(/one gymnast per school/);
        await expect(call(host, 'request_trade', league.id, [2, 3], [16, 26], 'hurt her ankle')).rejects.toThrow(/one gymnast per school/);
        await call(host, 'request_trade', league.id, [1], [11], 'hurt her ankle');
        const move = (out: number, g: number) => call(host, 'commissioner_roster_move', league.id, JSON.stringify([{ gymnast_id: out, from_member_id: teams[0].id }, { gymnast_id: g, to_member_id: teams[0].id }]), 'a fix');
        await expect(move(2, 13)).rejects.toThrow(/one gymnast per school/);
        await move(3, 13);
        expect(new Set(await roster(t.db, teams[0]))).toEqual(new Set([1, 2, 4, 5, 13]));
    });
});

describe('choosing it', () => {
    it('is kept in League History', async () => {
        const { league } = await setUp({ draft_style: 'autodraft', pool_limit: null });
        await change(league, { pool_limit: ONE });
        const { rows } = await t.db.query(`select changes from league_transactions where league_id = $1 and kind = 'rules'`, [league.id]);
        expect(rows[0].changes).toEqual([{ what: 'pool_limit', from: null, to: ONE }]);
    });

    it('is refused when a team already has two from one school', async () => {
        const { league, teams } = await setUp({ draft_style: 'previously_drafted', pool_limit: null });
        await addGymnasts(t.db, teams[1], [1, 11]);
        await expect(change(league, { pool_limit: ONE })).rejects.toThrow('A team already has two gymnasts from one school');
    });

    it('needs as many schools as gymnasts on a team, and caps the league so nobody gets stuck', async () => {
        await expect(addLeague(t.db, host, { pool_limit: ONE, roster_size: 11 })).rejects.toThrow('no room for 2 teams of 11');
        expect(await t.value('select pool_teams($1, 10)', [ONE])).toBe(30);
        expect(await t.value('select pool_teams($1, 11)', [ONE])).toBe(0);
    });
});

// Last, because it adds schools and gymnasts the other tests don't expect.
it('stays quick with as many schools and gymnasts as the real site', async () => {
    await t.db.query("insert into ncaa_teams (slug, name, short_name, conference) select 'more-' || n, 'More ' || n, 'More ' || n, 'More' from generate_series(1, 74) n");
    await t.db.query("insert into gymnasts (first_name, last_name, ncaa_team_id, class_year, active) select 'More', n::text, (select id from ncaa_teams where slug = 'more-' || (1 + n % 74)), 'SO', true from generate_series(1, 1500) n");
    const { league, teams } = await setUp({ draft_style: 'autodraft', roster_size: 20 }, 7);
    const from = Date.now();
    await call(host, 'run_autodraft_now', league.id);
    expect(Date.now() - from).toBeLessThan(5000);
    expect(await roster(t.db, teams[7])).toHaveLength(20);
});
