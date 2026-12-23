import type { Page } from '@playwright/test';
import { addPlayer } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

// Other tests use the same database, so the switch is only pretend here. database/site-switch.test.ts flips the real one.
async function pretend(page: Page) {
    const now = { closed: true, message: 'Back at 9 PM Eastern. Your saved teams are safe.' };
    await page.route('**/rest/v1/rpc/site_status', (route) => route.fulfill({ json: now }));
    await page.route('**/rest/v1/rpc/set_site_closed', async (route) => {
        const asked = route.request().postDataJSON();
        now.closed = asked.p_closed;
        now.message = asked.p_message;
        await route.fulfill({ json: now });
    });
    return now;
}
const comeBackToTheTab = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
const card = (page: Page) => page.getByRole('heading', { name: 'We’ll be back soon' });

test('closing covers the page, and opening brings it back as it was', async ({ visit, db }) => {
    const page = await visit('/join', await addPlayer(db, 'Hana'));
    const code = page.getByRole('textbox').first();
    await code.fill('HALF');

    const now = await pretend(page);
    await page.clock.install();
    await page.clock.fastForward('02:00');
    await comeBackToTheTab(page);
    await expect(card(page)).toBeVisible();
    await expect(page.getByText(now.message)).toBeVisible();
    await expect(code).toBeHidden();
    await expect(page.getByRole('banner')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Site admin login' })).toHaveCount(0);
    await fitsAcross(page);

    now.closed = false;
    await page.clock.fastForward('00:31');
    await expect(card(page)).toHaveCount(0);
    await expect(code).toHaveValue('HALF');
    await expect(code).toBeVisible();
});

test('logged out, only the pages with nothing to change stay open', async ({ visit }) => {
    const page = await visit('/');
    await pretend(page);
    await page.reload();
    await expect(card(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Site admin login' })).toBeVisible();
    await expect(page.getByText('Log in with Discord')).toBeHidden();
    await page.getByRole('link', { name: 'FAQ' }).click();
    await expect(card(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('a site admin still sees the site, and opens and closes it', async ({ visit, db }) => {
    const page = await visit('/admin', await addPlayer(db, 'Boss', { admin: true }));
    const now = await pretend(page);
    await page.reload();
    await page.getByRole('link', { name: 'Open it' }).click();
    await expect(page.getByText('Only site admins can use it')).toBeVisible();
    await expect(card(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Open the site' }).click();
    await expect(page.getByRole('link', { name: 'Open it' })).toHaveCount(0);
    expect(now.closed).toBe(false);

    await page.getByLabel('Message for players').fill('New scores page. Back in 20 minutes.');
    await page.getByRole('button', { name: 'Close the site' }).click();
    await page.getByRole('button', { name: 'Keep it open' }).click();
    expect(now.closed).toBe(false);
    await page.getByRole('button', { name: 'Close the site' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Close the site' }).click();
    await expect(page.getByRole('link', { name: 'Open it' })).toBeVisible();
    expect(now).toEqual({ closed: true, message: 'New scores page. Back in 20 minutes.' });
    await page.getByLabel('Message for players').fill('Back in an hour.');
    await page.getByRole('button', { name: 'Save message' }).click();
    await expect.poll(() => now).toEqual({ closed: true, message: 'Back in an hour.' });
    await fitsAcross(page);
});
