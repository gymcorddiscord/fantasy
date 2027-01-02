import type { Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

const shot = async (page: Page, name: string) => void (process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-${name}.png` })));
const gear = (page: Page) => page.getByRole('button', { name: 'Trade settings' });

const WAIVERS_ONLY = /^Teams can ask you to replace an injured gymnast/;
const INCLUDED = /^Included with host-approved trades/;

/** A new league's trade settings, opened from its Trades page. */
async function openTrades(visit: (path: string, player: any) => Promise<Page>, db: any, settings: object) {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'live', ...settings });
    const page = await visit(`/leagues/${league.host.id}/trades`, league.host.player);
    await expect(gear(page)).toBeVisible();
    await shot(page, '1-gear');
    await gear(page).click();
    const box = page.getByRole('dialog', { name: 'League settings' });
    await expect(box.getByText('House rules')).toBeVisible();
    return { page, box, league };
}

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

    test('injury trades have their own box, which host-approved trades include and no trades rules out', async ({ visit, db }) => {
        const { page, box, league } = await openTrades(visit, db, {});
        const injury = box.getByRole('checkbox', { name: /^Injury trades/ });
        const [waivers, host, none] = [/^Waiver wire/, /^Host-approved trades/, /^No trades/].map((name) => box.getByRole('checkbox', { name }));
        const saved = async () => (await db.query('select trade_mode, manual_injury_trades, any_reason_swaps from leagues where id = $1', [league.id])).rows[0];
        await expect(injury).not.toBeChecked();
        await expect(injury).toBeEnabled();
        await expect(box.getByText(WAIVERS_ONLY)).toHaveText('Teams can ask you to replace an injured gymnast as soon as the draft is done. You approve each one.');
        // Inactive teams sit right under the trade choices, above the waiver settings.
        const y = async (text: string) => (await box.getByText(text, { exact: true }).boundingBox())!.y;
        expect(await y('Injury trades')).toBeGreaterThan(await y('Host-approved trades'));
        expect(await y('Injury trades')).toBeLessThan(await y('No trades'));
        expect(await y('Inactive teams')).toBeGreaterThan(await y('No trades'));
        expect(await y('Inactive teams')).toBeLessThan(await y('Waivers run'));
        if (process.env.SHOTS) await page.waitForTimeout(600);
        await shot(page, '2-waivers');

        await injury.check();
        await fitsAcross(page);
        await shot(page, '3-injury');
        await host.check();
        await expect(injury).toBeChecked();
        await expect(injury).toBeDisabled();
        await expect(box.getByText(INCLUDED)).toHaveText('Included with host-approved trades. They open right after the draft, and other swaps open when Week 1 locks.');
        await shot(page, '4-host');
        await none.check();
        await expect(injury).not.toBeChecked();
        await expect(injury).toBeDisabled();
        await expect(box.getByText('Turn on the waiver wire to allow these.')).toBeVisible();
        await fitsAcross(page);
        await shot(page, '5-none');
        // Back to the waiver wire, and the host's own choice is still there.
        await waivers.check();
        await expect(injury).toBeChecked();
        await box.getByRole('button', { name: 'Save changes' }).click();
        await expect(box).toHaveCount(0);
        expect(await saved()).toEqual({ trade_mode: 'waiver', manual_injury_trades: true, any_reason_swaps: false });
        await expect(page.getByRole('radio', { name: 'Injury trades' }).or(page.getByRole('button', { name: 'Injury trades' })).or(page.getByRole('tab', { name: 'Injury trades' })).first()).toBeVisible();
        await shot(page, '6-trades');
    });

    test('turning off host-approved trades leaves injury trades on, and History says what changed', async ({ visit, db }) => {
        const both = { manual_injury_trades: true, any_reason_swaps: true };
        const one = await openTrades(visit, db, both);
        await addTeam(db, one.league, await addPlayer(db, 'Jo')); // History starts once someone else is in the league.
        await one.box.getByRole('checkbox', { name: /^Host-approved trades/ }).uncheck();
        const injury = one.box.getByRole('checkbox', { name: /^Injury trades/ });
        await expect(injury).toBeChecked();
        await expect(injury).toBeEnabled();
        await expect(one.box.getByText('Trade requests you haven\'t answered are canceled.')).toHaveCount(0);
        await injury.uncheck();
        await expect(one.box.getByText('Trade requests you haven\'t answered are canceled.')).toBeVisible();
        await one.box.getByRole('button', { name: 'Save changes' }).click();
        await expect(one.box).toHaveCount(0);
        expect((await db.query('select trade_mode, manual_injury_trades, any_reason_swaps from leagues where id = $1', [one.league.id])).rows[0]).toEqual({ trade_mode: 'waiver', manual_injury_trades: false, any_reason_swaps: false });
        await one.page.getByText('History', { exact: true }).first().click();
        await expect(one.page.getByText('Turned off host-approved trades beside waivers')).toBeVisible();
        await expect(one.page.getByText('Turned off injury trades')).toBeVisible();
    });

    test('opening the settings changes nothing by itself', async ({ visit, db }) => {
        for (const settings of [{}, { manual_injury_trades: true }, { manual_injury_trades: true, any_reason_swaps: true }, { trade_mode: 'no_trades', waiver_process_day: null }, { trade_mode: 'no_trades', manual_injury_trades: true, season_ending_only: true, waiver_process_day: null }, { trade_mode: 'none', waiver_process_day: null }]) {
            const { box } = await openTrades(visit, db, settings);
            await expect(box.getByRole('button', { name: 'Save changes' }), JSON.stringify(settings)).toBeDisabled();
        }
    });

    test('the line under injury trades says when they open', async ({ visit, db }) => {
        const elsewhere = await openTrades(visit, db, { draft_style: 'previously_drafted', manual_injury_trades: true, any_reason_swaps: true });
        await expect(elsewhere.box.getByText(INCLUDED)).toHaveText('Included with host-approved trades. All swaps open when Week 1 locks.');
        const filled = await openTrades(visit, db, { draft_style: 'previously_drafted', placeholders: true, manual_injury_trades: true, any_reason_swaps: true });
        await expect(filled.box.getByText(INCLUDED)).toHaveText('Included with host-approved trades. Other swaps open when Week 1 locks.');
        const ending = await openTrades(visit, db, { manual_injury_trades: true, season_ending_only: true });
        await expect(ending.box.getByText(/who’s out for the season/)).toHaveText('Teams can ask you to replace a gymnast who’s out for the season as soon as the draft is done. You approve each one.');
    });
});

test('once Week 1 has locked, every trade is open, so the settings don’t say when', async ({ visit, db }) => {
    const { box } = await openTrades(visit, db, { trade_mode: 'no_trades', waiver_process_day: null });
    await expect(box.getByText(INCLUDED)).toHaveText('Included with host-approved trades.');
});
