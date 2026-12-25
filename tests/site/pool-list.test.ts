import type { Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'preseason' });

const some = async (db: any, n: number) =>
    (await db.query("select g.id::int as id, g.first_name || ' ' || g.last_name as name from gymnasts g where g.active order by g.id limit $1", [n])).rows as { id: number; name: string }[];
const limitOf = async (db: any, id: number) => (await db.query('select pool_limit from leagues where id = $1', [id])).rows[0].pool_limit;
const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => {
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-${name}.png` });
};

test('a host pastes a list, changes it, and players see who is on it', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z', roster_size: 10, up_count: 5, count_score: 4 });
    await addTeam(db, league, await addPlayer(db, 'Player'));
    const gs = await some(db, 34);
    const page = await visit(`/leagues/${league.host.id}/info?settings=league`, league.host.player);
    const s = page.getByRole('dialog').first();
    await s.getByRole('tab', { name: 'Draft', exact: true }).click();
    await s.getByText('Who can be drafted').click();
    await s.getByRole('checkbox', { name: /^Only gymnasts on my list/ }).click();
    const save = s.getByRole('button', { name: 'Save changes' });
    await expect(save).toBeDisabled();
    // Names still in the box: the folded line says why it can't be saved.
    const row = s.locator('summary', { hasText: 'Who can be drafted' });
    await s.getByLabel('Gymnast names, one per line').fill('Somebody');
    await row.click();
    await expect(row).toContainText('Names not added yet');
    await row.click();
    // Copied from a spreadsheet, with a school name the site doesn't know, one typo and someone who isn't here.
    const box = s.getByLabel('Gymnast names, one per line');
    await box.fill([...gs.map((g, i) => `${i === 2 ? g.name.replace(/. /, ' ') : g.name}\tWCC`), 'Simone Biles\tWCC'].join('\n'));
    await expect(save).toBeDisabled();
    await s.getByRole('button', { name: 'Use these gymnasts' }).click();
    await expect(s.getByText('34 gymnasts matched. Check these 2 names.')).toBeVisible();
    await expect(s.getByText('No match for "Simone Biles"')).toBeVisible();
    await expect(s.getByText('WCC')).toHaveCount(0);
    expect(await problems(page)).toEqual([]);
    await fitsAcross(page);
    await shot(page, '1-check');
    await s.getByRole('button', { name: 'Use 34 gymnasts' }).click();
    await expect(s.getByText('34 gymnasts, enough for 3 teams of 10.')).toBeVisible();

    // Take one off. Everyone can go and come back while the list is open.
    await s.getByRole('button', { name: 'See or change the list' }).click();
    const list = page.locator('.pp');
    await list.getByRole('checkbox', { name: gs[1].name }).uncheck();
    await expect(list.getByText(/^33 gymnasts\./)).toBeVisible();
    await list.getByRole('searchbox').fill('Zzz');
    await expect(list.getByText('To add someone, go back and paste her name.')).toBeVisible();
    await shot(page, '2-look');
    await list.getByRole('button', { name: 'Done' }).click();

    // Names still in the box would be lost, so it can't be saved yet.
    await s.getByRole('button', { name: 'Paste more names' }).click();
    await box.fill(gs[1].name);
    await expect(save).toBeDisabled();
    await s.getByRole('button', { name: 'Cancel' }).first().click();
    await expect(save).toBeEnabled();
    // The other way of limiting and back: the list is still there.
    await s.getByRole('checkbox', { name: /^Only gymnasts on my list/ }).click();
    await expect(s.getByText('33 gymnasts, enough')).toHaveCount(0);
    await s.getByRole('checkbox', { name: /^Only gymnasts on my list/ }).click();
    await expect(s.getByText('33 gymnasts, enough for 3 teams of 10.')).toBeVisible();
    await save.click();
    const kept = gs.filter((_, i) => i !== 1).map((g) => g.id);
    await expect.poll(async () => String(await limitOf(db, league.id)).slice(5).split(',').map(Number).sort((a, b) => a - b)).toEqual(kept);

    await page.getByRole('button', { name: 'See who’s on it' }).click();
    const who = page.getByRole('dialog', { name: 'Draft pool' });
    await expect(who.getByText(gs[0].name, { exact: true })).toBeVisible();
    await expect(who.getByText(gs[1].name, { exact: true })).toHaveCount(0);
    await who.getByLabel('Search by name or school').fill(gs[3].name);
    await expect(who.locator('dd')).toHaveText([gs[3].name]);
    await shot(page, '3-who');
    // Back closes it and stays on the page.
    await page.goBack();
    await expect(who).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'See who’s on it' })).toBeVisible();

    const late = await visit(`/join/${league.join_code}`, await addPlayer(db, 'Third'));
    await late.getByText('Scoring and rules').click();
    await expect(late.getByText('A list of 33 gymnasts.')).toBeVisible();
    await late.getByRole('button', { name: 'See who’s on it' }).click();
    await expect(late.getByRole('dialog', { name: 'Draft pool' }).getByText(gs[0].name, { exact: true })).toBeVisible();
    await fitsAcross(late);
});

test('taking everyone off leaves the list open, and it can’t be saved', async ({ visit, db }) => {
    const gs = await some(db, 20);
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z', roster_size: 5, up_count: 3, count_score: 2, pool_limit: `only:${gs.map((g) => g.id).join(',')}` });
    const page = await visit(`/leagues/${league.host.id}/info?settings=league`, league.host.player);
    const s = page.getByRole('dialog').first();
    await s.getByRole('tab', { name: 'Draft', exact: true }).click();
    await s.getByText('Who can be drafted').click();
    await s.getByRole('button', { name: 'See or change the list' }).click();
    const list = page.locator('.pp');
    for (const g of gs) await list.getByRole('checkbox', { name: g.name }).uncheck();
    await expect(list.getByText(/^0 gymnasts\./)).toBeVisible();
    await expect(s.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    for (const g of gs.slice(0, 12)) await list.getByRole('checkbox', { name: g.name }).check();
    await list.getByRole('button', { name: 'Done' }).click();
    await expect(s.getByText('12 gymnasts, enough for 2 teams of 5.')).toBeVisible();
});
