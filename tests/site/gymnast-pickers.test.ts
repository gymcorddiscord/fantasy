import type { Locator, Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

const SHOTS = process.env.SHOTS;
const lastNames = async (list: Locator) => (await list.locator('.tr-pick .tr-g__name').allTextContents()).map((n) => n.trim().split(' ').slice(1).join(' '));

/** Picks two schools and a sort in the filter menu (season high for drafts, A to Z elsewhere), then checks the list, the tags and Clear. */
async function pickAndSort(page: Page, picker: Locator, shot: (name: string) => unknown) {
    const phone = (page.viewportSize()?.width ?? 0) <= 760;
    const button = picker.getByRole('button', { name: /^Sort and filters/ });
    await expect(picker.locator('.tr-g__name').first()).toBeVisible();
    await button.click();
    const menu = picker.getByRole('group', { name: 'Sort and filters' });
    // Drafting offers every score, in a list. The rest offer averages or names.
    const drafting = await menu.getByRole('button', { name: 'Sort by: Average' }).isVisible();
    if (drafting) {
        await menu.getByRole('button', { name: 'Sort by: Average' }).click();
        await shot('sorts');
        await menu.getByRole('button', { name: 'Season high' }).click();
    } else {
        await expect(menu.getByRole('button', { name: 'Scores' })).toHaveAttribute('aria-pressed', 'true');
        await menu.getByRole('button', { name: 'Last name, A to Z' }).click();
    }
    await menu.getByRole('button', { name: 'School: Any' }).click();
    const schools = menu.getByRole('group', { name: 'School' });
    await schools.getByLabel('Cedarville').check();
    await schools.getByLabel('Fernhill').check();
    await shot('menu');
    // In a pop-up the whole menu fits, however long the list is. A page can scroll.
    const inPopUp = await page.getByRole('dialog').isVisible();
    const show = menu.getByRole('button', { name: /^Show \d+ gymnasts/ });
    if (inPopUp) await expect(show).toBeInViewport({ ratio: 1 });
    await fitsAcross(page);
    await menu.getByRole('button', { name: 'School: Cedarville, Fernhill' }).click();
    // The conferences offered allow several too, and only keep schools that fit.
    await menu.getByRole('button', { name: 'Conference: Any' }).click();
    await menu.getByRole('group', { name: 'Conference' }).getByLabel('Conference 1').check();
    await menu.getByRole('button', { name: 'Conference: Conference 1' }).click();
    if (inPopUp) await expect(show).toBeInViewport({ ratio: 1 });
    await shot('menu-top');
    await show.click();

    await expect(button).toHaveAccessibleName('Sort and filters, 4 on');
    await expect(picker.getByText(drafting ? 'Sorted by all-around: event season highs added up.' : 'Sorted by last name, A to Z.')).toBeVisible();
    expect(new Set((await picker.locator('.tr-pick .tr-g__school').allTextContents()).map((s) => s.split(' · ')[0]))).toEqual(new Set(['Cedarville', 'Fernhill']));
    const names = await lastNames(picker);
    expect(names.length).toBeGreaterThan(5);
    if (!drafting) expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    await shot('list');
    await fitsAcross(page);

    // Best match still comes first in a search, and A to Z orders the rest.
    await picker.getByPlaceholder('Search by name or school').fill('Fernhill');
    await expect.poll(async () => new Set(await picker.locator('.tr-pick .tr-g__school').allTextContents()).size).toBe(1);
    const found = await lastNames(picker);
    if (!drafting) expect(found).toEqual([...found].sort((a, b) => a.localeCompare(b)));
    await picker.getByPlaceholder('Search by name or school').fill('');

    await picker.getByRole('button', { name: drafting ? 'Stop sorting by season high' : 'Stop sorting A to Z' }).click();
    await expect(picker.getByText(drafting ? /season highs/ : 'Sorted by last name, A to Z.')).toHaveCount(0);
    await button.click();
    await menu.getByRole('button', { name: 'Clear' }).click();
    await menu.getByRole('button', { name: /^Show \d+ gymnasts/ }).click();
    await expect(button).toHaveAccessibleName('Sort and filters');
    if (phone) await expect(picker.locator('.pf__tags')).toHaveCount(0);
}

test.describe('in the season', () => {
    test.use({ moment: 'season' });

    test('a waiver claim', async ({ visit, db }, info) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'), { trade_mode: 'waiver' });
        const page = await visit(`/leagues/${league.host.id}/trades`, league.host.player);
        await page.getByRole('button', { name: /claim/i }).first().click();
        const picker = page.getByRole('dialog').locator('.tr-fa');
        await pickAndSort(page, picker, (n) => SHOTS && page.screenshot({ path: `${SHOTS}/${info.project.name}-claim-${n}.png` }));

        // Phones draw the scroll bar over the menu's right edge, so nothing sits there.
        const { width, height } = page.viewportSize()!;
        await picker.getByRole('button', { name: /^Sort and filters/ }).click();
        for (const w of [320, width]) {
            await page.setViewportSize({ width: w, height });
            const space = await picker.locator('.pf__body').evaluate((b) => b.getBoundingClientRect().right - Math.max(...[...b.querySelectorAll('button, input, svg')].map((e) => e.getBoundingClientRect().right)));
            expect(space, `room for the scroll bar at ${w}`).toBeGreaterThanOrEqual(16);
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-menu-${w}.png` });
        }
        await picker.getByRole('button', { name: /^Show [\d,]+ gymnasts/ }).click();

        // More than three schools share one tag. On a short screen the menu still fits.
        await page.setViewportSize({ width: page.viewportSize()!.width, height: 600 });
        await picker.getByRole('button', { name: /^Sort and filters/ }).click();
        await picker.getByRole('button', { name: 'School: Any' }).click();
        const boxes = picker.getByRole('group', { name: 'School' }).getByRole('checkbox');
        for (const i of [0, 1, 2, 3]) await boxes.nth(i).check();
        await expect(picker.getByRole('button', { name: /^Show \d+ gymnasts/ })).toBeInViewport({ ratio: 1 });
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-short.png` });
        await picker.getByRole('button', { name: /^Show \d+ gymnasts/ }).click();
        await expect(picker.locator('.pf__tags button')).toHaveText('4 schools');
        await picker.getByRole('button', { name: 'Remove filter: 4 schools' }).click();
        await expect(picker.locator('.pf__tags')).toHaveCount(0);
    });

    test('a trade request', async ({ visit, db }, info) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'), { trade_mode: 'no_trades' });
        const page = await visit(`/leagues/${league.host.id}/trades`, league.host.player);
        await page.getByRole('button', { name: 'Request a trade' }).click();
        await pickAndSort(page, page.getByRole('dialog').locator('.tr-fa'), (n) => SHOTS && page.screenshot({ path: `${SHOTS}/${info.project.name}-trade-${n}.png` }));
    });
});

test.describe('before the season', () => {
    test.use({ moment: 'preseason' });

    test('a draft list', async ({ visit, db }, info) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z' });
        await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, 1, 1)', [league.host.id]);
        const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
        await page.getByRole('button', { name: 'Add gymnasts' }).first().click();
        await page.getByRole('button', { name: 'Skip' }).click();
        await pickAndSort(page, page.getByRole('dialog').locator('.tr-fa'), (n) => SHOTS && page.screenshot({ path: `${SHOTS}/${info.project.name}-list-${n}.png` }));
    });

    test('a live draft', async ({ visit, db }, info) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2027-01-05T01:00:00Z' });
        await addTeam(db, league, await addPlayer(db, 'Player'));
        const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
        await page.getByRole('button', { name: /^Start/ }).click();
        await page.getByRole('button', { name: 'Start now' }).click();
        await pickAndSort(page, page.locator('.tr-fa'), (n) => SHOTS && page.screenshot({ path: `${SHOTS}/${info.project.name}-live-${n}.png` }));
    });
});
