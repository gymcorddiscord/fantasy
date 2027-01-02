import type { Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

const shot = async (page: Page, name: string) => void (process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-${name}.png` })));
const gear = (page: Page) => page.getByRole('button', { name: 'Trade settings' });

test.describe('the gear on the Trades page', () => {
    test.use({ moment: 'preseason' });

    test('a host gets straight to the trade settings, and what they save shows right away', async ({ visit, db }) => {
        const league = await addLeague(db, await addPlayer(db, 'Hana'));
        await addTeam(db, league, await addPlayer(db, 'Jo'));
        const page = await visit(`/leagues/${league.host.id}/trades`, league.host.player);
        await expect(gear(page)).toBeVisible();
        await shot(page, 'page');
        const [icon, rules] = [(await gear(page).boundingBox())!, (await page.getByRole('link', { name: 'Trade rules' }).boundingBox())!];
        expect(Math.min(icon.width, icon.height)).toBeGreaterThanOrEqual(43.9);
        expect(Math.abs(icon.y + icon.height / 2 - rules.y - rules.height / 2), 'on the same line as Trade rules').toBeLessThanOrEqual(1);
        await fitsAcross(page);
        if (process.env.SHOTS && test.info().project.name === 'phone') {
            await page.setViewportSize({ width: 320, height: 700 });
            await shot(page, 'page-320');
            await page.setViewportSize({ width: 360, height: 700 });
        }

        await gear(page).click();
        const settings = page.getByRole('dialog', { name: 'League settings' });
        await expect(settings.getByText('House rules')).toBeVisible();
        await settings.evaluate((d) => Promise.all(d.getAnimations({ subtree: true }).map((a) => a.finished)).catch(() => {}));
        if (process.env.SHOTS) await page.waitForTimeout(500);
        await shot(page, 'settings');
        await settings.getByRole('textbox').last().fill('No trades on meet days');
        await settings.getByRole('button', { name: 'Save changes' }).click();
        await expect(settings).toHaveCount(0);
        await expect(page.getByText('House rules: No trades on meet days')).toBeVisible();
        expect(page.url()).toContain('/trades');
    });

    test('turning trades off takes the page out of a tab that is gone', async ({ visit, db }) => {
        const league = await addLeague(db, await addPlayer(db, 'Hana'), { trade_mode: 'no_trades', waiver_process_day: null });
        const page = await visit(`/leagues/${league.host.id}/trades`, league.host.player);
        await gear(page).click();
        const settings = page.getByRole('dialog', { name: 'League settings' });
        await settings.getByText('No trades', { exact: true }).click();
        await settings.getByRole('button', { name: 'Save changes' }).click();
        await expect(page.getByRole('heading', { name: 'This league has no trades' })).toBeVisible();
    });

    test('players and admins who do not host the league have no gear', async ({ visit, db }) => {
        const league = await addLeague(db, await addPlayer(db, 'Hana'));
        const jo = await addTeam(db, league, await addPlayer(db, 'Jo'));
        const ada = await addTeam(db, league, await addPlayer(db, 'Ada', { admin: true }));
        for (const team of [jo, ada]) {
            const page = await visit(`/leagues/${team.id}/trades`, team.player);
            await expect(page.getByRole('link', { name: 'Trade rules' })).toBeVisible();
            await expect(gear(page)).toHaveCount(0);
        }
    });

    test('host-approved trades say they include injury trades, and when those open', async ({ visit, db }) => {
        const note = /^Includes injury trades/;
        const open = async (settings: object) => {
            const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'live', manual_injury_trades: true, any_reason_swaps: true, ...settings });
            const page = await visit(`/leagues/${league.host.id}/trades`, league.host.player);
            await gear(page).click();
            const settingsBox = page.getByRole('dialog', { name: 'League settings' });
            await expect(settingsBox.getByText('House rules')).toBeVisible();
            return { page, box: settingsBox };
        };
        const { page, box } = await open({});
        await expect(box.getByText(note)).toHaveText('Includes injury trades, which open right after the draft. Trades for any other reason open when Week 1 locks.');
        // Inactive teams sit right under the trade choices, above the waiver settings.
        const y = async (text: string) => (await box.getByText(text, { exact: true }).boundingBox())!.y;
        expect(await y('Inactive teams')).toBeGreaterThan(await y('No trades'));
        expect(await y('Inactive teams')).toBeLessThan(await y('Waivers run'));
        await fitsAcross(page);
        if (process.env.SHOTS) await page.waitForTimeout(600);
        await shot(page, 'injury-note');
        await box.getByRole('checkbox', { name: /^Host-approved trades/ }).uncheck();
        await expect(box.getByText(note)).toHaveCount(0);
        await expect(box.getByText('Let teams ask you for an injury swap outside of waivers.')).toBeVisible();

        const elsewhere = await open({ draft_style: 'previously_drafted' });
        await expect(elsewhere.box.getByText(note)).toHaveText('Includes injury trades. They all open when Week 1 locks.');
        const filled = await open({ draft_style: 'previously_drafted', placeholders: true });
        await expect(filled.box.getByText(note)).toHaveText('Includes injury trades. Trades for any other reason open when Week 1 locks.');
    });
});

test('once Week 1 has locked, every trade is open, so the settings only say injuries are included', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { trade_mode: 'no_trades', waiver_process_day: null });
    const page = await visit(`/leagues/${league.host.id}/trades`, league.host.player);
    await gear(page).click();
    await expect(page.getByRole('dialog', { name: 'League settings' }).getByText(/^Includes injury trades/)).toHaveText('Includes injury trades.');
});
