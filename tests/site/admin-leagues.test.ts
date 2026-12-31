import type { Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

test('only the site owner gets the Leagues tab, and deletes a league by typing its name', async ({ visit, db, isMobile }, info) => {
    // The tabs are a menu on phones.
    const menu = (at: Page) => (isMobile ? at.locator('.ad-head').getByRole('button').click() : undefined);
    // There's only ever one owner, and tests running side by side share the database.
    await db.query('insert into site_owner (user_id) values ($1) on conflict (id) do nothing', [(await addPlayer(db, 'Owner', { admin: true })).id]);
    const owner = (await db.query('select p.id, p.display_name as name from site_owner o join profiles p on p.id = o.user_id')).rows[0];
    const name = `Beam Team League ${Math.random().toString(36).slice(2, 7)}`;
    const l = await addLeague(db, await addPlayer(db, 'Hana'), { name });
    await addTeam(db, l, await addPlayer(db, 'Sam'));
    const drafting = await addLeague(db, await addPlayer(db, 'Drew'), { name: `Drafting ${name}`, draft_style: 'live', draft_order: 'snake' });
    await db.query(`insert into live_drafts (league_id, phase, paused_ms) values ($1, 'live', 60000)`, [drafting.id]);
    await db.query(`insert into league_discord (league_id, post_message_id) values ($1, '1')`, [l.id]);

    const other = await visit('/admin', await addPlayer(db, 'Admin', { admin: true }));
    await menu(other);
    await expect(other.getByText('Injuries', { exact: true }).first()).toBeVisible();
    await other.waitForLoadState('networkidle');
    await expect(other.getByText('Leagues', { exact: true })).toHaveCount(0);

    const page = await visit('/admin', owner);
    // The bot answers here by taking the post down.
    let removed = 0;
    await page.route('**/functions/v1/discord-league', async (route) => {
        if (route.request().postDataJSON()?.action === 'remove') {
            removed += 1;
            await db.query('update league_discord set post_message_id = null where league_id = $1', [l.id]);
        }
        await route.fulfill({ json: { ok: true } });
    });
    await page.waitForLoadState('networkidle');
    await menu(page);
    await page.getByText('Leagues', { exact: true }).click();
    await page.getByPlaceholder('League or host').fill(name);
    const rows = page.locator('.ad-league');
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: 'Drafting now' }).getByRole('button')).toHaveCount(0);
    await fitsAcross(page);
    await page.screenshot({ path: info.outputPath('1-list.png') });
    await page.getByRole('button', { name: `Delete ${name}, hosted by` }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('takes down its Discord post');
    const last = dialog.getByRole('button', { name: 'Delete league' });
    await expect(last).toBeDisabled();
    await dialog.getByLabel(/Type the league name/).fill(name);
    await page.screenshot({ path: info.outputPath('2-delete.png') });
    await last.click();
    await expect(page.getByText(`${name} was deleted`)).toBeVisible();
    await expect(rows).toHaveCount(1);
    expect(removed).toBe(1);
    expect((await db.query('select count(*)::int as n from leagues where id = $1', [l.id])).rows[0].n).toBe(0);
});
