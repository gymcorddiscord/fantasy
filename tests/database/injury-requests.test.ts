import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person, bo: Person, league: any, b: any, mine: number[], free: number[];

/** A league that drafted here before Week 1. The first gymnast on Bo's team is out long term, the second day to day, the third left her school. */
async function setUp(patch: object = {}, drafted = true) {
    await t.setNow('2027-01-02T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
    bo = await addPlayer(t.db, 'Bo');
    league = await addLeague(t.db, host, { draft_style: 'live', roster_size: 5, manual_injury_trades: true, ...patch });
    b = await addTeam(t.db, league, bo);
    const ids = (await t.db.query(`select id::int from gymnasts where active and injury_status = 'healthy' order by id limit 12`)).rows.map((r: any) => r.id);
    mine = ids.slice(0, 5);
    free = ids.slice(5);
    await t.db.query(`select set_config('gymcord.live_draft', 'on', false)`);
    await addGymnasts(t.db, b, mine);
    await t.db.query(`select set_config('gymcord.live_draft', '', false)`);
    if (drafted) await t.db.query('update leagues set autodraft_completed_at = now() where id = $1', [league.id]);
    await t.db.query(`update gymnasts set injury_status = 'long_term' where id = $1`, [mine[0]]);
    await t.db.query(`update gymnasts set injury_status = 'short_term' where id = $1`, [mine[1]]);
    await t.db.query('update gymnasts set active = false where id = $1', [mine[2]]);
}
const ask = async (drops: number[], adds: number[]) => (await t.as(bo, 'select request_trade($1, $2, $3, $4) as v', [league.id, drops, adds, 'Injured']))[0].v;
const approve = async (id: unknown) => (await t.as(host, 'select review_trade_request($1, true, null) as v', [id]))[0].v;

describe('before Week 1 locks', () => {
    it('an injured gymnast can be replaced once the host says yes', async () => {
        await setUp();
        const id = await ask([mine[0]], [free[0]]);
        expect(await roster(t.db, b)).toContain(mine[0]);
        expect(await approve(id)).toBe('approved');
        const now = await roster(t.db, b);
        expect(now).toContain(free[0]);
        expect(now).not.toContain(mine[0]);
    });

    it('so can someone out day to day, or who left her school', async () => {
        await setUp();
        await ask([mine[1]], [free[0]]);
        await ask([mine[2]], [free[1]]);
    });

    it('nobody else, also in a league that takes any reason later', async () => {
        await setUp({ any_reason_swaps: true });
        await expect(ask([mine[3]], [free[0]])).rejects.toThrow("isn't marked injured");
        await expect(ask([mine[0], mine[3]], [free[0], free[1]])).rejects.toThrow("isn't marked injured");
        await expect(ask([], [free[0]])).rejects.toThrow('has to replace an injured one');
        await expect(ask([mine[0]], [free[0], free[1]])).rejects.toThrow('has to replace an injured one');
    });

    it('a league for season-ending injuries only takes those', async () => {
        await setUp({ season_ending_only: true });
        await expect(ask([mine[1]], [free[0]])).rejects.toThrow("isn't marked injured");
        await ask([mine[0]], [free[0]]);
        await ask([mine[2]], [free[1]]);
    });

    it('in a school wheel league she still comes from the same school', async () => {
        await setUp({ draft_wheel: 'school' });
        const school = (id: number) => t.value('select ncaa_team_id::int from gymnasts where id = $1', [id]);
        const s = await school(mine[0]);
        const other = (await t.db.query('select id::int from gymnasts g where active and ncaa_team_id <> $1 and not exists (select 1 from roster_gymnasts r where r.gymnast_id = g.id and r.league_id = $2) limit 1', [s, league.id])).rows[0].id;
        const same = (await t.db.query('select id::int from gymnasts g where active and ncaa_team_id = $1 and not exists (select 1 from roster_gymnasts r where r.gymnast_id = g.id and r.league_id = $2) limit 1', [s, league.id])).rows[0].id;
        await expect(ask([mine[0]], [other])).rejects.toThrow();
        expect(await approve(await ask([mine[0]], [same]))).toBe('approved');
    });

    it.each([
        ['the draft isn’t done', {}, false],
        ['the league drafted somewhere else', { draft_style: 'previously_drafted' }, false],
        ['new gymnasts come off a wheel', { draft_wheel: 'gymnast' }, true]
    ])('not when %s', async (_, patch, drafted) => {
        await setUp(patch, drafted);
        await expect(ask([mine[0]], [free[0]])).rejects.toThrow('Trades open when Week 1 locks');
    });

    it('the new gymnast can\u2019t leave the team without something every team needs', async () => {
        const ids = (await t.db.query(`select id::int from gymnasts where active and injury_status = 'healthy' order by id limit 12`)).rows.map((r: any) => r.id);
        await t.db.query(`update gymnasts set class_year = case when id = any ($2) then 'SR' else 'JR' end where id = any ($1)`, [ids, [ids[0], ids[6]]]);
        await setUp({ every_team: ['class:SR'] });
        expect([mine[0], free[1]]).toEqual([ids[0], ids[6]]);
        await expect(ask([mine[0]], [free[0]])).rejects.toThrow('This would leave the team without a senior');
        expect(await approve(await ask([mine[0]], [free[1]]))).toBe('approved');
        // Someone who isn't the team's only senior can be replaced by anyone.
        await ask([mine[1]], [free[0]]);
    });

    it('not when the host has injury trades off, or for someone outside the league', async () => {
        await setUp({ manual_injury_trades: false });
        await expect(ask([mine[0]], [free[0]])).rejects.toThrow('waiver claims');
        const cy = await addPlayer(t.db, 'Cy');
        await expect(t.as(cy, 'select request_trade($1, $2, $3, $4)', [league.id, [mine[0]], [free[0]], 'Injured'])).rejects.toThrow('not in this league');
    });
});

describe('a team that drafted here can’t drop anyone itself', () => {
    const drop = (g: number) => t.as(bo, 'delete from roster_gymnasts where league_member_id = $1 and gymnast_id = $2', [b.id, g]);

    it('healthy or injured, but it can leave the league', async () => {
        await setUp();
        await expect(drop(mine[3])).rejects.toThrow('Rosters lock after the draft');
        await expect(drop(mine[0])).rejects.toThrow('Rosters lock after the draft');
        await t.as(bo, 'delete from league_members where id = $1', [b.id]);
        expect(await roster(t.db, b)).toEqual([]);
        await expect(t.as(bo, 'select join_league($1, $2, $3, $4)', [league.join_code, 'Again', '#dc2626', '#f5f5fa'])).rejects.toThrow('Ask your league host to let you rejoin');
    });

    it('someone who joins late can still fill a team, and the host can move anyone', async () => {
        await setUp();
        const cy = await addPlayer(t.db, 'Cy');
        await t.as(cy, 'select join_league($1, $2, $3, $4)', [league.join_code, 'Late Team', '#dc2626', '#f5f5fa']);
        const id = await t.value('select id::int from league_members where user_id = $1 and league_id = $2', [cy.id, league.id]);
        await t.as(cy, 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, $3)', [league.id, id, free[3]]);
        await t.as(host, 'select commissioner_roster_move($1, $2, $3)', [league.id, JSON.stringify([{ gymnast_id: mine[3], from_member_id: b.id, to_member_id: null }]), 'By hand']);
        expect(await roster(t.db, b)).not.toContain(mine[3]);
    });

    it('leagues that aren’t drafted yet, or drafted somewhere else, stay as they were', async () => {
        await setUp({ draft_style: 'previously_drafted' }, false);
        await drop(mine[3]);
        expect(await roster(t.db, b)).not.toContain(mine[3]);
    });
});

it('once Week 1 locks, everything is as before', async () => {
    await setUp({ any_reason_swaps: true });
    await t.setNow('2027-01-11T17:00:00Z');
    expect(await approve(await ask([mine[3]], [free[0]]))).toBe('approved');
});

it('can be undone, and put back', async () => {
    const file = (x: string) => t.db.query(readFileSync(new URL(`../../db/migrations/20270509_injury_requests${x}.sql`, import.meta.url), 'utf8'));
    await file('_UNDO');
    await setUp();
    await expect(ask([mine[0]], [free[0]])).rejects.toThrow('Trades open when the season starts');
    await file('');
    await setUp();
    await ask([mine[0]], [free[0]]);
});
