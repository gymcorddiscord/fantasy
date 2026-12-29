import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
import { expect, fitsAcross, popupsClosed, test } from './fixtures';

test.use({ moment: 'season' });

async function twoTeams(db: any) {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5, up_count: 3, count_score: 2 });
    const rival = await addTeam(db, league, await addPlayer(db, 'Rival'), 'Rival Team');
    await addGymnasts(db, league.host, [11, 12, 13]);
    await addGymnasts(db, rival, [14, 15, 16]);
    for (const event of ['vault', 'bars', 'beam', 'floor']) await putUp(db, league.host, 3, event, [11, 12, 13]);
    return { league, rival };
}

test("Lineups shows last week's score until you close it", async ({ visit, db }) => {
    const { league, rival } = await twoTeams(db);
    await putUp(db, rival, 3, 'vault', [14]);
    // Set no lineup, and still counts as a team.
    await addTeam(db, league, await addPlayer(db, 'Quiet'), 'Quiet Team');

    const page = await visit(`/leagues/${league.host.id}/lineups`, league.host.player);
    const card = page.getByRole('region', { name: 'Your Week 3 score' });
    await expect(card).toContainText('1st of 3');
    await expect(card).not.toContainText('so far');
    const score = (await card.getByText(/^\d+\.\d{3}$/).innerText()).trim();
    await fitsAcross(page);

    await card.getByRole('button', { name: 'Share your week' }).click();
    const share = page.getByRole('dialog', { name: 'Share your week' });
    await expect(share.getByRole('img', { name: `Host Team, Week 3: ${score}.` })).toBeVisible();
    await page.keyboard.press('Escape');
    await popupsClosed(page);

    // It opens that week, with the same score.
    await card.getByRole('link').click();
    await expect(page.locator('.lu-ribbon__score')).toContainText(score);
    await expect(card).toHaveCount(0);

    await page.goto(`/fantasy/#/leagues/${league.host.id}/lineups`);
    await card.getByRole('button', { name: 'Close' }).click();
    await expect(card).toHaveCount(0);
    await expect.poll(async () => (await db.query('select seen_tips from profiles where id = $1', [league.host.player.id])).rows[0].seen_tips).toContain(`week-score:${league.host.id}-3`);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Lineup options' })).toBeVisible();
    await expect(card).toHaveCount(0);
});

test('a gymnast who left since still counts for the week she was up', async ({ visit, db }) => {
    const { league } = await twoTeams(db);
    const page = await visit(`/leagues/${league.host.id}/lineups`, league.host.player);
    const card = page.getByRole('region', { name: 'Your Week 3 score' });
    const score = (await card.getByText(/^\d+\.\d{3}$/).innerText()).trim();
    await db.query('delete from roster_gymnasts where league_member_id = $1 and gymnast_id = 11', [league.host.id]);
    await page.reload();
    await expect(card).toContainText(score);
});

test('no score, no card, and none on someone else\'s team or other weeks', async ({ visit, db }) => {
    const { league, rival } = await twoTeams(db);
    const theirs = await visit(`/leagues/${rival.id}/lineups`, rival.player);
    await expect(theirs.getByRole('button', { name: 'Lineup options' })).toBeVisible();
    await expect(theirs.locator('.ws')).toHaveCount(0);

    const page = await visit(`/leagues/${league.host.id}/lineups/5`, league.host.player);
    await expect(page.getByRole('button', { name: 'Lineup options' })).toBeVisible();
    await expect(page.locator('.ws')).toHaveCount(0);
});

test('with a meet still to come it says so far', async ({ visit, db }) => {
    const { league } = await twoTeams(db);
    const page = await visit(`/leagues/${league.host.id}/lineups`, league.host.player);
    await page.route(/\/rest\/v1\/ncaa_meets\?select=meet_date/, (route) => route.fulfill({ json: { meet_date: '2027-01-28' }, headers: { 'content-type': 'application/vnd.pgrst.object+json' } }));
    await page.reload();
    await expect(page.locator('.ws')).toContainText('Your Week 3 score so far');
    await page.getByRole('button', { name: 'Share your week' }).click();
    await expect(page.getByRole('img', { name: /^Host Team, Week 3: [\d.]+ so far\.$/ })).toBeVisible();
});
