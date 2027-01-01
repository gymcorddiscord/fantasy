import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

/** One player in several leagues, listed as Team 1, Team 2 and so on. Team and league names sort differently, and the last one can need a lineup. */
async function leagues(db: any, names: string[], needsLineup = false) {
    const me = await addPlayer(db, 'Me');
    const host = await addPlayer(db, 'Host');
    const teams: any[] = [];
    // The newest league is listed first, so Team 1 joins last.
    for (const [i, name] of [...names.entries()].reverse()) teams.unshift(await addTeam(db, await addLeague(db, host, { name }), me, `Team ${i + 1}`));
    if (needsLineup) await addGymnasts(db, teams[teams.length - 1], [1, 2]);
    return { me, teams, host };
}
const NAMES = ['Delta', 'alpha', 'Charlie', 'Bravo'];

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Edit order' });
const teamsIn = (page: Page) => dialog(page).locator('.league-sheet__team');
const openSwitcher = (page: Page) => page.locator('button.gds-league-switcher').click();
const listed = (page: Page, phone: boolean) => page.locator(phone ? '.league-sheet .league-sheet__team' : '.gds-league-switcher__menu .gds-league-switcher__item-team');
const editOrder = async (page: Page, phone: boolean) => {
    await openSwitcher(page);
    await page.getByRole(phone ? 'button' : 'menuitem', { name: 'Edit order' }).click();
    await expect(dialog(page)).toBeVisible();
};
const leaguesListed = async (page: Page, phone: boolean) => (await listed(page, phone).allTextContents()).filter((t) => t.startsWith('Team'));

test('arrows and Save put leagues in your order, on every device', async ({ visit, db, isMobile }) => {
    const { me, teams, host } = await leagues(db, NAMES);
    const page = await visit(`/leagues/${teams[0].id}/leaderboard`, me);
    await editOrder(page, isMobile);
    await expect(teamsIn(page)).toHaveText(['Team 1', 'Team 2', 'Team 3', 'Team 4']);
    await dialog(page).getByRole('button', { name: /^Team 3/ }).click();
    const up = dialog(page).getByRole('button', { name: 'Move Team 3 up' });
    await up.click();
    await up.click();
    await expect(up).toBeFocused();
    await expect(up).toHaveAttribute('aria-disabled', 'true');
    await expect(teamsIn(page)).toHaveText(['Team 3', 'Team 1', 'Team 2', 'Team 4']);
    await fitsAcross(page);
    await dialog(page).getByRole('button', { name: 'Save order' }).click();
    await expect(page.getByText('Order saved', { exact: true })).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
    // Phones go back to the list. Computers go back to the page.
    if (!isMobile) await openSwitcher(page);
    await expect.poll(() => leaguesListed(page, isMobile)).toEqual(['Team 3', 'Team 1', 'Team 2', 'Team 4']);

    // Another device, after joining one more league.
    await addTeam(db, await addLeague(db, host, { name: 'Aardvark' }), me, 'Team 5');
    const other = await visit(`/leagues/${teams[0].id}/leaderboard`, me);
    await openSwitcher(other);
    await expect.poll(() => leaguesListed(other, isMobile)).toEqual(['Team 5', 'Team 3', 'Team 1', 'Team 2', 'Team 4']);
});

test('the arrow keys move a league, and Cancel or Escape keeps the old order', async ({ visit, db, isMobile }) => {
    const { me, teams } = await leagues(db, NAMES);
    const page = await visit(`/leagues/${teams[0].id}/leaderboard`, me);
    for (const leave of [() => dialog(page).getByRole('button', { name: 'Cancel' }).click(), () => page.keyboard.press('Escape')]) {
        await editOrder(page, isMobile);
        const dots = dialog(page).getByRole('button', { name: /^Move Team 1, number/ });
        await dots.focus();
        await page.keyboard.press('ArrowDown');
        await expect(teamsIn(page)).toHaveText(['Team 2', 'Team 1', 'Team 3', 'Team 4']);
        await expect(dots).toBeFocused();
        await expect(dots).toHaveAccessibleName(/number 2 of 4/);
        await leave();
        await expect(dialog(page)).toHaveCount(0);
        if (isMobile) await page.getByRole('dialog', { name: 'Your leagues' }).getByRole('button', { name: 'Close' }).click();
    }
    await openSwitcher(page);
    await expect.poll(() => leaguesListed(page, isMobile)).toEqual(['Team 1', 'Team 2', 'Team 3', 'Team 4']);
});

test('A to Z goes by league name, and Undo puts it back', async ({ visit, db, isMobile }) => {
    const { me, teams } = await leagues(db, NAMES);
    const page = await visit(`/leagues/${teams[0].id}/leaderboard`, me);
    await editOrder(page, isMobile);
    await dialog(page).getByRole('button', { name: 'Sort A to Z' }).click();
    await expect(dialog(page).locator('.league-sheet__league')).toHaveText(['alpha', 'Bravo', 'Charlie', 'Delta']);
    await dialog(page).getByRole('button', { name: 'Undo' }).click();
    await expect(teamsIn(page)).toHaveText(['Team 1', 'Team 2', 'Team 3', 'Team 4']);
});

test('dragging by the dots moves a league', async ({ visit, db, isMobile }) => {
    const { me, teams } = await leagues(db, NAMES);
    const page = await visit(`/leagues/${teams[0].id}/leaderboard`, me);
    await editOrder(page, isMobile);
    const box = async (n: number) => (await dialog(page).getByRole('button', { name: new RegExp(`^Move Team ${n}, number`) }).boundingBox())!;
    const [from, to] = [await box(4), await box(1)];
    const x = from.x + from.width / 2;
    const [y1, y2] = [from.y + from.height / 2, to.y + to.height / 2 - 6];
    if (isMobile) {
        const touch = await page.context().newCDPSession(page);
        const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', y = 0) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
        await send('touchStart', y1);
        // A short rest picks it up; a swipe would scroll.
        await expect(dialog(page).locator('.dls__row--held')).toHaveCount(1);
        for (let i = 1; i <= 10; i++) {
            await send('touchMove', y1 + ((y2 - y1) * i) / 10);
            await page.waitForTimeout(30);
        }
        await page.waitForTimeout(200);
        await send('touchEnd');
    } else {
        await page.mouse.move(x, y1);
        await page.mouse.down();
        await page.mouse.move(x, y2, { steps: 12 });
        await page.waitForTimeout(200);
        await page.mouse.up();
    }
    await expect(teamsIn(page)).toHaveText(['Team 4', 'Team 1', 'Team 2', 'Team 3']);
});

test('says so when saving fails, and keeps what you did', async ({ visit, db, isMobile }) => {
    const { me, teams } = await leagues(db, NAMES);
    const page = await visit(`/leagues/${teams[0].id}/leaderboard`, me);
    await editOrder(page, isMobile);
    await dialog(page).getByRole('button', { name: 'Sort A to Z' }).click();
    await page.route('**/rpc/set_league_order', (r) => r.abort());
    await dialog(page).getByRole('button', { name: 'Save order' }).click();
    await expect(dialog(page).getByRole('alert')).toContainText('Your order wasn’t saved');
    await page.unroute('**/rpc/set_league_order');
    await dialog(page).getByRole('button', { name: 'Save order' }).click();
    await expect(dialog(page)).toHaveCount(0);
});

test('on phones, leagues that need you still come first, each group in your order', async ({ visit, db, isMobile }) => {
    test.skip(!isMobile, 'computers have no groups');
    const { me, teams } = await leagues(db, NAMES, true);
    const page = await visit(`/leagues/${teams[0].id}/leaderboard`, me);
    await openSwitcher(page);
    // Which leagues need you is looked up when the list opens.
    await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    await page.getByRole('button', { name: 'Edit order' }).click();
    await expect(teamsIn(page)).toHaveText(['Team 1', 'Team 2', 'Team 3', 'Team 4']);
    await dialog(page).getByRole('button', { name: /^Move Team 1, number/ }).focus();
    await page.keyboard.press('ArrowDown');
    await dialog(page).getByRole('button', { name: 'Save order' }).click();
    await expect(page.getByText('Order saved. Leagues that need you still come first.')).toBeVisible();
    await expect(listed(page, true)).toHaveText(['Team 4', 'Team 2', 'Team 1', 'Team 3']);
});

test('one league has nothing to order', async ({ visit, db, isMobile }) => {
    const { me, teams } = await leagues(db, ['Only']);
    const page = await visit(`/leagues/${teams[0].id}/leaderboard`, me);
    await openSwitcher(page);
    await expect(listed(page, isMobile).first()).toBeVisible();
    await expect(page.getByText('Edit order')).toHaveCount(0);
});

test('on computers, twelve leagues scroll inside the menu and Edit order stays in view', async ({ visit, db, isMobile }) => {
    test.skip(isMobile, 'phones have the full screen list');
    const { me, teams } = await leagues(db, Array.from({ length: 12 }, (_, i) => `League ${i + 1}`));
    const page = await visit(`/leagues/${teams[0].id}/leaderboard`, me);
    await page.setViewportSize({ width: 1280, height: 720 });
    await openSwitcher(page);
    for (const name of ['All your teams', 'Create a league', 'Edit order']) await expect(page.getByRole('menuitem', { name })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('menuitem', { name: 'Join a league' })).toHaveCount(0);
    // The line sits between the leagues and All your teams, not above a league.
    const lines = await page.locator('.gds-league-switcher__item').evaluateAll((items) => items.filter((i) => parseFloat(getComputedStyle(i).borderTopWidth) > 0).map((i) => i.textContent));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('All your teams');
});
