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
    await expect(footer.getByRole('navigation', { name: 'Resources' }).getByRole('link')).toHaveText(['Gymnast stats', 'Add to your phone']);
    await expect(footer.getByRole('navigation', { name: 'About' }).getByRole('link')).toHaveText(['Why Gymcord Fantasy?', 'FAQ', 'Updates', 'Credits', 'Terms & Privacy']);
    await footer.getByRole('link', { name: 'Gymnast stats' }).click();
    await expect(page.getByRole('searchbox', { name: 'Search gymnasts or schools' })).toBeVisible();
});

test('anyone can look up gymnast stats without logging in', async ({ visit }) => {
    const page = await visit('/public/gymnasts');
    await page.getByRole('searchbox', { name: 'Search gymnasts or schools' }).fill('ada archer');
    await expect(page.getByRole('button', { name: 'View performance detail for Ada Archer' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^View performance detail/ })).toHaveCount(1);
});

test('a member with no league goes to Join', async ({ visit, db }) => {
    const page = await visit('/', await addPlayer(db, 'New'));
    await expect(page.getByRole('heading', { name: 'Join a league' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start a league' })).toBeVisible();
});

test('someone outside the Discord server can’t come in', async ({ visit, db }) => {
    const page = await visit('/', await addPlayer(db, 'Outsider', { member: false }));
    await expect(page.getByRole('heading', { name: 'Only Gymcord members can play' })).toBeVisible();
    await page.getByRole('button', { name: 'Log out' }).click();
    await expect(page.getByRole('button', { name: 'Log in with Discord' })).toBeVisible();
});
