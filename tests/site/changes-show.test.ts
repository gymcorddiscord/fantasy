import type { Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, pickColors, popupsClosed, test } from './fixtures';

test.use({ moment: 'preseason' });

const switcher = (page: Page) => page.locator('button.gds-league-switcher');
/** The open list: a full screen on phones, a menu on computers. */
const list = (page: Page) => page.locator('.league-sheet, .gds-league-switcher__menu');

/** The header's own list of leagues never loads again after this, so what it shows came with the change itself. */
const holdMyLeagues = (page: Page) => page.route(/\/league_members\?.*user_id=eq\./, (route) => (route.request().method() === 'GET' && !route.request().url().includes('league_id=eq.') ? undefined : route.fallback()));

async function world(db: any) {
    const [me, host] = [await addPlayer(db, 'Me'), await addPlayer(db, 'Host')];
    const mine = await addLeague(db, me, { name: 'My League' });
    const team = await addTeam(db, await addLeague(db, host, { name: 'Their League' }), me, 'My Other Team');
    return { me, host, mine, team };
}

test('a new league name and icon are on the page and in the switcher when the pop-up closes', async ({ visit, db }) => {
    const { me, mine } = await world(db);
    const page = await visit(`/leagues/${mine.host.id}/info?settings=league`, me);
    await expect(switcher(page)).toContainText('My League');
    const badge = switcher(page).locator('.league-badge');
    const before = await badge.innerHTML();
    await holdMyLeagues(page);
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('League name').fill('Renamed League');
    await dialog.locator('[aria-pressed="false"], [role="radio"][aria-checked="false"]').filter({ has: page.locator('svg') }).first().click();
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(dialog).toHaveCount(0);
    // No waiting from here: both are already there.
    expect(await page.locator('.li-title').textContent()).toBe('Renamed League');
    await expect(switcher(page)).toContainText('Renamed League', { timeout: 500 });
    expect(await badge.innerHTML()).not.toBe(before);
    await switcher(page).click();
    await expect(list(page).getByText('Renamed League')).toBeVisible();
    await expect(list(page).getByText('My League')).toHaveCount(0);
    await expect(list(page).getByText('New', { exact: true })).toHaveCount(0);
});

test('new team colors and a new team name show in the switcher and the list of teams', async ({ visit, db }) => {
    const { me, team } = await world(db);
    const page = await visit(`/leagues/${team.id}/info?settings=team`, me);
    const badge = switcher(page).locator('.league-badge');
    await expect(badge).toHaveCSS('background-color', 'rgb(245, 245, 250)');
    await holdMyLeagues(page);
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Team name').fill('Brighter Team');
    await pickColors(dialog, 'Blue', 'Yellow');
    await dialog.getByRole('button', { name: 'Save team' }).click();
    await expect(badge).toHaveCSS('background-color', 'rgb(251, 191, 36)', { timeout: 1000 });
    await expect(page.locator('.li-teams__name', { hasText: 'Brighter Team' })).toBeVisible({ timeout: 500 });
    await switcher(page).click();
    await expect(list(page).getByText('Brighter Team')).toBeVisible();
});

test('a change that isn’t saved leaves everything as it was', async ({ visit, db }) => {
    const { me, mine } = await world(db);
    const page = await visit(`/leagues/${mine.host.id}/info?settings=league`, me);
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('League name').fill('Never Saved');
    await page.route('**/rpc/update_league_settings', (r) => r.abort());
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(dialog.getByRole('alert')).toBeInViewport({ ratio: 1 });
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator('.li-title')).toHaveText('My League');
    await expect(switcher(page)).toContainText('My League');
});

test('a league you leave is off the list right away', async ({ visit, db }) => {
    const { me, team } = await world(db);
    const page = await visit(`/leagues/${team.id}/info?settings=team`, me);
    await page.getByRole('button', { name: 'Leave league' }).click();
    const dialog = page.getByRole('dialog');

    // First it doesn't work, and says so.
    await page.route(/\/league_members\?id=eq/, (r) => (r.request().method() === 'DELETE' ? r.abort() : r.fallback()));
    await dialog.getByRole('button', { name: 'Leave league' }).click();
    await expect(dialog.getByRole('alert')).toContainText('Couldn\'t leave the league');
    await expect(switcher(page)).toContainText('Their League');
    await page.unroute(/\/league_members\?id=eq/);

    await holdMyLeagues(page);
    await dialog.getByRole('button', { name: 'Leave league' }).click();
    await expect(page).toHaveURL(/#\/home/);
    await switcher(page).click();
    await expect(list(page).getByText('My League')).toBeVisible();
    await expect(list(page).getByText('Their League')).toHaveCount(0);
});

test('a host who leaves their team still has the league', async ({ visit, db }) => {
    const { me, mine } = await world(db);
    const page = await visit(`/leagues/${mine.host.id}/info?settings=team`, me);
    await page.getByRole('button', { name: 'Leave league' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(/still be the league host/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Leave league' }).click();
    // The address already named a league before leaving, so wait for the settings to be gone too.
    await expect(dialog).toHaveCount(0);
    await popupsClosed(page);
    await expect(page).toHaveURL(/#\/leagues\/\d+(\/\w+)?$/);
    await switcher(page).click();
    await expect(list(page).getByText('My League')).toBeVisible();
    await expect(list(page).getByText('Host Team')).toHaveCount(0);
});

test('a deleted league is off the list right away', async ({ visit, db }) => {
    const { me, mine } = await world(db);
    const page = await visit(`/leagues/${mine.host.id}/info?settings=delete`, me);
    await expect(switcher(page)).toContainText('My League');
    await holdMyLeagues(page);
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/Type the league name/).fill('My League');
    await dialog.getByRole('button', { name: 'Delete league' }).click();
    await expect(page).toHaveURL(/#\/home/);
    await switcher(page).click();
    await expect(list(page).getByText('Their League')).toBeVisible();
    await expect(list(page).getByText('My League')).toHaveCount(0);
});

test('a team the host renames has its new name when the pop-up closes', async ({ visit, db }) => {
    const { me, mine } = await world(db);
    await addTeam(db, mine, await addPlayer(db, 'Rude'), 'Rude Name');
    const page = await visit(`/leagues/${mine.host.id}/info`, me);
    await page.getByRole('button', { name: 'Manage Rude Name' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /Rename team/ }).click();
    await dialog.getByLabel('Team name').fill('Nice Name');
    await dialog.getByRole('button', { name: 'Save name' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await page.locator('.li-teams__name').allTextContents()).toContain('Nice Name');
});

test('on a slow connection the pop-up doesn’t wait for the page, and the change still arrives', async ({ visit, db }) => {
    const { me, mine } = await world(db);
    const page = await visit(`/leagues/${mine.host.id}/info?settings=league`, me);
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('League name').fill('Slow League');
    await page.route(/\/league_members\?.*[?&]id=eq\./, async (r) => {
        await new Promise((done) => setTimeout(done, 5000));
        await r.fallback();
    });
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await expect(dialog).toHaveCount(0, { timeout: 4500 });
    await expect(page.locator('.li-title')).toHaveText('Slow League');
});
