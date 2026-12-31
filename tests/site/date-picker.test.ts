import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, test } from './fixtures';
import { pickDraft, toPage } from './wizard';

test.use({ moment: 'preseason' });

test('the calendar in a pop-up shows whole, and Save still works with it open', async ({ visit, db }) => {
    const host = await addPlayer(db, 'Hana');
    const league = await addLeague(db, host, { draft_style: 'live', slow_draft: true, draft_order: 'fixed', random_draft_order: false, roster_size: 20, up_count: 10, count_score: 5, autodraft_start_at: null });
    await addTeam(db, league, await addPlayer(db, 'Jo'));
    const page = await visit(`/leagues/${league.host.id}/draft`, host);
    await page.getByRole('button', { name: 'Set a time' }).click();
    const box = page.getByRole('dialog', { name: 'Set the draft time' });
    const trigger = box.locator('.gds-datetimepicker__trigger');
    await trigger.click();
    const panel = box.locator('.gds-datetimepicker__panel');

    // The days and the time are inside the part of the pop-up you can see.
    const hidden = () => panel.evaluate((p) => {
        const a = p.getBoundingClientRect();
        const b = p.closest('.gds-dialog__body')!.getBoundingClientRect();
        return Math.max(0, b.top - a.top, a.bottom - b.bottom, a.right - b.right);
    });
    await expect.poll(hidden).toBeLessThanOrEqual(1);
    await fitsAcross(page);
    expect(await problems(page, 'calendar')).toEqual([]);

    // Two weeks of days, this week first. Days that have passed or come after the last day to draft are off, and so are the arrows.
    const days = panel.locator('.gds-datetimepicker__day');
    await expect(days).toHaveCount(14);
    await expect(panel).toContainText('Dec 27 to Jan 9');
    await expect(days.first()).toBeDisabled();
    await expect(panel.getByRole('button', { name: 'Two weeks earlier' })).toBeDisabled();
    await expect(panel.getByRole('button', { name: 'Two weeks later' })).toBeDisabled();
    await expect(panel.getByRole('button', { name: 'Thursday, Jan 7' })).toBeEnabled();
    await expect(panel.getByRole('button', { name: 'Friday, Jan 8' })).toBeDisabled();
    await panel.getByRole('button', { name: 'Saturday, Jan 2' }).click();
    await expect(trigger).toContainText('Jan 2, 2027');

    const before = await trigger.innerText();
    await panel.getByRole('button', { name: 'Increase hour' }).click();
    await expect(trigger).not.toHaveText(before);

    // Pressing Save doesn't fold the calendar first, which would move the button away from under the click.
    await box.getByRole('button', { name: 'Save' }).click({ delay: 150 });
    await expect(box).toHaveCount(0);
    await expect.poll(async () => (await db.query('select autodraft_start_at from leagues where id = $1', [league.id])).rows[0].autodraft_start_at).not.toBeNull();
});

test('the arrows go two weeks at a time, and it opens on the weeks of the picked day', async ({ visit, db }) => {
    const page = await visit('/join', await addPlayer(db, 'Host'));
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await pickDraft(wizard, 'We already drafted');
    await toPage(wizard, 'Have you drafted yet?');
    await wizard.getByText('Not yet, we’re using a Google Sheet').click();
    await wizard.getByText('Pick a time').click();
    const trigger = wizard.locator('.gds-datetimepicker__trigger');
    await trigger.click();
    await expect(wizard.getByText('Dec 27 to Jan 9')).toBeVisible();
    await wizard.getByRole('button', { name: 'Two weeks later' }).click();
    await expect(wizard.getByText('Jan 10 to Jan 23')).toBeVisible();
    await wizard.getByRole('button', { name: 'Wednesday, Jan 20' }).click();
    await expect(trigger).toContainText('Jan 20, 2027');
    await trigger.click();
    await trigger.click();
    await expect(wizard.getByText('Jan 10 to Jan 23')).toBeVisible();
    await wizard.getByRole('button', { name: 'Two weeks earlier' }).click();
    await expect(wizard.getByText('Dec 27 to Jan 9')).toBeVisible();
});
