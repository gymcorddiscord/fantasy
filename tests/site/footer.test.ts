import type { Page } from '@playwright/test';
import { addLeague, addPlayer } from '../lib/world.mjs';
import { expect, test } from './fixtures';

const footer = (page: Page) => page.getByRole('contentinfo');
const scrolled = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

/** At the very bottom, where the footer is, and far enough down that it matters. */
async function toBottom(page: Page) {
    await expect(footer(page)).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => scrolled(page)).toBeGreaterThan(100);
}

async function opensAtTop(page: Page, link: string, path: string) {
    await toBottom(page);
    await footer(page).getByRole('link', { name: link }).click();
    await expect(page).toHaveURL(new RegExp(`#${path}$`));
    await expect(footer(page)).toBeVisible();
    await expect.poll(() => scrolled(page), `${link} opens at the top`).toBe(0);
}

test('every footer link opens its page at the top', async ({ visit }) => {
    const page = await visit('/updates');
    await opensAtTop(page, 'FAQ', '/faq');
    await opensAtTop(page, 'Why Gymcord Fantasy?', '/why');
    await opensAtTop(page, 'Credits', '/credits');
    await opensAtTop(page, 'Updates', '/updates');
    // The page you're already on.
    await opensAtTop(page, 'Updates', '/updates');
    await opensAtTop(page, 'Add to your phone', '/add-to-phone');
    await page.evaluate(() => (window.location.hash = '#/faq'));
    await expect(page).toHaveURL(/#\/faq$/);
    await opensAtTop(page, 'Send feedback', '/feedback');
});

test('logged in, Gymnast stats opens at the top too', async ({ visit, db }) => {
    const { host } = await addLeague(db, await addPlayer(db, 'Host'));
    const page = await visit('/faq', host.player);
    await opensAtTop(page, 'Gymnast stats', '/gymnasts');
});

test('Back returns to where you were on the page', async ({ visit }) => {
    const page = await visit('/updates');
    await toBottom(page);
    const before = await scrolled(page);
    await footer(page).getByRole('link', { name: 'FAQ' }).click();
    await expect(page).toHaveURL(/#\/faq$/);
    await expect.poll(() => scrolled(page)).toBe(0);
    await page.goBack();
    await expect(page).toHaveURL(/#\/updates$/);
    await expect.poll(() => scrolled(page)).toBeGreaterThan(before - 50);
});

test('a link opened in a new tab leaves this page where it was', async ({ visit }) => {
    const page = await visit('/updates');
    await toBottom(page);
    const before = await scrolled(page);
    const opened = page.context().waitForEvent('page');
    await footer(page).getByRole('link', { name: 'FAQ' }).click({ modifiers: ['ControlOrMeta'] });
    await (await opened).close();
    await expect(page).toHaveURL(/#\/updates$/);
    expect(await scrolled(page)).toBe(before);
});
