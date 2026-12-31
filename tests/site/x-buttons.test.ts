import type { Locator, Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, popupsClosed, test } from './fixtures';

// Made-up data: the draft is days away, so the draft list can still change.
test.use({ moment: 'preseason' });
const SHOTS = process.env.SHOTS;
const list = 'insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, 1, 1), ($1, 4, 2), ($1, 9, 3), ($1, 12, 4)';

/** Big enough to see (20px, 24px to close something on a phone) and to tap (44px). */
async function easyToSee(x: Locator, { close = false, tap = 44 } = {}) {
    await expect(x).toBeVisible();
    const phone = (x.page().viewportSize()?.width ?? 0) <= 760;
    // A gymnast's pop-up draws its own thin X with ::before, in place of the design system's.
    const width = await x.evaluate((b) => b.querySelector('svg')!.getBoundingClientRect().width || parseFloat(getComputedStyle(b, '::before').width));
    expect(width, 'the X itself').toBeGreaterThanOrEqual(close && phone ? 24 : 20);
    const box = (await x.boundingBox())!;
    // Browsers give 44 pixels as 43.999996 now and then.
    expect(Math.min(box.width, box.height), 'the room to tap it').toBeGreaterThanOrEqual(tap - 0.01);
}

test('X buttons are easy to see', async ({ visit, db }, info) => {
    const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-${name}.png` }); };
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z' });
    await db.query(list, [league.host.id]);
    const check = (x: Locator, o = {}) => (SHOTS ? Promise.resolve() : easyToSee(x, o));

    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    const remove = page.getByRole('button', { name: /^Remove [A-Z]/ });
    await expect(remove).toHaveCount(4);
    await check(remove.first());
    await page.waitForTimeout(SHOTS ? 600 : 0);
    await shot(page, '1-draft-tab');

    // The draft list pop-up, its search and its filters.
    await page.getByRole('button', { name: 'Add gymnasts' }).click();
    const dialog = page.getByRole('dialog');
    await page.getByRole('button', { name: 'Skip' }).click();
    await check(dialog.getByRole('button', { name: 'Close', exact: true }), { close: true });
    await shot(page, '2-draft-list');
    await dialog.getByPlaceholder(/search/i).last().fill('Archer');
    await check(dialog.getByRole('button', { name: 'Clear search' }), { tap: 32 });
    await shot(page, '3-search');
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();

    // A gymnast's stats.
    await page.locator('.tr-g__name').first().click();
    await check(dialog.getByRole('button', { name: 'Close', exact: true }), { close: true });
    await shot(page, '4-gymnast');
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();

    await popupsClosed(page);
    await page.goto('/fantasy/#/gymnasts');
    await page.getByLabel('Search gymnasts or schools').fill('Archer');
    await check(page.getByRole('button', { name: 'Clear search' }));
    await page.waitForTimeout(SHOTS ? 600 : 0);
    await shot(page, '5-stats-search');
    await page.goto('/fantasy/#/join');
    await page.getByRole('button', { name: 'Start a league' }).click();
    await expect(dialog.getByRole('heading', { name: 'How will you draft?' })).toBeVisible();
    await check(dialog.getByRole('button', { name: 'Close', exact: true }), { close: true });
    await shot(page, '6-create');
});

test('X buttons are easy to see in a live draft', async ({ visit, db }, info) => {
    const shot = async (page: Page, name: string) => { if (SHOTS) await page.waitForTimeout(600), await page.screenshot({ path: `${SHOTS}/${info.project.name}-${name}.png` }); };
    const check = (x: Locator, o = {}) => (SHOTS ? Promise.resolve() : easyToSee(x, o));
    const live = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', draft_order: 'snake', random_draft_order: false, autodraft_start_at: '2026-12-28T17:00:00Z', up_count: 2, count_score: 1 });
    const other = await addTeam(db, live, await addPlayer(db, 'Jo'), 'Jo Team');
    await db.query(list, [other.id]);
    // Your own pick swaps the X for a Draft button, so look while the host picks first.
    const host = await visit(`/leagues/${live.host.id}/draft`, live.host.player);
    const page = await visit(`/leagues/${other.id}/draft`, other.player);
    await expect(host.getByRole('region', { name: 'Live draft' }).getByText('2 of 2')).toBeVisible();
    await host.getByRole('button', { name: 'Start draft' }).click();
    await page.getByRole('tab', { name: /^Draft list/ }).click();
    const remove = page.locator('.ld-mylist').getByRole('button', { name: /^Remove [A-Z]/ });
    await check(remove.last());
    await remove.first().scrollIntoViewIfNeeded();
    await shot(page, '7-live-draft');
});
