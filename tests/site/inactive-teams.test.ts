import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'season' });

// It's Week 4 here. The host set every lineup, and the other two teams missed Weeks 2 and 3 or all three.
async function league(db: any) {
    await db.query(`update inactive_team_rule set counts_from = '2026-12-23'`);
    const l = await addLeague(db, await addPlayer(db, 'Host'));
    const late = await addTeam(db, l, await addPlayer(db, 'Late'), 'Late Team');
    const gone = await addTeam(db, l, await addPlayer(db, 'Gone'), 'Gone Team');
    // Everyone joined and drafted before the season.
    await db.query(`update league_members set joined_at = '2026-12-28' where league_id = $1`, [l.id]);
    await addGymnasts(db, l.host, [11, 12, 13, 14, 15]);
    await addGymnasts(db, late, [21, 22, 23, 24, 25]);
    await addGymnasts(db, gone, [31, 32, 33, 34, 35]);
    await db.query(`update roster_gymnasts set created_at = '2026-12-28' where league_id = $1`, [l.id]);
    for (const w of [1, 2, 3]) await putUp(db, l.host, w, 'vault', [11]);
    await putUp(db, late, 1, 'vault', [21]);
    return { l, host: l.host, late, gone };
}

test('a player is warned after two missed weeks, until a lineup is in', async ({ visit, db }) => {
    const { late } = await league(db);
    const page = await visit(`/leagues/${late.id}/lineups`, late.player);
    const warning = page.getByText('You missed 2 weeks in a row.');
    await expect(warning).toBeVisible();
    await fitsAcross(page);
    await page.getByRole('checkbox', { name: /vault/i }).first().click();
    await expect(warning).toHaveCount(0);
});

test('after three missed weeks, the warning says when the team goes', async ({ visit, db }) => {
    const { gone } = await league(db);
    // Warned on Thu, Jan 21, so 6 days are up on Jan 27.
    await db.query(`insert into team_warnings values ($1, '2027-01-21 15:00+00')`, [gone.id]);
    const page = await visit(`/leagues/${gone.id}/lineups`, gone.player);
    await expect(page.getByText(/You missed 3 weeks in a row\. Save a Week 4 lineup by Wed, Jan 27, 10:00 AM/)).toBeVisible();
    await fitsAcross(page);
});

test('a removed team, and the host bringing it back', async ({ visit, db }, info) => {
    const { l, host, gone } = await league(db);
    expect((await db.query('select remove_inactive_team($1) as r', [gone.id])).rows[0].r).toBe(true);
    await addGymnasts(db, { ...host, id: (await addTeam(db, l, await addPlayer(db, 'New'), 'New Team')).id }, [31]);

    const theirs = await visit(`/leagues/${gone.id}/lineups`, gone.player);
    await expect(theirs.getByRole('heading', { name: 'Your team was removed' })).toBeVisible();
    await theirs.screenshot({ path: info.outputPath('removed-lineups.png') });
    await theirs.goto(`/fantasy/#/leagues/${gone.id}/trades`);
    await expect(theirs.getByText(/Ask your league host to bring it back/)).toBeVisible();
    await expect(theirs.getByRole('button', { name: 'Add trades' })).toHaveCount(0);
    await expect(theirs.getByRole('button', { name: 'Bring back' })).toHaveCount(0);

    const page = await visit(`/leagues/${host.id}/leaderboard`, host.player);
    await expect(page.getByText('Removed', { exact: true })).toBeVisible();
    await fitsAcross(page);
    await page.screenshot({ path: info.outputPath('standings.png'), fullPage: true });
    await page.goto(`/fantasy/#/leagues/${host.id}/trades?tab=host`);
    await expect(page.getByText('4 of 5 gymnasts are still in the draft pool.')).toBeVisible();
    await fitsAcross(page);
    await page.screenshot({ path: info.outputPath('host-tab.png'), fullPage: true });
    await page.getByRole('button', { name: 'Bring back' }).click();
    await expect(page.getByRole('dialog')).toContainText('The team gets 4 of its 5 gymnasts back.');
    await page.getByRole('dialog').getByRole('button', { name: 'Bring back' }).click();
    await expect(page.getByText('Gone Team is back with 4 of 5 gymnasts.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Bring back' })).toHaveCount(0);
    expect((await db.query('select count(*)::int as n from roster_gymnasts where league_member_id = $1', [gone.id])).rows[0].n).toBe(4);
});

test('the host can turn it off', async ({ visit, db }) => {
    const { l, host } = await league(db);
    const page = await visit(`/leagues/${host.id}/info?settings=league`, host.player);
    await page.getByRole('dialog').getByText('Trades', { exact: true }).click();
    await page.getByRole('checkbox', { name: /Remove a team with no lineup/ }).uncheck();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('League settings saved')).toBeVisible();
    expect((await db.query('select remove_inactive from leagues where id = $1', [l.id])).rows[0].remove_inactive).toBe(false);
    await expect(page.getByText('Missed weeks')).toHaveCount(0);
});
