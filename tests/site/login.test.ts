import { addPlayer } from '../lib/world.mjs';
import { expect, test } from './fixtures';

test('logged out, the front page offers one way in', async ({ visit }) => {
    const page = await visit('/');
    await expect(page.getByRole('button', { name: 'Log in with Discord' })).toHaveCount(1);
    await page.goto('/fantasy/#/leagues/1/lineups');
    await expect(page.getByRole('button', { name: 'Log in with Discord' })).toBeVisible();
});

test('the front page answers questions, and the footer has the other pages', async ({ visit }) => {
    const page = await visit('/');
    const main = page.getByRole('main');
    await expect(main.getByRole('link')).toHaveText(['Why Gymcord Fantasy?', 'FAQ', 'Host a league']);
    const footer = page.getByRole('contentinfo');
    await expect(footer.getByRole('navigation', { name: 'Resources' }).getByRole('link')).toHaveText(['Add to your phone']);
    await expect(footer.getByRole('navigation', { name: 'About' }).getByRole('link')).toHaveText(['Why Gymcord Fantasy?', 'FAQ', 'Updates', 'Credits', 'Terms & Privacy']);
    // Every link stays on one line, also on a small phone.
    for (const link of await footer.getByRole('listitem').getByRole('link').all()) {
        expect(await link.evaluate((a) => { const r = document.createRange(); r.selectNodeContents(a.lastChild!); return r.getClientRects().length; }), await link.innerText()).toBe(1);
    }
});

test('Gymnast stats are for members, and an old link to them asks for a login', async ({ visit, db }) => {
    const out = await visit('/public/gymnasts');
    await expect(out).toHaveURL(/#\/gymnasts$/);
    await expect(out.getByRole('heading', { name: 'Log in to see gymnast stats' })).toBeVisible();
    await expect(out.getByRole('button', { name: 'Log in with Discord' })).toBeVisible();
    const page = await visit('/public/gymnasts', await addPlayer(db, 'Member'));
    await expect(page).toHaveURL(/#\/gymnasts$/);
    await page.getByRole('searchbox', { name: 'Search gymnasts or schools' }).fill('ada archer');
    await expect(page.getByRole('button', { name: 'View performance detail for Ada Archer' })).toHaveCount(1);
    await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Gymnast stats' })).toBeVisible();
});

test('after logging in for the stats, you land on them once', async ({ visit, db }) => {
    const page = await visit('/credits', await addPlayer(db, 'New'));
    await page.evaluate(() => localStorage.setItem('gymcord_pending_stats', '1'));
    await page.goto('/fantasy/');
    await expect(page.getByRole('searchbox', { name: 'Search gymnasts or schools' })).toBeVisible();
    await page.goto('/fantasy/#/');
    await expect(page.getByRole('heading', { name: 'Join a league' })).toBeVisible();
});

test('a member with no league goes to Join', async ({ visit, db }) => {
    const page = await visit('/', await addPlayer(db, 'New'));
    await expect(page.getByRole('heading', { name: 'Join a league' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start a league' })).toBeVisible();
});

test('someone outside the Discord server can’t come in', async ({ visit, db }) => {
    const page = await visit('/', await addPlayer(db, 'Outsider', { member: false }));
    await expect(page.getByRole('heading', { name: 'Only Gymcord members can play' })).toBeVisible();
    await expect(page.getByRole('link', { name: /gymnast stats/i })).toHaveCount(0);
    await page.getByRole('button', { name: 'Log out' }).click();
    await expect(page.getByRole('button', { name: 'Log in with Discord' })).toBeVisible();
});
