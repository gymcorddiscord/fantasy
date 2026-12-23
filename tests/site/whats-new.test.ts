import { addLeague, addPlayer } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, test } from './fixtures';

/** Someone who was here before the news, and gets the pop-up once. */
const before = async (db: Parameters<typeof addPlayer>[0], name: string) => ({ ...(await addPlayer(db, name)), since: '2026-12-01T00:00:00Z' });
const news = (page: any) => page.getByRole('dialog', { name: 'What’s new' });
const shot = (page: any, name: string, info: any) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-${name}.png` });
/** Longer than the pop-up waits before it opens. */
const quiet = async (page: any) => {
    await page.waitForTimeout(3000);
    await expect(news(page)).toHaveCount(0);
};
test.use({ moment: 'preseason' });

test('opens once, fits, and closes for good', async ({ visit, db }, info) => {
    const { host } = await addLeague(db, await before(db, 'Host'));
    const page = await visit(`/leagues/${host.id}/lineups`, host.player);
    await expect(news(page)).toBeVisible();
    await expect(news(page).getByRole('button', { name: 'Close' })).toBeFocused();
    await shot(page, 'dark', info);
    expect(await problems(page)).toEqual([]);
    await page.evaluate(() => (document.documentElement.dataset.theme = 'light'));
    await shot(page, 'light', info);
    const body = news(page).locator('.gds-dialog__body');
    await body.evaluate((b: Element) => b.scrollTo(0, 9999));
    await shot(page, 'light-end', info);
    await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
    await shot(page, 'dark-end', info);
    for (const width of [320, info.project.name === 'phone' ? 390 : 1280]) {
        await page.setViewportSize({ width, height: 700 });
        await fitsAcross(page);
        expect(await body.evaluate((b: Element) => b.scrollWidth - b.clientWidth)).toBeLessThanOrEqual(0);
        if (width === 320) await shot(page, '320', info);
    }
    await news(page).getByRole('button', { name: 'Got it' }).click();
    await expect(news(page)).toHaveCount(0);
    await page.reload();
    await quiet(page);
});

test('links to the Updates page, and does not come back', async ({ visit, db }) => {
    const page = await visit('/join', await before(db, 'Reader'));
    await news(page).getByRole('button', { name: 'See all updates' }).click();
    await expect(page.getByRole('heading', { name: 'Updates', exact: true })).toBeVisible();
    await page.goto('/fantasy/#/join');
    await page.reload();
    await quiet(page);
});

test('stays away from new players, invites and draft rooms', async ({ visit, db }) => {
    const league = await addLeague(db, await before(db, 'Host'), { draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2027-01-05T01:00:00Z' });
    const pages = await Promise.all([
        visit('/join', await addPlayer(db, 'Newcomer')),
        visit(`/join/${league.join_code}`, await before(db, 'Invited')),
        visit(`/leagues/${league.host.id}/draft`, league.host.player)
    ]);
    await Promise.all(pages.map(quiet));
    // Leaving the draft room doesn't bring it up either. It waits for the next visit.
    await pages[2].evaluate((id) => (location.hash = `/leagues/${id}/info`), league.host.id);
    await quiet(pages[2]);
    await pages[2].reload();
    await expect(news(pages[2])).toBeVisible();
});
