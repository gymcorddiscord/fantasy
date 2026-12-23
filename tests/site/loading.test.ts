import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer } from '../lib/world.mjs';
import { expect, test } from './fixtures';

test.use({ moment: 'season' });

/** Data requests wait until they're let go, so the loading message stays up. */
async function hold(page: Page) {
    let go = () => {};
    const wait = new Promise<void>((resolve) => (go = resolve));
    await page.route('**/rest/v1/**', async (route) => {
        await wait;
        await route.continue().catch(() => {}); // the page may have moved on
    });
    return go;
}

/** The message is in the middle, nothing covers it, and the footer isn't there yet. */
async function loadsNicely(page: Page, where: string) {
    const message = page.locator('.full-page-loader > .gds-loading');
    await expect(message, where).toHaveCount(1);
    await expect(message, where).toBeVisible();
    await expect(page.locator('.site-footer'), `footer on ${where}`).toBeHidden();
    const at = await message.evaluate((m) => {
        const box = m.getBoundingClientRect();
        const header = document.querySelector('.gds-app-header-shell, .app-header')?.getBoundingClientRect().bottom ?? 0;
        return {
            center: box.left + box.width / 2 - document.documentElement.clientWidth / 2,
            middle: box.top + box.height / 2 - Math.max(innerHeight / 2, 232),
            belowHeader: box.top - header,
            onScreen: box.bottom <= innerHeight,
            scrolls: document.documentElement.scrollHeight - innerHeight
        };
    });
    expect(Math.abs(at.center), `${where}: centered`).toBeLessThanOrEqual(1);
    expect(Math.abs(at.middle), `${where}: halfway down`).toBeLessThanOrEqual(1);
    expect(at.belowHeader, `${where}: clear of the header`).toBeGreaterThan(8);
    expect(at.onScreen, `${where}: on screen`).toBe(true);
    expect(at.scrolls, `${where}: nothing to scroll to`).toBeLessThanOrEqual(1);
}

test('while a page loads, the message is in the middle and the footer waits', async ({ visit, db }) => {
    test.slow();
    const l = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 10 });
    await addGymnasts(db, l.host, [11, 12, 13, 14, 15, 16, 17, 18]);
    const league = `/leagues/${l.host.id}`;
    const page = await visit('/why', l.host.player);
    await expect(page.locator('.site-footer')).toBeVisible();
    const size = page.viewportSize()!;

    // Opened from a link, at the usual size, on a small phone, and on a phone on its side.
    for (const path of [`${league}/lineups`, `${league}/leaderboard`, '/gymnasts']) {
        const go = await hold(page);
        await page.goto(`/fantasy/#${path}`);
        await page.reload();
        for (const s of [size, { width: 320, height: 568 }, { width: 740, height: 360 }]) {
            await page.setViewportSize(s);
            await loadsNicely(page, `${path} at ${s.width}x${s.height}`);
        }
        await page.setViewportSize(size);
        go();
        await expect(page.locator('main.page').first()).toBeVisible();
        await expect(page.locator('.full-page-loader')).toHaveCount(0);
        await expect(page.locator('.site-footer')).toBeVisible();
        await page.unrouteAll({ behavior: 'ignoreErrors' });
    }

    // Switching tabs from partway down a page.
    for (const tab of ['leaderboard', 'trades', 'analytics', 'info', 'lineups']) {
        await page.evaluate((to) => (location.hash = to), `#${league}/${tab === 'lineups' ? 'info' : 'lineups'}`);
        await expect(page.locator('main.page').first()).toBeVisible();
        await page.waitForLoadState('networkidle');
        await page.evaluate(() => window.scrollTo(0, 400));
        const go = await hold(page);
        await page.evaluate((to) => (location.hash = to), `#${league}/${tab}`);
        await loadsNicely(page, `switching to ${tab}`);
        go();
        await expect(page.locator('.full-page-loader')).toHaveCount(0);
        await expect(page.locator('.site-footer')).toBeVisible();
        expect(await page.evaluate(() => scrollY), `${tab} opens at the top`).toBe(0);
        await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
});

test('Create a league says it’s loading on a slow connection', async ({ visit, db }) => {
    const page = await visit('/join', await addPlayer(db, 'Host'));
    await page.waitForLoadState('networkidle');
    let go = () => {};
    const wait = new Promise<void>((resolve) => (go = resolve));
    await page.route(/CreateLeague.*\.js/, async (route) => {
        await wait;
        await route.continue();
    });
    await page.reload(); // league pages fetch it ahead of time, so it's on its way but not here yet
    await page.getByRole('button', { name: /start a league/i }).click();
    await expect(page.getByRole('dialog').locator('.gds-loading')).toBeVisible();
    await expect(page.locator('.site-footer'), 'the page behind stays as it was').toBeVisible();
    go();
    await expect(page.getByRole('dialog').locator('.create-league')).toBeVisible();
});
