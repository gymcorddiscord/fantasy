import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

const dialog = (page: Page) => page.getByRole('dialog', { name: 'My order' });
const listed = (page: Page) => dialog(page).locator('.tr-g__name');
const menu = (page: Page) => page.locator('.lu-toolbar .gds-dropdown__trigger');
const pick = async (page: Page, name: string) => {
    await menu(page).click();
    await page.getByRole('option', { name, exact: true }).click();
};
/** Names on Lineups itself, top to bottom. */
const rows = (page: Page) => page.locator('.lu .lu-name__text');
const names = async (db: any, ids: number[]) => {
    const { rows: found } = await db.query("select id, first_name || ' ' || last_name as name from gymnasts where id = any($1)", [ids]);
    return ids.map((id) => found.find((g: any) => Number(g.id) === id).name);
};

/** Five healthy all-arounders with a meet this week, so nobody is moved to the end. */
async function team(db: any) {
    const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 8, up_count: 3, count_score: 2 });
    const { rows: g } = await db.query(
        `select g.id from gymnasts g where g.injury_status = 'healthy' and g.active and g.competes_vault
         and exists (select 1 from ncaa_meet_teams t join ncaa_meets m on m.id = t.meet_id where t.ncaa_team_id = g.ncaa_team_id and m.week_number = 4) order by g.id limit 5`
    );
    const ids = g.map((r: any) => Number(r.id));
    await addGymnasts(db, host, ids);
    return { host, ids };
}

test('My order opens the list, and saving puts Lineups in that order for good', async ({ visit, db, isMobile }) => {
    const { host, ids } = await team(db);
    const page = await visit(`/leagues/${host.id}/lineups`, host.player);
    await pick(page, 'My order');
    await expect(listed(page)).toHaveText(await names(db, ids));
    await fitsAcross(page);
    // Last to first by number, then first to second with the arrow keys.
    await dialog(page).locator('.dl-rank').nth(4).click();
    await page.keyboard.type('1');
    await page.keyboard.press('Enter');
    await dialog(page).locator('.dls__grip').first().focus();
    await page.keyboard.press('ArrowDown');
    const mine = [ids[0], ids[4], ids[1], ids[2], ids[3]];
    await expect(listed(page)).toHaveText(await names(db, mine));
    await dialog(page).getByRole('button', { name: 'Save order' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(menu(page)).toBeFocused();
    await expect(rows(page)).toHaveText(await names(db, mine));
    expect(await roster(db, host)).toEqual(mine);
    // Phones say so in the menu. Computers are always in your order, so the menu keeps naming the score.
    await expect(menu(page)).toHaveText(isMobile ? 'My order' : /recent|Average/);

    await page.reload();
    await expect(rows(page)).toHaveText(await names(db, mine));
    if (!isMobile) return;
    for (const tab of ['Beam', 'Floor']) {
        await page.getByRole('tab', { name: new RegExp(tab) }).click();
        await expect(menu(page)).toHaveText('My order');
    }
    await page.getByRole('button', { name: 'Lineup options' }).click();
    await page.getByRole('menuitem', { name: 'Edit my order' }).click();
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    await pick(page, 'Average');
    await expect(menu(page)).toHaveText('Average');
    await page.getByRole('button', { name: 'Lineup options' }).click();
    await expect(page.getByRole('menuitem', { name: 'Edit my order' })).toHaveCount(0);
});

test('Cancel, Escape and Back change nothing, and a heading sort ends when an order is saved', async ({ visit, db, isMobile }) => {
    const { host, ids } = await team(db);
    const page = await visit(`/leagues/${host.id}/lineups`, host.player);
    const before = await menu(page).innerText();
    for (const leave of [() => dialog(page).getByRole('button', { name: 'Cancel' }).click(), () => page.keyboard.press('Escape'), () => page.goBack()]) {
        await pick(page, 'My order');
        await dialog(page).locator('.dls__grip').first().press('ArrowDown');
        await leave();
        await expect(dialog(page)).toHaveCount(0);
        await expect(page).toHaveURL(/\/lineups$/);
    }
    expect(await roster(db, host)).toEqual(ids);
    await expect(menu(page)).toHaveText(before);
    if (isMobile) return;
    await page.getByRole('button', { name: /^Gymnast/ }).click();
    await pick(page, 'My order');
    await dialog(page).getByRole('button', { name: 'Save order' }).click();
    await expect(rows(page)).toHaveText(await names(db, ids));
});

test('Saving never brings back a gymnast who left while the list was open', async ({ visit, db }) => {
    const { host, ids } = await team(db);
    const page = await visit(`/leagues/${host.id}/lineups`, host.player);
    await pick(page, 'My order');
    await expect(listed(page)).toHaveCount(5);
    await db.query('delete from roster_gymnasts where league_member_id = $1 and gymnast_id = $2', [host.id, ids[2]]);
    await dialog(page).locator('.dls__grip').first().press('ArrowDown');
    await dialog(page).getByRole('button', { name: 'Save order' }).click();
    await expect(dialog(page)).toHaveCount(0);
    expect(await roster(db, host)).toEqual([ids[1], ids[0], ids[3], ids[4]]);
    await expect(rows(page)).toHaveCount(4);
});

test('Only your own team has My order', async ({ visit, db }) => {
    const { host } = await team(db);
    const other = await addTeam(db, { id: host.leagueId }, await addPlayer(db, 'Rival'), 'Rival');
    const page = await visit(`/leagues/${other.id}/lineups?team=${host.id}`, other.player);
    await menu(page).click();
    await expect(page.getByRole('option')).toHaveCount(8);
    await expect(page.getByRole('option', { name: 'My order' })).toHaveCount(0);
});
