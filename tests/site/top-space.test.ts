import { addGymnasts, addLeague, addPlayer } from '../lib/world.mjs';
import { expect, test } from './fixtures';

test.use({ moment: 'preseason' });
test.beforeEach(({ isMobile }) => test.skip(!isMobile, 'phones only'));

test('the first line of Draft and Trades sits close to the menu', async ({ visit, db }) => {
    const { host } = await addLeague(db, await addPlayer(db, 'Hana'), { roster_size: 8 });
    await addGymnasts(db, host, [11, 12, 13]);
    const page = await visit(`/leagues/${host.id}/draft`, host.player);
    const edge = (selector: string, side: 'top' | 'bottom') => page.locator(selector).first().evaluate((e, s) => e.getBoundingClientRect()[s], side);
    const menu = () => edge('.gds-m3-navbar', 'bottom');

    // Share has the same room above as below.
    await expect(page.locator('.rp__share')).toBeVisible();
    const above = (await edge('.rp__share', 'top')) - (await menu());
    const below = (await edge('.roster-page .dls', 'top')) - (await edge('.rp__share', 'bottom'));
    expect(Math.abs(above - below)).toBeLessThanOrEqual(1);
    expect(above).toBeLessThanOrEqual(13);
    // Still 44px to tap, and none of it is under the menu.
    expect((await page.locator('.rp__toggle').boundingBox())!.height).toBeGreaterThanOrEqual(43.9);
    expect(await edge('.rp__toggle', 'top')).toBeGreaterThanOrEqual(await menu());

    await page.goto(`/fantasy/#/leagues/${host.id}/trades`);
    await expect(page.locator('.tr-links')).toBeVisible();
    const room = (await edge('.tr-links', 'top')) - (await menu());
    expect(room).toBeGreaterThanOrEqual(0);
    expect(room).toBeLessThanOrEqual(9);
});
