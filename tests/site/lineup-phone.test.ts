import { addGymnasts, addLeague, addPlayer } from '../lib/world.mjs';
import { expect, test } from './fixtures';

const TWENTY = Array.from({ length: 20 }, (_, i) => 100 + i);

test('Changing event on a phone starts at the top of the list, and rows leave out the school name', async ({ visit, db, isMobile }) => {
    test.skip(!isMobile, 'Computers show all four events at once');
    const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 20, up_count: 5, count_score: 2 });
    await addGymnasts(db, host, TWENTY);
    const page = await visit(`/leagues/${host.id}/lineups`, host.player);
    await expect(page.locator('.lu-mrow')).toHaveCount(20);
    await expect(page.locator('.lu-mrow .lu-name__meet').first()).toHaveText(/^(vs|@) /);
    // The check is right of the score, with room beside it for a scrolling thumb.
    const [check, score, row] = await Promise.all(['.lu-pick__box', '.lu-pick__score', ''].map((part) => page.locator(`.lu-mrow ${part}`.trim()).first().boundingBox()));
    expect(check!.x).toBeGreaterThan(score!.x + score!.width);
    expect(row!.x + row!.width - (check!.x + check!.width)).toBeGreaterThanOrEqual(16);

    await page.evaluate(() => window.scrollTo(0, 700));
    await page.getByRole('tab', { name: /Beam/ }).click();
    const gap = () => page.evaluate(() => document.querySelector('.lu-mrow')!.getBoundingClientRect().top - document.querySelector('.lu-evtabs')!.getBoundingClientRect().bottom);
    await expect.poll(gap).toBeGreaterThanOrEqual(0);
    expect(await gap()).toBeLessThan(30);
});

test.describe('before the season', () => {
    test.use({ moment: 'preseason' });
    test('Last season is said once instead of marked on every score', async ({ visit, db }) => {
        const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 6, up_count: 3, count_score: 2 });
        await addGymnasts(db, host, TWENTY.slice(0, 5));
        const page = await visit(`/leagues/${host.id}/lineups`, host.player);
        await expect(page.locator('.lu-toolbar').getByText('Last season', { exact: true })).toBeVisible();
        await expect(page.locator('.lu-pick__prev-mark')).toHaveCount(0);
    });
});
