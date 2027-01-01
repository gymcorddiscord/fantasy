import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, putUp } from '../lib/world.mjs';
import { expect, test } from './fixtures';

const pick = async (page: Page, name: string, more = false) => {
    await page.locator('.lu-toolbar .gds-dropdown__trigger').click();
    if (more) {
        await page.locator('.lu-toolbar').getByRole('button', { name: 'More', exact: true }).click();
        // Tapping the same place again right away counts as a double tap.
        await page.waitForTimeout(450);
    }
    await page.getByRole('option', { name, exact: name === 'Average' }).click();
};
/** The vault column, top to bottom. */
const vaults = (page: Page) => page.getByRole('checkbox', { name: /, Vault/ }).locator('.lu-pick__score').allInnerTexts();
const total = (page: Page) => page.locator('.lu-proj__num').innerText();

test.describe('in the season', () => {
    test.use({ moment: 'season' });

    test('Lineups shows counts, hit rates and places, and those go by averages for Select top and the total', async ({ visit, db, isMobile }) => {
        const ids = [0, 1, 2, 3, 4].map((i) => (isMobile ? 21 : 31) + i);
        const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 6, up_count: 3, count_score: 2 });
        await addGymnasts(db, host, ids);
        await putUp(db, host, 4, 'vault', ids.slice(0, 2));
        const page = await visit(`/leagues/${host.id}/lineups`, host.player);
        let loads = 0;
        page.on('request', (r) => r.url().includes('rpc/gymnast_season_scores') && loads++);
        await pick(page, 'Average');
        await page.getByRole('button', { name: 'Lineup options' }).click();
        await page.getByRole('menuitem', { name: 'Show projected score' }).click();
        const byAverage = await total(page);

        await pick(page, '9.9+ scores', true);
        const counts = async () => (await db.query(`select count(*) filter (where score >= 9.9)::int as n from scores where season_year = 2027 and week_number <= 3 and event = 'vault' and gymnast_id = any($1) group by gymnast_id`, [ids])).rows.map((r) => String(r.n)).sort().reverse();
        await expect.poll(async () => (await vaults(page)).sort().reverse()).toEqual(await counts());
        expect(await total(page)).toBe(byAverage);
        await page.getByRole('button', { name: 'About your projected total' }).click();
        await expect(page.getByRole('tooltip')).toContainText('This is a guess from averages. It doesn’t use “9.9+ scores” because that can’t be added up as a score.');
        await page.keyboard.press('Escape');

        // Three scores this season aren't enough for a hit rate, so it's last season's.
        await pick(page, 'Hit rate %', true);
        await expect.poll(async () => (await vaults(page)).every((v) => /^\d+%$/.test(v))).toBe(true);
        await expect(page.locator('.lu-toolbar__note')).toHaveText('Last season');
        await expect(page.locator('.lu-meaning')).toContainText('0.15 below her median');
        await pick(page, 'Meets competed %', true);
        await expect.poll(() => vaults(page)).toEqual(ids.map(() => '100%'));
        await pick(page, 'Rank on team', true);
        await expect.poll(async () => (await vaults(page)).every((v) => /^#\d+’?$/.test(v))).toBe(true);
        const places = (await vaults(page)).map((v) => parseInt(v.slice(1)));
        if (isMobile) expect(places, 'the best place comes first').toEqual([...places].sort((a, b) => a - b));
        expect(loads, 'each season loads once').toBe(2);

        await page.getByRole('button', { name: 'Lineup options' }).click();
        await page.getByRole('menuitem', { name: isMobile ? 'Select top 3 on vault by average' : 'Select top 3 on every event by average' }).click();
        await expect(page.getByText(/Put up your top 3 on .*, by average\./)).toBeVisible();

        // It's remembered.
        await page.reload();
        await expect(page.locator('.lu-toolbar .gds-dropdown__trigger')).toHaveText('Rank on team');
        await expect.poll(async () => (await vaults(page)).every((v) => /^#\d+/.test(v))).toBe(true);
    });

    test('A double tap on More doesn’t pick what lands under it', async ({ visit, db }) => {
        const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5, up_count: 3, count_score: 2 });
        await addGymnasts(db, host, [43, 44]);
        const page = await visit(`/leagues/${host.id}/lineups`, host.player);
        const trigger = page.locator('.lu-toolbar .gds-dropdown__trigger');
        await trigger.click();
        await page.locator('.lu-toolbar').getByRole('button', { name: 'More', exact: true }).dblclick();
        await expect(page.getByRole('option', { name: 'Rank on team' })).toBeVisible();
        await expect(trigger).toHaveText('Most recent');
    });

    test('If a stat doesn’t load, Lineups goes back to averages', async ({ visit, db }) => {
        const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5, up_count: 3, count_score: 2 });
        await addGymnasts(db, host, [41, 42]);
        const page = await visit(`/leagues/${host.id}/lineups`, host.player);
        await page.route('**/rpc/gymnast_season_scores', (route) => route.abort());
        await pick(page, 'Hit rate %', true);
        await expect(page.getByText('Those stats didn\'t load, so you\'re seeing averages. Check your connection and try again.')).toBeVisible();
        await expect(page.locator('.lu-toolbar .gds-dropdown__trigger')).toHaveText('Average');
        await expect(page.getByRole('checkbox', { name: /, Vault, 9\.\d{3}/ }).first()).toBeVisible();
    });
});

test.describe('before the season', () => {
    test.use({ moment: 'preseason' });

    test('Level 10 highs show for freshmen, Level 9 after Level 10', async ({ visit, db, isMobile }) => {
        // Every fourth gymnast is a freshman.
        const [ten, nine, junior] = isMobile ? [244, 248, 241] : [252, 256, 249];
        for (const [id, level, vault] of [[ten, '10', 9.7], [nine, '9', 9.9]]) await db.query('insert into gymnast_club_highs (gymnast_id, level, vault, source_url) values ($1, $2, $3, $4) on conflict (gymnast_id) do update set level = excluded.level, vault = excluded.vault', [id, level, vault, 'https://example.test']);
        const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5, up_count: 3, count_score: 2 });
        await addGymnasts(db, host, [junior, nine, ten]);
        const page = await visit(`/leagues/${host.id}/lineups`, host.player);
        await pick(page, 'Level 10 high', true);
        if (!isMobile) await page.getByRole('button', { name: 'Vault' }).click();
        await expect.poll(async () => (await vaults(page)).map((v) => v.replace(/\s+/g, ' '))).toEqual(['9.700', 'L9 9.900', '—']);
        await expect(page.locator('.lu-meaning')).toContainText('Only freshmen have one');
    });
});
