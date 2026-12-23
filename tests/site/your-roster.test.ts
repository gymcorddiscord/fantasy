import { addGymnasts, addLeague, addPlayer, roster } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'preseason' });

test('your roster shows schools, scores and what the team could score', async ({ visit, db, isMobile }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'previously_drafted', roster_size: 6, up_count: 3, count_score: 2 });
    // Averages go down with the number: 11 is 9.920, 13 is 9.914, 12 is 9.917.
    await addGymnasts(db, league.host, [13, 11, 12]);
    const page = await visit(`/leagues/${league.host.id}`, league.host.player);
    await expect(page.getByRole('heading', { name: 'Your roster 3/6' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add gymnasts' })).toBeVisible();

    const rows = page.locator('.dls__list > li');
    const { rows: people } = await db.query(`select g.id, first_name || ' ' || last_name as name, short_name as school from gymnasts g join ncaa_teams t on t.id = ncaa_team_id where g.id in (11, 12, 13)`);
    const of = (id: number) => people.find((p: { id: string }) => Number(p.id) === id);
    await expect(rows.nth(0)).toContainText(of(13).name);
    await expect(rows.nth(0).locator('.school-logo')).toBeVisible();
    await expect(rows.nth(0).locator('.tr-g__school')).toContainText(of(13).school);
    // The best two on each event count: 11 and 12, not 13.
    const potential = page.getByRole('button', { name: /^Scoring potential \d+\.\d\d$/ });
    // Closed at first where it sits above the roster, open beside it.
    await expect(potential).toHaveAttribute('aria-expanded', String(!isMobile));
    if (isMobile) await potential.click();
    await expect(page.getByRole('list', { name: 'Scoring potential by event' })).toBeVisible();
    await expect(rows.nth(1).locator('.tr-g__evv--counted')).toHaveCount(4);
    await expect(rows.nth(0).locator('.tr-g__evv--counted')).toHaveCount(0);
    await fitsAcross(page);

    await page.getByRole('button', { name: 'BB, sort by beam' }).click();
    await expect(rows.nth(0)).toContainText(of(11).name);
    await page.getByRole('button', { name: 'My order' }).click();
    await expect(rows.nth(0)).toContainText(of(13).name);

    await page.getByRole('button', { name: of(13).name, exact: true }).click();
    await expect(page.getByRole('dialog', { name: of(13).name })).toBeVisible();
    await page.keyboard.press('Escape');

    // Share shows a picture of the team first.
    await page.getByRole('button', { name: 'Share your roster' }).click();
    const share = page.getByRole('dialog', { name: 'Share your roster' });
    await expect(share.getByRole('img', { name: /^Host Team: 3 gymnasts/ })).toBeVisible();
    const saved = page.waitForEvent('download');
    await share.getByRole('button', { name: 'Download' }).click();
    expect((await saved).suggestedFilename()).toBe('host-team-roster.png');
    await expect(share.getByText('Saved to your downloads.')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(share).toHaveCount(0);

    // Removing can be undone, and she goes back to her own spot.
    await page.getByRole('button', { name: `Remove ${of(11).name}` }).click();
    await expect(rows).toHaveCount(2);
    await expect.poll(() => roster(db, league.host)).toEqual([13, 12]);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(rows).toHaveCount(3);
    await expect.poll(() => roster(db, league.host)).toEqual([13, 11, 12]);

    // The order can be changed by keyboard, and it's saved.
    await page.locator('[data-grip="13"]').press('ArrowDown');
    await expect(rows.nth(1)).toContainText(of(13).name);
    await expect.poll(() => roster(db, league.host)).toEqual([11, 13, 12]);
});
