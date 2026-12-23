import { beforeEach, describe, expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

// Made-up data: gymnast 4, 8, 12... are the 75 freshmen. "Conference 1" is schools 3, 6 and 9, so 90 gymnasts.
const FRESHMEN = 'freshmen';
const CONF = 'conference:Conference 1';
const isFreshman = (id: number) => id % 4 === 0;
const inConference = (id: number) => [3, 6, 9].includes(((id - 1) % 10) + 1);

const t = useDatabase();
let host: Person;

const call = async (who: Person, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const change = (league: any, patch: object) => call(host, 'update_league_settings', league.id, JSON.stringify(patch));
const limitOf = (league: any) => t.value('select pool_limit from leagues where id = $1', [league.id]);

async function setUp(settings: object, players = 1) {
    const league = await addLeague(t.db, host, settings);
    const teams = [league.host];
    for (let i = 0; i < players; i++) teams.push(await addTeam(t.db, league, await addPlayer(t.db)));
    return { league, teams };
}
beforeEach(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
});

describe('autodraft', () => {
    it.each([[FRESHMEN, isFreshman], [CONF, inConference]] as const)('%s: skips the rest of a draft list, and fills teams from the pool', async (limit, fits) => {
        const { league, teams } = await setUp({ draft_style: 'autodraft', draft_order: 'snake', pool_limit: limit, roster_size: 10 }, 2);
        // The list starts with people outside the pool, then two in it.
        const outside = [1, 2, 5, 7];
        const inside = [24, 36, 56, 96].filter(fits).slice(0, 2);
        await call(host, 'save_draft_list', teams[0].id, [...outside, ...inside]);
        await call(host, 'run_autodraft_now', league.id);
        for (const x of teams) {
            const r = await roster(t.db, x);
            expect(r).toHaveLength(10);
            expect(r.every(fits)).toBe(true);
        }
        expect((await roster(t.db, teams[0])).slice(0, inside.length)).toEqual(inside);
    });

    it('freshmen with no list: best club all-around first, Level 10 before Level 9, healthy before injured', async () => {
        await t.db.query('create temp table kept as select id, season_average, injury_status from gymnasts');
        await t.db.query("insert into gymnast_club_highs (gymnast_id, level, aa, source_url) values (300, '10', 39.1, 'x'), (200, '10', 38.5, 'x'), (100, '9', 39.6, 'x'), (4, '10', 39.9, 'x')");
        await t.db.query("update gymnasts set season_average = null where id % 4 = 0");
        await t.db.query("update gymnasts set injury_status = 'long_term' where id = 4");
        const { league, teams } = await setUp({ draft_style: 'autodraft', draft_order: 'fixed', pool_limit: FRESHMEN });
        await call(host, 'run_autodraft_now', league.id);
        expect([(await roster(t.db, teams[0])).slice(0, 2), (await roster(t.db, teams[1]))[0]]).toEqual([[300, 100], 200]);
        const live = await setUp({ draft_style: 'live', draft_order: 'snake', pool_limit: FRESHMEN });
        await call(host, 'live_draft_start', live.league.id);
        await call(host, 'live_draft_set_autopick', live.league.id, true);
        await t.setNow('2026-12-28T17:01:30Z');
        await t.value('select process_live_drafts()');
        expect((await roster(t.db, live.teams[0]))[0]).toBe(300);
        await t.db.query('update gymnasts g set season_average = k.season_average, injury_status = k.injury_status from kept k where k.id = g.id');
    });

    it('without a limit, works as before', async () => {
        const { league, teams } = await setUp({ draft_style: 'autodraft', draft_order: 'fixed' });
        await call(host, 'run_autodraft_now', league.id);
        expect(await roster(t.db, teams[0])).toEqual([1, 3, 5, 7, 9]);
    });
});

describe('live draft', () => {
    it('refuses a pick outside the pool, and autopick stays in it', async () => {
        const { league, teams } = await setUp({ draft_style: 'live', draft_order: 'snake', pool_limit: FRESHMEN });
        await call(host, 'save_draft_list', teams[0].id, [1, 2, 40]);
        await call(host, 'live_draft_start', league.id);
        await expect(call(host, 'live_draft_pick', league.id, 0, 1)).rejects.toThrow(/isn't in this league's draft pool/);
        expect(await t.value('select n from live_drafts where league_id = $1', [league.id])).toBe(0);
        await call(teams[1].player, 'live_draft_sync', league.id);
        await t.setNow('2026-12-28T17:01:30Z');
        await t.value('select process_live_drafts()');
        expect((await roster(t.db, teams[0]))[0]).toBe(40);
        await call(teams[1].player, 'live_draft_pick', league.id, 1, 44);
        await call(teams[1].player, 'live_draft_pick', league.id, 2, 48);
        await expect(change(league, { pool_limit: '' })).rejects.toThrow(/draft has started/);
    });

    it('autopick finishes a whole draft inside the pool', async () => {
        const { league, teams } = await setUp({ draft_style: 'live', draft_order: 'snake', pool_limit: FRESHMEN });
        await call(host, 'live_draft_start', league.id);
        for (const x of teams) await call(x.player, 'live_draft_set_autopick', league.id, true);
        await t.setNow('2026-12-28T17:30:00Z');
        await t.value('select process_live_drafts()');
        for (const x of teams) {
            const r = await roster(t.db, x);
            expect(r).toHaveLength(5);
            expect(r.every(isFreshman)).toBe(true);
        }
    });
});

it('teams drafted elsewhere, waiver claims, requests and host moves follow the limit too', async () => {
    const { league, teams } = await setUp({ draft_style: 'previously_drafted', pool_limit: FRESHMEN, manual_injury_trades: true });
    const add = (g: number) => t.as(host, 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, $3)', [league.id, teams[0].id, g]);
    await expect(add(1)).rejects.toThrow('Ada Archer isn\'t in this league\'s draft pool');
    for (const g of [4, 8, 12, 16, 20]) await add(g);
    await t.setNow('2027-01-12T17:00:00Z');
    const claim = (g: number) => t.as(host, `insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank, status) values ($1, $2, $3, 4, 1, 'pending')`, [league.id, teams[0].id, g]);
    await expect(claim(1)).rejects.toThrow(/draft pool/);
    await claim(24);
    await expect(call(host, 'request_trade', league.id, [8], [1], 'hurt her ankle')).rejects.toThrow(/draft pool/);
    await call(host, 'request_trade', league.id, [8], [28], 'hurt her ankle');
    const move = (g: number) => call(host, 'commissioner_roster_move', league.id, JSON.stringify([{ gymnast_id: 12, from_member_id: teams[0].id }, { gymnast_id: g, to_member_id: teams[0].id }]), 'a fix');
    await expect(move(1)).rejects.toThrow(/draft pool/);
    await move(32);
    expect(await roster(t.db, teams[0])).toEqual([4, 8, 16, 20, 32]);
});

describe('changing the limit', () => {
    it('is only for the host, is kept in League History, and can be turned off', async () => {
        const { league, teams } = await setUp({ draft_style: 'autodraft' });
        await expect(call(teams[1].player, 'update_league_settings', league.id, `{"pool_limit": "freshmen"}`)).rejects.toThrow(/Only the league host/);
        await change(league, { pool_limit: CONF });
        expect(await limitOf(league)).toBe(CONF);
        await change(league, { name: 'Other setting' });
        expect(await limitOf(league)).toBe(CONF);
        await change(league, { pool_limit: '' });
        expect(await limitOf(league)).toBeNull();
        const { rows } = await t.db.query(`select changes from league_transactions where league_id = $1 and kind = 'rules' order by id`, [league.id]);
        expect(rows[0].changes).toEqual([{ what: 'pool_limit', from: null, to: CONF }]);
    });

    it('stops once the autodraft ran, or once Week 1 locks for a draft held elsewhere', async () => {
        const auto = await setUp({ draft_style: 'autodraft' });
        await call(host, 'run_autodraft_now', auto.league.id);
        await expect(change(auto.league, { pool_limit: FRESHMEN })).rejects.toThrow(/draft has started/);
        const own = await setUp({ draft_style: 'previously_drafted', pool_limit: FRESHMEN });
        await t.setNow('2027-01-12T17:00:00Z');
        await expect(change(own.league, { pool_limit: '' })).rejects.toThrow(/Week 1 has locked/);
        await change(own.league, { name: 'Still works' });
    });

    it('can’t shut out someone who’s already on a team', async () => {
        const { league, teams } = await setUp({ draft_style: 'previously_drafted' });
        await addGymnasts(t.db, teams[1], [4, 1]);
        await expect(change(league, { pool_limit: FRESHMEN })).rejects.toThrow('Ada Archer is already on a team');
    });

    it('refuses anything that isn’t a real limit', async () => {
        const { league } = await setUp({ draft_style: 'autodraft' });
        for (const bad of ['conference:Nowhere', 'conference:', 'seniors']) await expect(change(league, { pool_limit: bad })).rejects.toThrow(/Pick a conference/);
    });
});

describe('a pool that’s too small', () => {
    it('can’t be chosen, also by asking for bigger teams', async () => {
        await expect(addLeague(t.db, host, { pool_limit: FRESHMEN, roster_size: 40 })).rejects.toThrow('75 gymnasts. 2 teams of 40 need 80');
        const { league } = await setUp({ draft_style: 'autodraft', pool_limit: FRESHMEN, roster_size: 20 }, 2);
        await expect(change(league, { roster_size: 26 })).rejects.toThrow('75 gymnasts. 3 teams of 26 need 78');
        await change(league, { roster_size: 25 });
    });

    it('fills the league, also on Discord', async () => {
        const { league } = await setUp({ draft_style: 'autodraft', pool_limit: FRESHMEN, roster_size: 25, max_teams: 10 }, 2);
        await expect(addTeam(t.db, league, await addPlayer(t.db))).rejects.toThrow('This league is full');
        expect(await t.value(`select discord_league_state($1) -> 'league' ->> 'max_teams'`, [league.id])).toBe('3');
    });
});

it('a full draft with a limit stays quick', async () => {
    const { league } = await setUp({ draft_style: 'autodraft', draft_order: 'snake', pool_limit: CONF, roster_size: 15 }, 5);
    const start = performance.now();
    await call(host, 'run_autodraft_now', league.id);
    expect(performance.now() - start).toBeLessThan(5000);
});

// Last, because it adds gymnasts the other tests don't expect.
describe('speed', () => {
    it('stays quick with as many gymnasts as the real site', async () => {
        await t.db.query("insert into gymnasts (first_name, last_name, ncaa_team_id, class_year, active) select 'More', n::text, (select min(id) from ncaa_teams) + n % 10, (array['FR', 'SO', 'JR', 'SR'])[1 + n % 4], true from generate_series(1, 1500) n");
        for (const limit of [null, FRESHMEN, CONF]) {
            const { league } = await setUp({ draft_style: 'autodraft', roster_size: 20, pool_limit: limit }, 7);
            const from = Date.now();
            await call(host, 'run_autodraft_now', league.id);
            expect(Date.now() - from).toBeLessThan(5000);
        }
    });
});
