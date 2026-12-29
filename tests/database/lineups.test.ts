import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { computeWeekBreakdown, type Event, type SelectionMap } from '../../frontend/src/lib/lineups';
import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
const WEEK_4_OPEN = '2027-01-26T17:00:00Z';
const ROSTER = [11, 12, 13, 14, 15];

let host: Person, rival: Person, league: any, mine: any, theirs: any;

beforeEach(() => t.setNow(WEEK_4_OPEN));
beforeAll(async () => {
    await t.setNow(WEEK_4_OPEN);
    host = await addPlayer(t.db, 'Host');
    rival = await addPlayer(t.db, 'Rival');
    league = await addLeague(t.db, host); // 5 on a roster, 3 up, 2 count
    mine = league.host;
    theirs = await addTeam(t.db, league, rival);
    await addGymnasts(t.db, mine, ROSTER);
    await addGymnasts(t.db, theirs, [21, 22, 23]);
});

const putUpAs = (who: Person | null, team: any, gymnast: number, week: number, event = 'vault') =>
    t.as(who, 'insert into lineup_selections (league_id, league_member_id, gymnast_id, event, season_year, week_number) values ($1, $2, $3, $4, 2027, $5)', [league.id, team.id, gymnast, event, week]);

describe('changing a lineup', () => {
    it('works for your own team in an open week', async () => {
        await putUpAs(host, mine, 11, 5);
        expect(await t.value('select count(*)::int from lineup_selections where league_member_id = $1 and week_number = 5', [mine.id])).toBe(1);
    });
    it('is refused once the week has locked', async () => {
        await expect(putUpAs(host, mine, 12, 3)).rejects.toThrow(/row-level security/);
        await t.setNow('2027-01-29T13:59:30Z');
        await putUpAs(host, mine, 12, 4, 'beam');
        await t.setNow('2027-01-29T14:00:05Z');
        await expect(putUpAs(host, mine, 13, 4, 'beam')).rejects.toThrow(/row-level security/);
        expect(await t.as(host, 'delete from lineup_selections where league_member_id = $1 and week_number = 4 returning id', [mine.id])).toEqual([]);
    });
    it('is refused for another team, for a gymnast you don’t have, and when logged out', async () => {
        await expect(putUpAs(host, theirs, 21, 5)).rejects.toThrow(/row-level security/);
        await expect(putUpAs(host, mine, 21, 5)).rejects.toThrow('Your team just changed');
        await expect(putUpAs(null, mine, 11, 6)).rejects.toThrow(/permission denied/);
    });
    it('stops at the league’s limit on each event', async () => {
        for (const g of [11, 12, 13]) await putUpAs(host, mine, g, 6);
        await expect(putUpAs(host, mine, 14, 6)).rejects.toThrow('Only 3 gymnasts can be up on vault each week');
        await putUpAs(host, mine, 14, 6, 'bars');
    });
    it('stops at that limit when picks arrive at the same moment', async () => {
        const sql = 'insert into lineup_selections (league_id, league_member_id, gymnast_id, event, season_year, week_number) values ($1, $2, $3, $4, 2027, 11)';
        const tries = await t.together(ROSTER.map((g) => ({ who: host, sql, params: [league.id, mine.id, g, 'floor'] })));
        expect(tries.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
        expect(await t.value('select count(*)::int from lineup_selections where league_member_id = $1 and week_number = 11', [mine.id])).toBe(3);
    });
    it('is refused after the lock with a test date, even one a few seconds back', async () => {
        await t.setNow('2027-01-29T14:00:20Z');
        await t.as(host, `select set_time_travel('2027-01-29T13:59:40Z')`);
        const late = t.as(host, `insert into lineup_selections (league_id, league_member_id, gymnast_id, event, season_year, week_number) values ($1, $2, 14, 'floor', 2027, 4)`, [league.id, mine.id], { testSite: true });
        await expect(late).rejects.toThrow(/look-only/);
        await t.as(host, 'select set_time_travel(null)');
    });
    it('is refused for a week that isn’t in the season', async () => {
        await expect(putUpAs(host, mine, 11, 21)).rejects.toThrow(/isn't part of this season|row-level security/);
    });
    it('replaces whole weeks in one step, or not at all', async () => {
        const replace = (weeks: number[], picks: { gymnast_id: number; event: string }[]) => t.as(host, 'select replace_lineups($1, 2027, $2, $3)', [mine.id, weeks, JSON.stringify(picks)]);
        const saved = () => t.value(`select string_agg(week_number || ':' || gymnast_id, ' ' order by week_number, gymnast_id) from lineup_selections where league_member_id = $1 and week_number in (7, 8)`, [mine.id]);
        await replace([7, 8], [{ gymnast_id: 11, event: 'vault' }, { gymnast_id: 12, event: 'vault' }]);
        expect(await saved()).toBe('7:11 7:12 8:11 8:12');
        await expect(replace([8], [11, 12, 13, 14].map((g) => ({ gymnast_id: g, event: 'vault' })))).rejects.toThrow(/Only 3/);
        expect(await saved()).toBe('7:11 7:12 8:11 8:12');
    });
});

describe('seeing other teams’ lineups', () => {
    it('waits until the week locks', async () => {
        await putUp(t.db, theirs, 9, 'vault', [21, 22]);
        const seen = async (who: Person | null, testSite = false) => (await t.as(who, 'select gymnast_id from lineup_selections where league_member_id = $1 and week_number = 9', [theirs.id], { testSite })).length;
        expect(await seen(rival)).toBe(2);
        expect(await seen(host)).toBe(0);
        expect(await seen(null)).toBe(0);
        await t.setNow('2027-03-05T14:00:05Z');
        expect(await seen(host)).toBe(2);
    });
    it('isn’t possible early with a test date, in a real league', async () => {
        await putUp(t.db, theirs, 10, 'vault', [21]);
        await t.as(host, `select set_time_travel('2027-03-25T17:00:00Z')`);
        const look = (table: string) => t.as(host, `select 1 from ${table} where league_member_id = $1 and week_number = 10`, [theirs.id], { testSite: true });
        expect(await look('lineup_selections')).toEqual([]);
        expect(await look('team_week_event_results')).toEqual([]);
        await expect(t.as(host, `update league_members set team_name = 'x' where id = $1`, [mine.id], { testSite: true })).rejects.toThrow(/look-only/);
        await t.as(host, 'select set_time_travel(null)');
    });
});

describe('scores', () => {
    const total = (team: any, week: number) => t.value('select total::float from team_week_scores where league_member_id = $1 and week_number = $2', [team.id, week]);

    it('add up the same on the site and in the database', async () => {
        const events: Event[] = ['vault', 'bars', 'beam', 'floor'];
        const picks: SelectionMap = new Map(ROSTER.map((g) => [g, new Set<Event>()]));
        for (const [i, event] of events.entries()) {
            const up = [0, 1, 2].map((n) => ROSTER[(i + n) % 5]);
            await putUp(t.db, mine, 2, event, up);
            up.forEach((g) => picks.get(g)!.add(event));
        }
        const { rows } = await t.db.query('select gymnast_id::int as "gymnastId", event, score::float from gymnast_event_week_scores where season_year = 2027 and week_number = 2 and gymnast_id = any($1)', [ROSTER]);
        expect(rows).toHaveLength(20);
        const site = computeWeekBreakdown(ROSTER, picks, rows, 2);
        expect(site.total).toBeGreaterThan(70);
        expect(await total(mine, 2)).toBeCloseTo(site.total, 3);
    });

    it('use the better of two meets in a week', async () => {
        await putUp(t.db, mine, 1, 'vault', [11]);
        await t.db.query(`update scores set score = 9.5 where gymnast_id = 11 and event = 'vault' and season_year = 2027 and week_number = 1`);
        expect(await total(mine, 1)).toBeCloseTo(9.5, 3);
        await t.db.query(`insert into scores (gymnast_id, event, season_year, week_number, score, meet_date) values (11, 'vault', 2027, 1, 9.9, '2027-01-11')`);
        expect(await total(mine, 1)).toBeCloseTo(9.9, 3);
        await t.db.query(`update scores set score = 9.1 where gymnast_id = 11 and meet_date = '2027-01-11'`);
        expect(await total(mine, 1)).toBeCloseTo(9.5, 3);
    });

    it('stay hidden until the day of the meet', async () => {
        const seen = () => t.value('select count(*)::int from gymnast_event_week_scores where season_year = 2027 and week_number = 4');
        expect(await seen()).toBe(0);
        await t.setNow('2027-01-30T17:00:00Z');
        expect(await seen()).toBe(1200);
    });

    it('never include sample scores on the live site', async () => {
        await t.db.query(`insert into sample_scores (id, gymnast_id, event, season_year, week_number, score, meet_date) values (1, 1, 'vault', 2027, 0, 9.999, '2027-01-03')`);
        const look = (testSite: boolean) => t.as(host, `select 1 from gymnast_event_week_scores where score = 9.999`, [], { testSite });
        expect(await look(false)).toEqual([]);
        expect(await look(true)).toHaveLength(1);
    });
});
