import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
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
    await expect(share.getByRole('img', { name: /^Host Team: scoring potential by average [\d.]+/ })).toBeVisible();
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
    // Nobody was up, so there's no week to show off.
    await expect(button).toBeVisible();
    await fitsAcross(page);
});

test('a locked week shares how the team did', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5, up_count: 3, count_score: 2 });
    const rival = await addTeam(db, league, await addPlayer(db, 'Rival'), 'Rival Team');
    await addGymnasts(db, league.host, [11, 12, 13]);
    await addGymnasts(db, rival, [14, 15, 16]);
    for (const event of ['vault', 'bars', 'beam', 'floor']) await putUp(db, league.host, 2, event, [11, 12, 13]);

    const page = await visit(`/leagues/${league.host.id}/lineups/2`, league.host.player);
    const score = (await page.locator('.lu-ribbon__score').innerText()).match(/[\d.]+/)![0];
    await page.getByRole('button', { name: 'Share your week' }).click();
    const share = page.getByRole('dialog', { name: 'Share your week' });
    await expect(share.getByRole('img', { name: `Host Team, Week 2: ${score}.` })).toBeVisible();
    const saved = page.waitForEvent('download');
    await share.getByRole('button', { name: 'Download' }).click();
    expect((await saved).suggestedFilename()).toBe('host-team-week-2.png');
    await fitsAcross(page);

    // The rival's week isn't yours to share.
    await page.goto(`/fantasy/#/leagues/${league.host.id}/lineups/2?team=${rival.id}`);
    await expect(page.getByText('Back to my team')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Share your/ })).toHaveCount(0);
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
    await expect(share.getByRole('img', { name: /^Host Team: scoring potential by average [\d.]+/ })).toBeVisible();
    await expect(share.getByRole('button', { name: 'Download' }).locator('svg')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(share).toHaveCount(0);

    // Nothing to draw yet.
    const empty = await open(rival);
    await expect(empty.getByText('Your roster is empty')).toBeVisible();
    await expect(empty.getByRole('dialog', { name: 'Share your team' })).toHaveCount(0);
});

test('you choose what the picture shows', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5, up_count: 3, count_score: 2 });
    await addGymnasts(db, league.host, [11, 12, 13]);
    await addGymnasts(db, await addTeam(db, league, await addPlayer(db, 'Rival'), 'Rival Team'), [14, 15, 16]);
    await db.query('update gymnasts set vault_nqs = 9.9, bars_nqs = 9.9, beam_nqs = 9.9, floor_nqs = 9.9 where id in (12, 13)');

    const page = await visit(`/leagues/${league.host.id}/leaderboard`, league.host.player);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Share your team' }).click();
    const share = page.getByRole('dialog', { name: 'Share your team' });
    const picture = share.locator('.si__image');
    const height = () => picture.evaluate((i: HTMLImageElement) => i.naturalHeight);
    await expect(picture).toHaveAttribute('alt', /scoring potential by average [\d.]+, 1st in the league/);
    const [full, top] = [await height(), (await share.getByRole('button', { name: 'NQS' }).boundingBox())!.y];

    await share.getByRole('button', { name: 'NQS' }).click();
    await expect(picture).toHaveAttribute('alt', 'Host Team: scoring potential by NQS 79.20, 1st in the league.');
    await share.getByRole('button', { name: 'Season high' }).click();
    await expect(picture).toHaveAttribute('alt', /by season high|no scoring potential/);
    await share.getByRole('button', { name: 'Average' }).click();
    await share.getByRole('switch', { name: 'League ranks' }).click();
    await expect(picture).toHaveAttribute('alt', /by average [\d.]+\.$/);
    await share.getByRole('switch', { name: 'Whole roster' }).click();
    await expect.poll(height).toBeGreaterThan(full);
    await share.getByRole('switch', { name: 'Highlights' }).click();
    await expect.poll(height).toBeLessThan(full);
    // The choices stay where they are while the picture changes size.
    expect((await share.getByRole('button', { name: 'NQS' }).boundingBox())!.y).toBeCloseTo(top, 0);
    await fitsAcross(page);
});

test('a team without another in its league has no ranks to choose', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5 });
    await addGymnasts(db, league.host, [11, 12, 13]);
    const page = await visit(`/leagues/${league.host.id}/leaderboard`, league.host.player);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Share your team' }).click();
    await expect(page.getByRole('switch', { name: 'Whole roster' })).toBeVisible();
    await expect(page.getByRole('switch', { name: 'League ranks' })).toHaveCount(0);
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
