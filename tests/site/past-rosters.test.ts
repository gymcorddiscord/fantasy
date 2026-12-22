import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
import { expect, test } from './fixtures';

test.use({ moment: 'season' });

const EVENTS = ['vault', 'bars', 'beam', 'floor'];

/** Worked out in the database, separately from the site's own code. */
async function bestFor(db: any, gymnasts: number[], week: number, count: number) {
    const { rows } = await db.query(
        `select event, sum(score)::float as best from (
            select event, max(score) as score, row_number() over (partition by event order by max(score) desc) as n
              from scores where season_year = 2027 and week_number = $2 and gymnast_id = any($1) group by event, gymnast_id) s
          where n <= $3 group by event`, [gymnasts, week, count]);
    const by = Object.fromEntries(rows.map((r: any) => [r.event, r.best]));
    return { by, total: rows.reduce((s: number, r: any) => s + r.best, 0) as number };
}

/** A trade in the middle of the season: `out` leaves and `into` joins at `at`. */
async function swap(db: any, team: any, out: number, into: number, at: string) {
    await db.query(`select set_config('gymcord.privileged', 'on', false)`);
    await db.query('delete from roster_gymnasts where league_member_id = $1 and gymnast_id = $2', [team.id, out]);
    await addGymnasts(db, team, [into]);
    await db.query(`select set_config('gymcord.privileged', '', false)`);
    const { rowCount } = await db.query(
        `update league_transactions set created_at = $2 where id in (select transaction_id from league_transaction_items where league_member_id = $1 and gymnast_id = any($3)) and created_at > $2`,
        [team.id, at, [out, into]]);
    expect(rowCount, 'the database recorded both moves').toBe(2);
}

test('past weeks use the roster the team had then, on Lineups and Analytics', async ({ visit, db }) => {
    const l = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 8 });
    const rival = await addTeam(db, l, await addPlayer(db, 'Rival'), 'Rival Team');
    await addTeam(db, l, await addPlayer(db, 'Idle'), 'No Lineup Team');
    const mine = [11, 12, 13, 14, 15, 16, 17, 18];
    const theirs = [21, 22, 23, 24, 25, 26, 27, 28];
    await addGymnasts(db, l.host, mine);
    await addGymnasts(db, rival, theirs);
    // Drafted before the season, not today.
    await db.query(`update league_transactions set created_at = '2027-01-05T12:00:00Z' where league_id = $1`, [l.id]);
    for (const week of [1, 2, 3]) for (const e of EVENTS) {
        await putUp(db, l.host, week, e, [12, 11, 13]);
        await putUp(db, rival, week, e, [21, 22, 23]);
    }
    // Between Week 2 and Week 3, so Weeks 1 and 2 still belong to the old gymnast.
    await swap(db, l.host, 11, 31, '2027-01-20T12:00:00Z');
    const after = [...mine.slice(1), 31];
    // The host counted 1 score in Week 1, then 2.
    await db.query('insert into league_scoring_periods (league_id, season_year, from_week, up_count, count_score) values ($1, 2027, 1, 3, 1), ($1, 2027, 2, 3, 2)', [l.id]);

    const page = await visit(`/leagues/${l.host.id}/leaderboard?week=2`, l.host.player);
    const week1 = (await bestFor(db, mine, 1, 1)).total;
    const week2 = (await bestFor(db, mine, 2, 2)).total;
    const week3 = (await bestFor(db, after, 3, 2)).total;

    // The old gymnast's points still count on the past lineup, so it matches the Leaderboard.
    for (const [week, best] of [[1, week1], [2, week2], [3, week3]] as const) {
        const { rows } = await db.query('select total::text from team_week_scores where league_member_id = $1 and week_number = $2', [l.host.id, week]);
        await page.goto(`/fantasy/#/leagues/${l.host.id}/lineups/${week}`);
        await expect(page.locator('.lu-stat__value').first()).toHaveText(rows[0].total);
        await expect(page.locator('.lu-stat__value').nth(1)).toHaveText(best.toFixed(3));
    }
    await page.goto(`/fantasy/#/leagues/${l.host.id}/analytics`);
    for (const [i, best] of [week1, week2, week3].entries()) await expect(page.locator('.an-eff__num').nth(i)).toContainText(`/ ${best.toFixed(3)}`);
});
