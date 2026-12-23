import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

const WEEK = 4; // The open week in the "season" copy.

/** One player in `count` leagues. The first has a lineup, the second has gymnasts but no lineup, the rest have no gymnasts. */
async function leagues(db: any, count: number) {
    const me = await addPlayer(db, 'Me');
    const host = await addPlayer(db, 'Host');
    const teams = [];
    for (let i = 1; i <= count; i++) teams.push(await addTeam(db, await addLeague(db, host, { name: `Switcher League ${i}` }), me, `Switcher Team ${i}`));
    await addGymnasts(db, teams[0], [1, 2]);
    await putUp(db, teams[0], WEEK, 'vault', [1]);
    if (teams[1]) await addGymnasts(db, teams[1], [1, 2]);
    return { me, teams };
}

const sheet = (page: Page) => page.getByRole('dialog', { name: 'Your leagues' });
const openSwitcher = (page: Page) => page.locator('.gds-league-switcher').click();
const scrolls = (page: Page) => page.locator('.league-sheet .gds-dialog__body').evaluate((el) => el.scrollHeight - el.clientHeight > 1);

test.describe('on a phone', () => {
    test.skip(({ isMobile }) => !isMobile, 'computers keep the drop-down menu');

    test('twelve leagues fit on an iPhone screen without scrolling', async ({ visit, db }) => {
        const { me, teams } = await leagues(db, 12);
        const page = await visit(`/leagues/${teams[0].id}/lineups`, me);
        // An iPhone's 664, plus the 32 the test site's banner takes.
        await page.setViewportSize({ width: 390, height: 696 });
        // Every league all set: headings only show when something needs you.
        await putUp(db, teams[1], WEEK, 'vault', [1]);
        await openSwitcher(page);
        await expect(sheet(page).getByRole('listitem')).toHaveCount(12);
        await expect(sheet(page).getByText('Switcher Team 12', { exact: true })).toBeInViewport({ ratio: 1 });
        await expect(sheet(page).getByRole('button', { name: 'Join a league' })).toBeInViewport({ ratio: 1 });
        await expect(sheet(page).getByRole('button', { name: 'Create a league' })).toBeInViewport({ ratio: 1 });
        expect(await scrolls(page)).toBe(false);
        // Smaller screens scroll the list only, and never sideways.
        await page.setViewportSize({ width: 320, height: 568 });
        expect(await scrolls(page)).toBe(true);
        await expect(sheet(page).getByRole('button', { name: 'Join a league' })).toBeInViewport({ ratio: 1 });
        await fitsAcross(page);
    });

    test('says which leagues still need a lineup, and drops the label once one is set', async ({ visit, db }) => {
        const { me, teams } = await leagues(db, 3);
        const page = await visit(`/leagues/${teams[0].id}/leaderboard`, me);
        await openSwitcher(page);
        const row = (n: number) => sheet(page).getByRole('button', { name: `Switcher Team ${n}` });
        await expect(row(2)).toContainText('Lineups not yet set');
        await expect(sheet(page).getByText('Lineups not yet set')).toHaveCount(1);
        await expect(row(1)).toHaveAttribute('aria-current', 'true');
        // The one that needs you comes first, under its own heading.
        await expect(sheet(page).getByRole('heading', { name: 'Needs you' })).toBeVisible();
        await expect(sheet(page).locator('.league-sheet__team')).toHaveText(['Switcher Team 2', 'Switcher Team 1', 'Switcher Team 3']);
        await page.waitForTimeout(700); // The list stops waiting for answers after half a second. The label stays.
        await expect(row(2)).toContainText('Lineups not yet set');
        await row(2).click();
        await expect(page).toHaveURL(new RegExp(`/leagues/${teams[1].id}/lineups`));
        await expect(sheet(page)).toHaveCount(0);

        await putUp(db, teams[1], WEEK, 'beam', [2]);
        await openSwitcher(page);
        await expect(row(2)).toHaveAttribute('aria-current', 'true');
        await expect(sheet(page).getByText('Lineups not yet set')).toHaveCount(0);
    });

    test('a host sees trades to review, and everyone sees their place', async ({ visit, db }) => {
        const host = await addPlayer(db, 'Host');
        const l = await addLeague(db, host, { trade_mode: 'no_trades', practice_and_drop: false });
        const rival = await addTeam(db, l, await addPlayer(db, 'Rival'));
        await addGymnasts(db, l.host, [1, 2]);
        await addGymnasts(db, rival, [3, 4]);
        for (const week of [1, 2, 3, WEEK]) await putUp(db, l.host, week, 'vault', [1, 2]);
        const page = await visit(`/leagues/${l.host.id}/leaderboard`, host);
        await openSwitcher(page);
        await expect(sheet(page).getByText('1st', { exact: true })).toBeVisible();
        await expect(sheet(page).getByRole('heading', { name: 'Needs you' })).toHaveCount(0);
        await sheet(page).getByRole('button', { name: 'Close' }).click();

        await db.query(`insert into trade_requests (league_id, league_member_id, drop_ids, add_ids, reason) values ($1, $2, '{3}', '{9}', 'Out for the season')`, [l.id, rival.id]);
        await openSwitcher(page);
        await sheet(page).getByRole('button', { name: /1 trade to review/ }).click();
        await expect(page).toHaveURL(new RegExp(`/leagues/${l.host.id}/trades\\?tab=host`));
    });

    test('closes with the close button or Escape, and opens Join and Create', async ({ visit, db }) => {
        const { me, teams } = await leagues(db, 2);
        const page = await visit(`/leagues/${teams[0].id}/lineups`, me);
        await openSwitcher(page);
        await sheet(page).getByRole('button', { name: 'Close' }).click();
        await expect(sheet(page)).toHaveCount(0);
        await openSwitcher(page);
        await page.keyboard.press('Escape');
        await expect(sheet(page)).toHaveCount(0);
        await expect(page.locator('.gds-league-switcher')).toBeFocused();
        await openSwitcher(page);
        await sheet(page).getByRole('button', { name: 'Create a league' }).click();
        await expect(page.getByLabel('League name')).toBeVisible();
        await page.goto(`/fantasy/#/leagues/${teams[0].id}/leaderboard`);
        await page.reload();
        await openSwitcher(page);
        await sheet(page).getByRole('button', { name: 'Join a league' }).click();
        await expect(page).toHaveURL(/#\/join/);
    });
});

test.describe('before Week 1 locks', () => {
    test.use({ moment: 'preseason' });
    test('a partly set Week 1 lineup still counts as not set', async ({ visit, db, isMobile }) => {
        test.skip(!isMobile, 'computers keep the drop-down menu');
        const me = await addPlayer(db, 'Me');
        const team = (await addLeague(db, me)).host; // Three up on each event.
        await addGymnasts(db, team, [1, 2, 3]);
        for (const event of ['vault', 'bars', 'beam']) await putUp(db, team, 1, event, [1, 2, 3]);
        await putUp(db, team, 1, 'floor', [1, 2]);
        const page = await visit(`/leagues/${team.id}/lineups`, me);
        await openSwitcher(page);
        await expect(sheet(page).getByText('Lineups not yet set')).toBeVisible();
        await sheet(page).getByRole('button', { name: 'Close' }).click();
        await putUp(db, team, 1, 'floor', [3]);
        const answer = page.waitForResponse((r) => r.url().includes('lineup_selections') && r.url().includes('league_members'));
        await openSwitcher(page);
        await answer;
        await expect(sheet(page).getByText('Lineups not yet set')).toHaveCount(0);
    });
});

test('computers keep the drop-down menu', async ({ visit, db, isMobile }) => {
    test.skip(isMobile, 'phones have the full screen list');
    const { me, teams } = await leagues(db, 2);
    const page = await visit(`/leagues/${teams[0].id}/lineups`, me);
    await openSwitcher(page);
    await expect(page.locator('.gds-league-switcher__menu')).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
});
