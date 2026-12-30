import type { Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, popupsClosed, test } from './fixtures';

test.use({ moment: 'preseason' });

const LIVE = { draft_style: 'live', draft_order: 'snake', random_draft_order: false, roster_size: 5, up_count: 2, count_score: 1, autodraft_start_at: '2026-12-28T17:00:00Z' };
const top = (page: Page) => page.getByRole('region', { name: 'On the clock' });
const picker = (page: Page) => page.locator('.tr-fa');
const event = (page: Page, name: string) => picker(page).getByRole('tab', { name, exact: true });
const show = (page: Page) => page.getByRole('button', { name: /^Show [\d,]+ gymnasts?$/ });
const senior = (page: Page) => page.getByRole('button', { name: 'Senior', exact: true });
const openFilters = (page: Page) => picker(page).getByRole('button', { name: /^Sort and filters/ }).click();

async function spinAndPick(page: Page, check?: () => Promise<void>) {
    await expect(top(page).getByText('Your spin')).toBeVisible({ timeout: 20_000 });
    await page.getByRole('region', { name: 'Wheel' }).getByRole('button', { name: 'Spin' }).click();
    await expect(top(page).getByText(/^You spun /)).toBeVisible({ timeout: 10_000 });
    const draft = page.getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).first();
    await expect(draft).toBeVisible();
    await check?.();
    await draft.click();
    await page.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
}

test('the draft pool keeps the score, event and filters between turns, and the score after a reload', async ({ visit, db }) => {
    test.setTimeout(120_000);
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, draft_wheel: 'school' });
    const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    const hana = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    const jo = await visit(`/leagues/${other.id}/draft`, other.player);
    await expect(hana.getByRole('region', { name: 'Live draft' }).getByText('2 of 2')).toBeVisible();
    await hana.getByRole('button', { name: 'Start draft' }).click();
    await expect(top(hana).getByText('Your spin')).toBeVisible();

    // Jo looks around while Hana is up.
    await event(jo, 'VT').click();
    await openFilters(jo);
    await jo.getByRole('button', { name: /^Sort by / }).click();
    await jo.locator('.pf__sorts').getByRole('button', { name: 'Season high' }).click();
    await senior(jo).click();
    await show(jo).click();
    const sorted = picker(jo).getByText('Sorted by VT season high.');
    await expect(sorted).toBeVisible();

    await spinAndPick(hana);
    // Two turns in a row, at two spun schools.
    for (let i = 0; i < 2; i++) {
        await spinAndPick(jo, async () => {
            await expect(sorted).toBeVisible();
            await expect(event(jo, 'VT')).toHaveAttribute('aria-selected', 'true');
            // Everyone at the school shows, not only seniors.
            await openFilters(jo);
            await expect(senior(jo)).toHaveAttribute('aria-pressed', 'false');
            await show(jo).click();
        });
    }
    await expect(top(hana).getByText('Your spin')).toBeVisible({ timeout: 20_000 });
    await expect(sorted).toBeVisible();
    await openFilters(jo);
    await expect(senior(jo)).toHaveAttribute('aria-pressed', 'true');
    await show(jo).click();

    // Coming back hours later: the score is still picked, and nobody is hidden by an old filter.
    await popupsClosed(jo);
    await jo.reload();
    await expect(picker(jo).getByText('Sorted by all-around: event season highs added up.')).toBeVisible();
    await openFilters(jo);
    await expect(senior(jo)).toHaveAttribute('aria-pressed', 'false');
});

test('your own draft list keeps the scores it shows after a reload', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, autodraft_start_at: '2026-12-29T17:00:00Z' });
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) select $1, g, g - 60 from generate_series(61, 75) g', [league.host.id]);
    const page = await visit(`/leagues/${league.host.id}/draft-list`, league.host.player);
    const menu = page.getByRole('group', { name: 'Scores to show on your list' }).getByRole('button').first();
    await menu.click();
    await page.getByRole('option', { name: 'NQS' }).or(page.getByRole('menuitemradio', { name: 'NQS' })).or(page.getByRole('button', { name: 'NQS', exact: true })).first().click();
    await expect(menu).toContainText('NQS');
    await popupsClosed(page);
    await page.reload();
    await expect(menu).toContainText('NQS');
});
