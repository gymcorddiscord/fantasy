import { addGymnasts, addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'season' });

test('Lineups shares a picture of your own team, in open and locked weeks', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5, up_count: 3, count_score: 2 });
    const rival = await addTeam(db, league, await addPlayer(db, 'Rival'), 'Rival Team');
    await addGymnasts(db, league.host, [11, 12, 13]);
    await addGymnasts(db, rival, [14, 15, 16]);

    const page = await visit(`/leagues/${league.host.id}/lineups`, league.host.player);
    const button = page.getByRole('button', { name: 'Share your team' });
    // An open week has it in the three-dot menu, a locked week as a button.
    await page.getByRole('button', { name: 'Lineup options' }).click();
    await fitsAcross(page);
    await expect(button).toHaveCount(0);
    await page.getByRole('menuitem', { name: 'Share your team' }).click();
    const share = page.getByRole('dialog', { name: 'Share your team' });
    await expect(share.getByRole('img', { name: /^Host Team: scoring potential [\d.]+/ })).toBeVisible();
    const saved = page.waitForEvent('download');
    await share.getByRole('button', { name: 'Download' }).click();
    expect((await saved).suggestedFilename()).toBe('host-team-roster.png');
    await page.keyboard.press('Escape');
    await expect(share).toHaveCount(0);

    // Someone else's team isn't yours to share.
    await page.goto(`/fantasy/#/leagues/${league.host.id}/lineups?team=${rival.id}`);
    await expect(page.getByText('Back to my team')).toBeVisible();
    await page.getByRole('button', { name: 'Lineup options' }).click();
    await expect(page.getByRole('menuitem', { name: 'Show trend lines' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Share your team' })).toHaveCount(0);

    await page.goto(`/fantasy/#/leagues/${league.host.id}/lineups/3`);
    await expect(page.locator('.lu-ribbon__score')).toBeVisible();
    await expect(button).toBeVisible();
    await fitsAcross(page);
});

test('the More menu shares your team from any league page', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5 });
    const rival = await addTeam(db, league, await addPlayer(db, 'Rival'), 'Rival Team');
    await addGymnasts(db, league.host, [11, 12, 13]);

    const open = async (team: typeof rival) => {
        const page = await visit(`/leagues/${team.id}/leaderboard`, team.player);
        await page.getByRole('button', { name: 'More', exact: true }).click();
        await page.getByRole('menuitem', { name: 'Share your team' }).click();
        return page;
    };
    const page = await open(league.host);
    const share = page.getByRole('dialog', { name: 'Share your team' });
    await expect(share.getByRole('img', { name: /^Host Team: scoring potential [\d.]+/ })).toBeVisible();
    await expect(share.getByRole('button', { name: 'Download' }).locator('svg')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(share).toHaveCount(0);

    // Nothing to draw yet.
    const empty = await open(rival);
    await expect(empty.getByText('Your roster is empty')).toBeVisible();
    await expect(empty.getByRole('dialog', { name: 'Share your team' })).toHaveCount(0);
});

test.describe('before the draft', () => {
    test.use({ moment: 'preseason' });
    test('the More menu has no team to share', async ({ visit, db }) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft' });
        const page = await visit(`/leagues/${league.host.id}`, league.host.player);
        await page.getByRole('button', { name: 'More', exact: true }).click();
        await expect(page.getByRole('menuitem', { name: 'League info' })).toBeVisible();
        await expect(page.getByRole('menuitem', { name: 'Share your team' })).toHaveCount(0);
    });
});
