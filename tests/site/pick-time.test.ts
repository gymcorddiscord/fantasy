import type { Page } from '@playwright/test';
import { addPlayer } from '../lib/world.mjs';
import { expect, test } from './fixtures';
import { finish, pickDraft, toPage } from './wizard';

test.use({ moment: 'preseason' });
const SHOTS = process.env.SHOTS;

/** Opens the form and stops at "When is the live draft?". */
async function toDraftStep(page: Page) {
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await pickDraft(wizard, 'Live draft');
    await toPage(wizard, 'When is the live draft?');
    return wizard;
}

test('the host picks the time for each pick while creating a live draft league', async ({ visit, db }, info) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    const wizard = await toDraftStep(page);
    await expect(wizard.getByRole('tab', { name: '1 min' })).toHaveAttribute('aria-selected', 'true');
    await wizard.getByRole('tab', { name: '90 sec' }).click();
    if (SHOTS) {
        await wizard.getByText('Time for each pick').scrollIntoViewIfNeeded();
        await page.waitForTimeout(400); // the toggle slides
        await page.screenshot({ path: `${SHOTS}/${info.project.name}-form.png` });
    }
    await finish(wizard, page, 'Clock Club');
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
    await wizard.getByRole('tab', { name: '2 min' }).click();
    await page.route('**/rpc/live_draft_settings', (route) => route.abort());
    await finish(wizard, page, 'Clock Club');
    await expect(page.getByRole('alert')).toContainText(/set to 1\sminute/);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-not-saved.png` });
});
