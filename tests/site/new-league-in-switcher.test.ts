import type { Locator, Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, test, joinLeague } from './fixtures';

test.use({ moment: 'preseason' });

const switcher = (page: Page) => page.locator('.gds-league-switcher');
/** The open list: a full screen on phones, a menu on computers. */
const list = (page: Page) => page.locator('.league-sheet, .gds-league-switcher__menu');

const teams = (page: Page) => list(page).locator('.league-sheet__team, .gds-league-switcher__item-team');

/** Requests for my list of leagues never answer after this, as on a very slow connection. */
const holdMyLeagues = (page: Page) => page.route(/\/league_members\?.*user_id=eq\./, (route) => (route.request().method() === 'GET' && !route.request().url().includes('league_id=eq.') ? undefined : route.fallback()));

async function fillWizard(page: Page): Promise<Locator> {
    const wizard = page.getByRole('dialog');
    await wizard.getByLabel('League name').fill('Brand New League');
    await wizard.getByLabel('Team name').fill('Brand New Team');
    await wizard.getByRole('button', { name: 'Blue' }).click();
    await wizard.getByRole('button', { name: 'White' }).click();
    for (let i = 0; i < 4; i++) await wizard.getByRole('button', { name: /^Next/ }).click();
    return wizard;
}

async function startSecondLeague(page: Page) {
    await switcher(page).click();
    await list(page).getByText('Create a league').click();
    return fillWizard(page);
}

test('a league just created is in the switcher without waiting for the list to load again', async ({ visit, db, isMobile }) => {
    const me = await addPlayer(db, 'Me');
    const first = await addLeague(db, me, { name: 'First League' });
    const page = await visit(`/leagues/${first.host.id}`, me);
    await expect(switcher(page)).toContainText('First League');
    const wizard = await startSecondLeague(page);
    await holdMyLeagues(page);
    await wizard.getByRole('button', { name: /^Create/ }).click();
    await expect(page.getByRole('heading', { name: 'Brand New League is ready' })).toBeVisible();
    await expect(switcher(page)).toContainText('Brand New League', { timeout: 1000 });
    await page.keyboard.press('Escape');
    await switcher(page).click();
    await expect(list(page).getByText('Brand New League')).toBeVisible();
    await expect(list(page).getByText('First League')).toBeVisible();
    await expect(teams(page).first()).toHaveText(/^Brand New Team/);

    // It says New in the list, never in the header, and only the first time the list opens.
    const isNew = list(page).getByText('New', { exact: true });
    await expect(isNew).toHaveCount(1);
    await expect(list(page).locator('button', { has: page.getByText('New', { exact: true }) })).toContainText('Brand New League');
    await expect(switcher(page).getByText('New', { exact: true })).not.toBeVisible();
    if (isMobile) await page.getByRole('button', { name: 'Close', exact: true }).click();
    else await page.keyboard.press('Escape');
    await expect(list(page)).toHaveCount(0);
    await switcher(page).click();
    await expect(list(page).getByText('Brand New League')).toBeVisible();
    await expect(isNew).toHaveCount(0);
});

test('so is a first league', async ({ visit, db }) => {
    const page = await visit('/join', await addPlayer(db, 'Me'));
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = await fillWizard(page);
    await holdMyLeagues(page);
    await wizard.getByRole('button', { name: /^Create/ }).click();
    await expect(switcher(page)).toContainText('Brand New League');
});

test('so is a league just joined', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { name: 'Joined League' });
    const { rows } = await db.query('select join_code from leagues where id = $1', [league.id]);
    const me = await addPlayer(db, 'Me');
    // With someone else in it, so it isn't in the Needs players group above.
    await addTeam(db, await addLeague(db, me, { name: 'First League' }), await addPlayer(db, 'Friend'));
    const page = await visit(`/join/${rows[0].join_code}`, me);
    await expect(page.getByRole('heading', { name: 'Join Joined League' })).toBeVisible();
    await holdMyLeagues(page);
    await joinLeague(page);
    await page.getByLabel('Team name').fill('Joining Team');
    await page.getByRole('button', { name: 'Save team' }).click();
    await expect.poll(async () => (await db.query('select team_name from league_members where league_id = $1 and user_id = $2', [league.id, me.id])).rows).toEqual([{ team_name: 'Joining Team' }]);
    const { rows: [team] } = await db.query('select id from league_members where league_id = $1 and user_id = $2', [league.id, me.id]);
    await page.evaluate((id) => { window.location.hash = `#/leagues/${id}`; }, team.id);
    await expect(switcher(page)).toContainText('Joined League');
    await switcher(page).click();
    await expect(teams(page).first()).toHaveText(/^Joining Team/);
});

test('a league joined on another device shows up on coming back to the tab', async ({ visit, db }) => {
    const me = await addPlayer(db, 'Me');
    const first = await addLeague(db, me, { name: 'First League' });
    await addTeam(db, first, await addPlayer(db, 'Friend')); // So it isn't in the Needs players group above.
    const page = await visit(`/leagues/${first.host.id}`, me);
    await expect(switcher(page)).toContainText('First League');
    await addTeam(db, await addLeague(db, await addPlayer(db, 'Host'), { name: 'Elsewhere League' }), me, 'Elsewhere Team');
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await switcher(page).click();
    await expect(list(page).getByText('Elsewhere League')).toBeVisible();
    await expect(teams(page).first()).toHaveText('Elsewhere Team');
});
