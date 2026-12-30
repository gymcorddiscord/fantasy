import type { Locator, Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, test } from './fixtures';

test.use({ moment: 'preseason' });

/** Spots in the open menu where something else is on top, named by what covers them. */
const covered = (menu: Locator) =>
    menu.evaluate((m) => {
        const r = m.getBoundingClientRect();
        const found = new Set<string>();
        for (let y = r.top + 8; y < Math.min(r.bottom, innerHeight) - 8; y += 12)
            for (const x of [0.1, 0.5, 0.9]) {
                const at = document.elementFromPoint(r.left + r.width * x, y);
                if (at && !m.contains(at)) found.add(at.className?.toString() || at.tagName);
            }
        return [...found];
    });

async function menusOnTop(page: Page, phone: boolean, tall = true) {
    // Phones open the leagues as a full screen of their own.
    if (!phone) {
        await page.locator('.gds-league-switcher').click();
        const leagues = page.locator('.gds-league-switcher__menu');
        await expect(leagues).toBeVisible();
        if (tall) expect((await leagues.boundingBox())!.height).toBeGreaterThan(250);
        expect(await covered(leagues)).toEqual([]);
        await page.keyboard.press('Escape');
        await expect(leagues).toHaveCount(0);
    }
    await page.locator('.account-menu > button').click();
    const account = page.locator('.account-menu .gds-dropdown__menu');
    await expect(account).toBeVisible();
    expect(await covered(account)).toEqual([]);
    await page.keyboard.press('Escape');
}

test('header menus open over the pinned part of the draft room and other pages', async ({ visit, db }, info) => {
    test.setTimeout(90_000);
    const phone = info.project.name === 'phone';
    const host = await addPlayer(db, 'Hana');
    const league = await addLeague(db, host, { draft_style: 'live', draft_order: 'snake', random_draft_order: false, autodraft_start_at: '2026-12-28T17:00:00Z' });
    await addTeam(db, league, await addPlayer(db, 'Jo'));
    for (let i = 0; i < 6; i++) await addLeague(db, host);

    const page = await visit(`/leagues/${league.host.id}/draft`, host);
    await page.getByRole('button', { name: 'Start draft' }).click();
    await page.getByRole('button', { name: 'Start now' }).click();
    await expect(page.getByRole('region', { name: 'On the clock' })).toBeVisible();
    await menusOnTop(page, phone);

    for (const path of ['gymnasts', `leagues/${league.host.id}/lineups`, `leagues/${league.host.id}/info`]) {
        await page.goto(`/fantasy/#/${path}`);
        await expect(page.locator('.account-menu > button')).toBeVisible();
        await page.waitForTimeout(400);
        await menusOnTop(page, phone);
    }
});
