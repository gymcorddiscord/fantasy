import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, test } from './fixtures';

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

    // Every day and the time are inside the part of the pop-up you can see.
    const hidden = () => panel.evaluate((p) => {
        const a = p.getBoundingClientRect();
        const b = p.closest('.gds-dialog__body')!.getBoundingClientRect();
        return Math.max(0, b.top - a.top, a.bottom - b.bottom, a.right - b.right);
    });
    await expect.poll(hidden).toBeLessThanOrEqual(1);
    await fitsAcross(page);
    expect(await problems(page, 'calendar')).toEqual([]);

    const before = await trigger.innerText();
    await panel.getByRole('button', { name: 'Increase hour' }).click();
    await expect(trigger).not.toHaveText(before);

    // Pressing Save doesn't fold the calendar first, which would move the button away from under the click.
    await box.getByRole('button', { name: 'Save' }).click({ delay: 150 });
    await expect(box).toHaveCount(0);
    await expect.poll(async () => (await db.query('select autodraft_start_at from leagues where id = $1', [league.id])).rows[0].autodraft_start_at).not.toBeNull();
});
