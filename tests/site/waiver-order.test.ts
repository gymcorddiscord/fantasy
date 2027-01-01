import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';
import { pickDraft, toPage } from './wizard';

const SHOTS = process.env.SHOTS;

test.describe('before the season', () => {
    test.use({ moment: 'preseason' });
    test('a new league’s waivers take turns the way its draft does, until the host picks', async ({ visit, db }, info) => {
        const host = await addPlayer(db, 'Host');
        const page = await visit('/join', host);
        const shot = async (n: string) => SHOTS && page.screenshot({ path: `${SHOTS}/${info.project.name}-${n}.png` });
        await page.getByRole('button', { name: 'Start a league' }).click();
        const wizard = page.getByRole('dialog');
        await toPage(wizard, /draft/i);
        await pickDraft(wizard, 'Autodraft');
        await toPage(wizard, /waiver/i);
        const order = wizard.locator('details', { hasText: 'Waiver order' });
        await expect(order.locator('summary')).toContainText('Snake');
        await order.locator('summary').click();
        const snake = order.getByRole('button', { name: /^Snake: flips every week/ });
        await expect(snake).toHaveAttribute('aria-pressed', 'true');
        await expect(snake).toContainText('The first week goes in reverse draft order');
        await order.scrollIntoViewIfNeeded();
        await fitsAcross(page);
        await shot('form');
        await order.getByRole('button', { name: /^Reverse rank/ }).click();
        await expect(order.locator('summary')).toContainText('Reverse rank');
        await order.getByRole('button', { name: /^Rotating/ }).click();
        await expect(snake).toHaveAttribute('aria-pressed', 'false');
        await toPage(wizard, 'Check your league');
        await expect(wizard.getByRole('button', { name: /^Waivers/ })).toContainText('Rotating order');
    });
});

test.describe('in season', () => {
    test.use({ moment: 'season' });
    for (const [waiver_first, name] of [['snake', 'Snake'], ['rotating', 'Rotating'], ['standings', 'Reverse rank']] as const) {
        test(`League info and Trades explain ${name}`, async ({ visit, db }, info) => {
            const league = await addLeague(db, await addPlayer(db, 'Host'), { waiver_first });
            for (const n of ['Vault Vixens', 'Beam Team', 'Floor Score and Seven Years Ago']) await addTeam(db, league, await addPlayer(db, n), n);
            const page = await visit(`/leagues/${league.host.id}/info`, league.host.player);
            await expect(page.getByText(`${name}. `)).toBeVisible();
            await page.getByText(`${name}. `).scrollIntoViewIfNeeded();
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-info-${waiver_first}.png` });
            await page.goto(`/fantasy/#/leagues/${league.host.id}/trades`);
            await page.locator('.tr-clock summary').click();
            await expect(page.locator('.tr-clock')).toContainText({ snake: 'this one in reverse', rotating: 'first now moves to the back', standings: 'lowest in the standings is first in line' }[waiver_first]);
            await fitsAcross(page);
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-trades-${waiver_first}.png` });
        });
    }
    test('a host changes who goes first in League settings', async ({ visit, db }, info) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'), {});
        await addTeam(db, league, await addPlayer(db, 'Player'));
        const page = await visit(`/leagues/${league.host.id}/trades`, league.host.player);
        await page.getByRole('button', { name: 'More', exact: true }).click();
        await page.getByRole('menuitem', { name: 'League settings' }).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByRole('tab', { name: 'Trades', exact: true }).click();
        const field = dialog.locator('.ls-field', { hasText: 'Who goes first each week' });
        await expect(field).toContainText('last place goes first');
        await field.scrollIntoViewIfNeeded();
        await field.getByRole('button').click();
        await page.getByRole('option', { name: 'Snake: flips every week' }).click();
        await expect(field).toContainText('The first week goes in reverse draft order');
        await fitsAcross(page);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-settings.png` });
        await dialog.getByRole('button', { name: /^Save/ }).click();
        await expect.poll(async () => (await db.query('select waiver_first from leagues where id = $1', [league.id])).rows[0].waiver_first).toBe('snake');
        await page.goto(`/fantasy/#/leagues/${league.host.id}/trades?tab=history`);
        await expect(page.getByText('changed who goes first in waivers from Reverse rank to Snake')).toBeVisible();
    });
});
