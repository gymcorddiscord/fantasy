import type { Page } from '@playwright/test';
import { addPlayer } from '../lib/world.mjs';
import { expect, test } from './fixtures';

test.use({ moment: 'preseason' });
const SHOTS = process.env.SHOTS;

/** Opens the form and stops at "How are you drafting?". */
async function toDraftStep(page: Page) {
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await wizard.getByLabel('League name').fill('Clock Club');
    await wizard.getByLabel('Team name').fill('Host Hawks');
    await wizard.getByRole('button', { name: 'Blue' }).click();
    await wizard.getByRole('button', { name: 'White' }).click();
    for (let i = 0; i < 3; i++) await wizard.getByRole('button', { name: /^Next/ }).click();
    return wizard;
}

test('the host picks the time for each pick while creating a live draft league', async ({ visit, db }, info) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    const wizard = await toDraftStep(page);
    await wizard.getByRole('button', { name: /^Live draft/ }).click();
    await expect(wizard.getByRole('tab', { name: '1 min' })).toHaveAttribute('aria-selected', 'true');
    // Only live drafts have a clock.
    await wizard.getByRole('button', { name: /^Autodraft/ }).click();
    await expect(wizard.getByText('Time for each pick')).toHaveCount(0);
    await wizard.getByRole('button', { name: /^We draft ourselves/ }).click();
    await expect(wizard.getByText('Time for each pick')).toHaveCount(0);
    await wizard.getByRole('button', { name: /^Live draft/ }).click();
    await wizard.getByRole('tab', { name: '90 sec' }).click();
    if (SHOTS) {
        await wizard.getByText('Time for each pick').scrollIntoViewIfNeeded();
        await page.waitForTimeout(400); // the toggle slides
        await page.screenshot({ path: `${SHOTS}/${info.project.name}-form.png` });
    }
    await wizard.getByRole('button', { name: /^Next/ }).click();
    await wizard.getByRole('button', { name: /^Create/ }).click();
    await expect(page.getByRole('heading', { name: 'Clock Club is ready' })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-ready.png` });
    expect((await db.query('select d.seconds from live_drafts d join leagues l on l.id = d.league_id where l.commissioner_id = $1', [host.id])).rows).toEqual([{ seconds: 90 }]);

    // The Draft tab shows the same choice.
    await page.getByRole('button', { name: 'Go to my draft list' }).click();
    await expect(page.getByRole('tab', { name: '90 sec' })).toHaveAttribute('aria-selected', 'true');
});

test('a league is still made when the time for each pick can’t be saved', async ({ visit, db }, info) => {
    const page = await visit('/join', await addPlayer(db, 'Host'));
    const wizard = await toDraftStep(page);
    await wizard.getByRole('button', { name: /^Live draft/ }).click();
    await wizard.getByRole('tab', { name: '2 min' }).click();
    await wizard.getByRole('button', { name: /^Next/ }).click();
    await page.route('**/rpc/live_draft_settings', (route) => route.abort());
    await wizard.getByRole('button', { name: /^Create/ }).click();
    await expect(page.getByRole('heading', { name: 'Clock Club is ready' })).toBeVisible();
    await expect(page.getByRole('alert')).toContainText(/set to 1\sminute/);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-not-saved.png` });
});
