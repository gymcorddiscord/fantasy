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
});
