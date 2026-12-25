import { expect, test } from './fixtures';

const PAGES = ['/', '/why', '/feedback', '/create', '/join/ABC123', '/leagues/1', '/league/1', '/gymnasts'];

test('every page with a login button has help under it', async ({ visit }) => {
    for (const path of PAGES) {
        const page = await visit(path);
        const main = page.getByRole('main');
        await expect(main.getByRole('button', { name: 'Log in with Discord' }), path).toBeVisible();
        await expect(main.getByText('Trouble logging in?'), path).toHaveCount(1);
        await expect(main.getByText('Discord says you’re not verified'), path).toBeHidden();
        await page.close();
    }
});

test('the help opens in place, under the button', async ({ visit }) => {
    const page = await visit('/create?name=Bite%20Club');
    await page.getByText('Trouble logging in?').click();
    await expect(page.getByText('Discord says you’re not verified')).toBeVisible();
    await expect(page).toHaveURL(/create\?name=Bite/);
    await expect(page.getByRole('button', { name: 'Log in with Discord' })).toBeInViewport();
});
