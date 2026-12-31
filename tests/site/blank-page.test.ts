import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

// The site's own first file, which every release renames.
const MAIN = /\/assets\/index-[\w-]+\.js$/;
const isPage = (url: URL) => url.pathname === '/fantasy/';

/** The page as a phone still has it just after a release: it asks for a file that's gone. */
const oldPage = (page: Page, when: (url: URL) => boolean) =>
    page.route((url) => isPage(url) && when(url), async (route) => {
        const answer = await route.fetch();
        await route.fulfill({ response: answer, body: (await answer.text()).replace(/\/index-[\w-]+\.js/, '/index-gone.js') });
    });

test('an old copy of the page gets a new one by itself, at the same address', async ({ browser, baseURL }) => {
    const page = await browser.newPage({ baseURL });
    await oldPage(page, (url) => !url.search);
    await page.goto('/fantasy/#/faq');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(page.locator('#boot')).toHaveCount(0);
    await expect(page).toHaveURL(/\/fantasy\/#\/faq$/);
    await page.close();
});

test('a site that can’t start says so, tries once by itself, and Refresh works', async ({ browser, baseURL }) => {
    const page = await browser.newPage({ baseURL });
    let asked = 0;
    await page.route(isPage, (route) => (asked++, route.continue()));
    await page.route(MAIN, (route) => route.fulfill({ status: 404, body: '' }));
    await page.goto('/fantasy/#/faq');
    const message = page.getByRole('alert').getByText("This page didn't load");
    await expect(message).toBeVisible();
    await page.waitForTimeout(1500);
    expect(asked, 'no endless reloading').toBe(2);
    await page.unroute(MAIN);
    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect(page.locator('.site-footer')).toBeVisible();
    await expect(page).toHaveURL(/\/fantasy\/#\/faq$/);
    await page.close();
});

test('a very slow start says it’s still loading, and then opens', async ({ browser, baseURL }) => {
    const page = await browser.newPage({ baseURL });
    let go = () => {};
    const wait = new Promise<void>((resolve) => (go = resolve));
    await page.route(MAIN, async (route) => (await wait, route.continue()));
    await page.goto('/fantasy/#/faq', { waitUntil: 'commit' });
    await expect(page.getByText('Still loading')).toBeVisible({ timeout: 15_000 });
    go();
    await expect(page.locator('.site-footer')).toBeVisible();
    await expect(page.getByText('Still loading')).toHaveCount(0);
    await page.close();
});

test('a browser that blocks storage still opens the site', async ({ browser, baseURL }) => {
    const page = await browser.newPage({ baseURL });
    await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('The operation is insecure.', 'SecurityError'); } }));
    await page.goto('/fantasy/#/faq');
    await expect(page.locator('.site-footer')).toBeVisible();
    await page.close();
});

test('a page whose own file is gone gets a new copy of the site', async ({ browser, baseURL }) => {
    const page = await browser.newPage({ baseURL });
    let tries = 0;
    await page.route(/\/assets\/Faq-[\w-]+\.js$/, (route) => (tries++ === 0 ? route.fulfill({ status: 404, body: '' }) : route.continue()));
    await page.goto('/fantasy/#/faq');
    await expect(page.locator('.site-footer')).toBeVisible();
    await expect(page.getByText("This page didn't load.")).toHaveCount(0);
    await expect(page).toHaveURL(/\/fantasy\/#\/faq$/);
    await page.close();
});

test('an error from something else, like a browser extension, doesn’t interrupt a slow start', async ({ browser, baseURL }) => {
    const page = await browser.newPage({ baseURL });
    let asked = 0;
    await page.route(isPage, (route) => (asked++, route.continue()));
    await page.route(MAIN, async (route) => (await new Promise((r) => setTimeout(r, 1000)), route.continue()));
    await page.addInitScript(() => setTimeout(() => { throw new Error('not ours'); }, 200));
    await page.goto('/fantasy/#/faq');
    await expect(page.locator('.site-footer')).toBeVisible();
    await page.waitForTimeout(3000);
    await expect(page.locator('.site-footer')).toBeVisible();
    expect(asked).toBe(1);
    await page.close();
});

const FAQ = /\/assets\/Faq-[\w-]+\.js$/;
const gone = (page: Page, file: RegExp, times: number) => {
    let left = times;
    return page.route(file, (route) => (left-- > 0 ? route.fulfill({ status: 404, body: '' }) : route.continue()));
};

test('a tab that got a new copy after one release gets one after the next release too', async ({ browser, baseURL }) => {
    const page = await browser.newPage({ baseURL });
    await gone(page, FAQ, 1);
    await page.goto('/fantasy/#/faq');
    await expect(page.locator('.site-footer')).toBeVisible();
    await page.unroute(FAQ);
    // Hours later the phone opens the same tab again from its old copy, and another release has removed the file.
    await page.clock.setFixedTime(Date.now() + 3 * 60 * 60 * 1000);
    await gone(page, FAQ, 1);
    await page.reload();
    await expect(page.locator('.site-footer')).toBeVisible();
    await expect(page.getByText("This page didn't load.")).toHaveCount(0);
    await page.close();
});

test('a page file that stays gone is tried twice, then says so', async ({ browser, baseURL }) => {
    const page = await browser.newPage({ baseURL });
    let asked = 0;
    await page.route(isPage, (route) => (asked++, route.continue()));
    await gone(page, FAQ, Infinity);
    await page.goto('/fantasy/#/faq');
    await expect(page.getByText("This page didn't load.")).toBeVisible();
    await page.waitForTimeout(1500);
    expect(asked, 'no endless reloading').toBe(2);
    await page.close();
});

test('a page that failed is tried again when you come back to it', async ({ browser, baseURL }) => {
    const page = await browser.newPage({ baseURL });
    await gone(page, FAQ, Infinity);
    await page.goto('/fantasy/#/faq');
    await expect(page.getByText("This page didn't load.")).toBeVisible();
    await page.unroute(FAQ);
    await page.evaluate(() => (window.location.hash = '#/updates'));
    await expect(page.getByText("This page didn't load.")).toHaveCount(0);
    await page.evaluate(() => (window.location.hash = '#/faq'));
    await expect(page.locator('.site-footer')).toBeVisible();
    await expect(page.getByText("This page didn't load.")).toHaveCount(0);
    await page.close();
});
