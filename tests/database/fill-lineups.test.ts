import { beforeEach, describe, expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer, addTeam, putUp, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
/** Weeks lock Fridays at 9 AM Eastern: Week 2 on Jan 15, Week 4 on Jan 29. */
const lock = (week: number, plusHours = 0) => new Date(Date.UTC(2027, 0, 8 + 7 * (week - 1), 14, 0, 5) + plusHours * 3600e3).toISOString();
const fill = () => t.value('select process_missed_lineups()');
const EVENTS = ['vault', 'bars', 'beam', 'floor'];
const PICKS = [21, 22, 23, 24, 25];
let host: Person, player: Person, league: any, team: any;

/** A Duel league drafted before the season. The host set every vault, the player nothing. */
async function start(settings = {}) {
    await t.setNow('2026-12-28T17:00:00Z');
    await t.db.query('delete from leagues');
    await t.db.query(`update inactive_team_rule set counts_from = '2026-12-23'`);
    host = await addPlayer(t.db, 'Host');
    player = await addPlayer(t.db, 'Player');
    league = await addLeague(t.db, host, { format: 'duel', max_teams: 4, ...settings });
    team = await addTeam(t.db, league, player);
    await addGymnasts(t.db, league.host, [11, 12, 13, 14, 15]);
    await addGymnasts(t.db, team, PICKS);
    for (let w = 1; w <= 8; w++) await putUp(t.db, league.host, w, 'vault', [11]);
    // Known averages and events, so the right picks are clear.
    await t.db.query('delete from scores where gymnast_id = any ($1)', [PICKS]);
    await t.db.query(`update gymnasts set injury_status = 'healthy', competes_vault = true, competes_bars = true, competes_beam = true, competes_floor = true where id = any ($1)`, [PICKS]);
    for (const [i, id] of PICKS.entries()) for (const e of EVENTS) await score(id, e, 2026, 5, 9.9 - i / 10);
}
const score = (id: number, event: string, season: number, week: number, value: number) =>
    t.db.query(`insert into scores (gymnast_id, event, season_year, week_number, score, meet_date) values ($1, $2, $3, $4, $5, make_date($3, 1, 2) + $4 * 7)`, [id, event, season, week, value]);
const up = async (who: any, week: number, event = 'vault') =>
    (await t.db.query('select gymnast_id::int as id, filled from lineup_selections where league_member_id = $1 and season_year = 2027 and week_number = $2 and event = $3 order by id', [who.id, week, event])).rows;
const ids = async (who: any, week: number, event = 'vault') => (await up(who, week, event)).map((r: any) => r.id);

// Everything the tests change goes back, because the test files share one database.
beforeEach(() => start());

describe('a missed lineup in a Versus or Duel league', () => {
    it.each(['duel', 'versus'])('is filled in once the week locks, not before (%s)', async (format) => {
        await start(format === 'versus' ? { format, side_names: ['Sun', 'Moon'] } : {});
        await t.setNow(lock(2, -1));
        await fill();
        expect(await ids(team, 2)).toEqual([]);
        await expect(t.value('select fill_missed_lineups($1, 2027, 2)', [league.id])).rejects.toThrow(/hasn't locked/);
        await t.setNow(lock(2));
        await fill();
        for (const e of EVENTS) expect(await up(team, 2, e)).toEqual([21, 22, 23].map((id) => ({ id, filled: true })));
        expect(await ids(team, 3)).toEqual([]);
        // The host's own pick stays the only one on vault. The other three events were empty.
        expect(await up(league.host, 2)).toEqual([{ id: 11, filled: false }]);
        expect((await ids(league.host, 2, 'bars')).length).toBeGreaterThan(0);
        expect(await fill()).toBe(0);
    });
    it('leaves out injured gymnasts, a bye week and events she doesn’t do, and puts freshmen last', async () => {
        await t.db.query(`update gymnasts set injury_status = 'short_term' where id = 21`);
        await t.db.query('update gymnasts set competes_vault = false where id = 22');
        await t.db.query('delete from scores where gymnast_id = 23');
        await t.db.query('update gymnasts set competes_vault = false, competes_bars = false, competes_beam = false, competes_floor = false where id = 23');
        await t.setNow(lock(2));
        await fill();
        expect(await ids(team, 2, 'vault')).toEqual([23, 24, 25]);
        expect(await ids(team, 2, 'bars')).toEqual([22, 24, 25]);

        await start();
        const { rows: meets } = await t.db.query(`delete from ncaa_meet_teams mt using ncaa_meets n, gymnasts g where n.id = mt.meet_id and n.week_number = 2 and n.season_year = 2027 and g.id = 21 and mt.ncaa_team_id = g.ncaa_team_id returning mt.*`);
        const away = (await t.db.query('select id::int from gymnasts where ncaa_team_id = (select ncaa_team_id from gymnasts where id = 21) and id = any ($1)', [PICKS])).rows.map((r: any) => r.id);
        await t.setNow(lock(2));
        await fill();
        for (const m of meets) await t.db.query('insert into ncaa_meet_teams select * from jsonb_populate_record(null::ncaa_meet_teams, $1)', [m]);
        const picked = await ids(team, 2);
        expect(picked.filter((id: number) => away.includes(id))).toEqual([]);
        expect(picked).toHaveLength(Math.min(3, 5 - away.length));
    });
    it('goes by this season’s scores from earlier weeks, never the week itself', async () => {
        await score(25, 'vault', 2027, 1, 9.95);
        await score(24, 'vault', 2027, 2, 10);
        await t.setNow(lock(2, 60));
        await fill();
        expect(await ids(team, 2)).toEqual([21, 22, 25]);
    });
    it('puts everyone up when there’s a spot for each', async () => {
        await start({ up_count: 5 });
        await t.db.query(`update gymnasts set injury_status = 'long_term' where id = 21`);
        await t.setNow(lock(2));
        await fill();
        expect(await ids(team, 2)).toEqual(PICKS);
    });
    it('uses the number up the week was played with, even if the host changes it after the lock', async () => {
        await t.setNow(lock(2, 1));
        await t.db.query('update leagues set up_count = 4 where id = $1', [league.id]);
        await t.db.query('delete from league_scoring_periods where league_id = $1', [league.id]);
        await t.db.query('insert into league_scoring_periods (league_id, season_year, from_week, up_count, count_score) values ($1, 2027, 1, 3, 2), ($1, 2027, 3, 4, 2)', [league.id]);
        await fill();
        expect(await ids(team, 2)).toEqual([21, 22, 23]);
    });
    it('is on time after the clocks change', async () => {
        await t.setNow('2027-03-19T13:02:00Z');
        expect(await fill()).toBeGreaterThan(0);
        expect(await ids(team, 11)).toHaveLength(3);
    });
    it('a player saving next week’s lineup at the same moment doesn’t clash with it', async () => {
        await t.setNow(lock(2));
        // Every save takes the team's lock first and touches the league second. The pause puts the fill-in right between the two.
        const save = t.together([{ who: player, sql: `select pg_advisory_xact_lock(hashtext('replace_lineups'), ${team.id}); select pg_sleep(1); insert into lineup_selections (league_id, league_member_id, gymnast_id, event, season_year, week_number) values (${league.id}, ${team.id}, 21, 'vault', 2027, 3)` }]);
        await new Promise((r) => setTimeout(r, 400));
        expect(await fill()).toBeGreaterThan(0);
        const [saved] = await save;
        expect(saved).toMatchObject({ status: 'fulfilled' });
        expect(await ids(team, 2)).toEqual([21, 22, 23]);
        expect(await ids(team, 3)).toEqual([21]);
    });
    it('catches up after an outage for 72 hours, then leaves the week alone', async () => {
        await t.setNow(lock(2, 73));
        expect(await fill()).toBe(0);
        await t.setNow(lock(3, 71));
        expect(await fill()).toBeGreaterThan(0);
        expect(await ids(team, 2)).toEqual([]);
        expect(await ids(team, 3)).toEqual([21, 22, 23]);
    });
    it('skips gymnasts who joined after the lock, and weeks before the league starts', async () => {
        await t.db.query('update roster_gymnasts set created_at = $2 where league_member_id = $1 and gymnast_id = 21', [team.id, lock(2, 1)]);
        await t.db.query('update leagues set first_week = 2 where id = $1', [league.id]);
        await t.setNow(lock(1, 1));
        expect(await fill()).toBe(0);
        await t.setNow(lock(2, 2));
        await fill();
        expect(await ids(team, 2)).toEqual([22, 23, 24]);
    });
    it('never removes or warns the team', async () => {
        for (let w = 1; w <= 5; w++) {
            await t.setNow(lock(w, 25));
            await t.value('select process_inactive_teams()');
        }
        expect(await roster(t.db, team)).toEqual(PICKS);
        expect(await t.as(player, 'select * from inactive_teams($1)', [league.id])).toEqual([]);
    });
});

it('other leagues are left alone', async () => {
    await start({ format: 'solo' });
    await t.setNow(lock(2));
    expect(await fill()).toBe(0);
    expect(await ids(team, 2)).toEqual([]);
});

it('players can’t run it, or mark or change picks as the site’s', async () => {
    await t.setNow(lock(2, -5));
    const pick = (extra: string, value: string) => `insert into lineup_selections (league_id, league_member_id, gymnast_id, event, season_year, week_number${extra}) values (${league.id}, ${team.id}, 21, 'vault', 2027, 2${value})`;
    await expect(t.as(player, pick(', filled', ', true'))).rejects.toThrow(/permission denied/);
    await t.as(player, pick('', ''));
    expect(await up(team, 2)).toEqual([{ id: 21, filled: false }]);
    await expect(t.as(player, 'update lineup_selections set filled = true')).rejects.toThrow(/permission denied/);
    await expect(t.as(player, 'select process_missed_lineups()')).rejects.toThrow(/permission denied/);
    await expect(t.as(player, `select fill_missed_lineups(${league.id}, 2027, 1)`)).rejects.toThrow(/permission denied/);
    await t.as(player, `select replace_lineups($1, 2027, array[3], '[{"gymnast_id": 22, "event": "beam"}]')`, [team.id]);
    expect(await ids(team, 3, 'beam')).toEqual([22]);
});
