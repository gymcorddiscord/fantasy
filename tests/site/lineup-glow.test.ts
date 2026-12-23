import { addGymnasts, addLeague, addPlayer } from '../lib/world.mjs';
import { expect, test } from './fixtures';

test('The glow fades away by itself', async ({ visit, db }) => {
    const { host } = await addLeague(db, await addPlayer(db, 'Host'));
    await addGymnasts(db, host, [206, 207]);
    const page = await visit(`/leagues/${host.id}/lineups`, host.player);
    await expect(page.locator('.lu-glow')).toHaveCount(2);
    await expect(page.locator('.lu-glow')).toHaveCount(0);
});

test('Both Lineups menus glow on the first visit, and stop when opened', async ({ visit, db }) => {
    const { host } = await addLeague(db, await addPlayer(db, 'Host'));
    await addGymnasts(db, host, [201, 202, 203]);
    const page = await visit(`/leagues/${host.id}/lineups`, host.player);
    const glowing = page.locator('.lu-glow');
    await expect(glowing).toHaveCount(2);
    // Hold it, so opening the menus is what stops it, however slow this computer is.
    await page.evaluate(() => document.getAnimations().forEach((x) => (x as CSSAnimation).animationName === 'lu-glow' && x.pause()));
    await page.getByRole('button', { name: 'Lineup options' }).click();
    await expect(glowing).toHaveCount(1);
    await page.keyboard.press('Escape');
    await page.locator('.lu-toolbar .gds-dropdown__trigger').click();
    await expect(glowing).toHaveCount(0);

    await page.reload();
    await expect(page.getByRole('button', { name: 'Lineup options' })).toBeVisible();
    await page.waitForTimeout(1200);
    await expect(glowing).toHaveCount(0);
});

test('With reduced motion on, the glow doesn’t move', async ({ visit, db }) => {
    const { host } = await addLeague(db, await addPlayer(db, 'Host'));
    await addGymnasts(db, host, [204, 205]);
    const page = await visit(`/leagues/${host.id}/lineups`, host.player);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.locator('.lu-glow')).toHaveCount(2);
    expect(await page.locator('.lu-glow .lu-menu__button').evaluate((e) => getComputedStyle(e).animationName)).toBe('lu-lit');
});
