import type { Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, seeTipsAgain, test } from './fixtures';

test.use({ moment: 'preseason' });

const ids = async (db: any, id: number) => (await db.query('select gymnast_id from draft_list_entries where league_member_id = $1 order by rank', [id])).rows.map((r: any) => Number(r.gymnast_id));
/** Gymnasts nobody shares a name with, best known by their exact name. */
const some = async (db: any, n: number) =>
    (await db.query(`select id, first_name || ' ' || last_name as name from gymnasts g where active and injury_status = 'healthy'
        and (select count(*) from gymnasts x where x.first_name = g.first_name and x.last_name = g.last_name) = 1 order by id limit $1`, [n])).rows.map((r: any) => ({ id: Number(r.id), name: r.name as string }));
const pasteBox = (page: Page) => page.getByRole('dialog', { name: 'Paste a list' });
const askBox = (page: Page) => page.getByRole('dialog', { name: 'Leave without adding these gymnasts?' });
const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => {
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-${name}.png` });
};

async function draftLeague(db: any, settings = {}) {
    const me = await addPlayer(db, 'Morgan');
    const league = await addLeague(db, me, { name: 'Stuck Landing Club', draft_style: 'autodraft', autodraft_start_at: '2026-12-31T17:00:00Z', ...settings });
    return { me, league, id: league.host.id };
}

test('Paste a list is only a box and one button, and one tap adds everyone', async ({ visit, db }) => {
    const { me, id } = await draftLeague(db);
    const gs = await some(db, 8);
    const page = await visit(`/leagues/${id}`, me);
    await page.getByRole('button', { name: 'Paste a list' }).click();
    const box = pasteBox(page);
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(box.getByRole('textbox')).toBeFocused();
    await expect(box.getByRole('button')).toHaveText(['', 'Add to my list']);
    await expect(box.getByText(/Gymcord list|My list|Done/)).toHaveCount(0);
    await expect(box.getByRole('button', { name: 'Add to my list' })).toBeDisabled();
    await shot(page, '1-empty');
    await box.getByRole('textbox').fill(gs.map((g: any, i: number) => `${i + 1}. ${g.name}`).join('\n'));
    expect(await problems(page)).toEqual([]);
    await fitsAcross(page);
    await shot(page, '2-pasted');
    await box.getByRole('button', { name: 'Add to my list' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('Added 8 from your pasted list')).toBeInViewport();
    await expect(page.getByRole('heading', { name: /^Your draft list/ })).toBeInViewport();
    await expect.poll(() => ids(db, id)).toEqual(gs.map((g: any) => g.id));
    await shot(page, '3-added');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(() => ids(db, id)).toEqual([]);
});

test('closing with names in the box asks first', async ({ visit, db }) => {
    const { me, id } = await draftLeague(db);
    const [one, two] = await some(db, 2);
    const page = await visit(`/leagues/${id}`, me);
    const open = page.getByRole('button', { name: 'Paste a list' });
    await open.click();
    // Nothing typed: it just closes.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await open.click();
    await pasteBox(page).getByRole('textbox').fill(`${one.name}\n${two.name}`);
    await pasteBox(page).getByRole('button', { name: 'Close' }).click();
    await expect(askBox(page)).toBeVisible();
    expect(await problems(page)).toEqual([]);
    await shot(page, '4-ask');
    // Escape goes back to the names.
    await page.keyboard.press('Escape');
    await expect(pasteBox(page).getByRole('textbox')).toHaveValue(`${one.name}\n${two.name}`);
    await page.keyboard.press('Escape');
    await askBox(page).getByRole('button', { name: 'Leave' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await ids(db, id)).toEqual([]);
    await open.click();
    await pasteBox(page).getByRole('textbox').fill(`${one.name}\n${two.name}`);
    await page.keyboard.press('Escape');
    await askBox(page).getByRole('button', { name: 'Add to my list' }).click();
    await expect.poll(() => ids(db, id)).toEqual([one.id, two.id]);
});

test('names that need a look get a second step', async ({ visit, db }) => {
    const { me, id } = await draftLeague(db);
    const [one, two, three] = await some(db, 3);
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, $2, 1)', [id, two.id]);
    const page = await visit(`/leagues/${id}`, me);
    await expect(page.getByRole('button', { name: 'Add gymnasts' })).toBeVisible();
    await seeTipsAgain(page, db, me, ['draft-deadline:2027', 'host-news:2026-12', 'draft-list-guide', 'draft-list-order', 'live-draft-guide', 'switcher-tour']);
    // From inside the bigger pop-up too: only the box shows, then it goes back there.
    await page.getByRole('button', { name: 'Add gymnasts' }).click();
    await page.getByRole('button', { name: 'Paste a list' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await pasteBox(page).getByRole('textbox').fill([one.name, two.name, 'Zzyzx Qwertyuiop', three.name].join('\n'));
    await pasteBox(page).getByRole('button', { name: 'Add to my list' }).click();
    await expect(pasteBox(page).getByText('1 is already on your list.')).toBeVisible();
    await expect(pasteBox(page).getByText('No match for "Zzyzx Qwertyuiop"')).toBeVisible();
    expect(await problems(page)).toEqual([]);
    await fitsAcross(page);
    await shot(page, '5-check');
    await pasteBox(page).getByRole('button', { name: 'Change the names' }).click();
    await expect(pasteBox(page).getByRole('textbox')).toHaveValue(/Zzyzx/);
    await pasteBox(page).getByRole('button', { name: 'Add to my list' }).click();
    await pasteBox(page).getByRole('button', { name: 'Add 2 to my list' }).click();
    await expect(page.locator('.dl-status')).toContainText('Added 2 from your pasted list, 1 was already on your list');
    await expect.poll(() => ids(db, id)).toEqual([two.id, one.id, three.id]);
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a pasted list comes back if it didn’t save', async ({ visit, db }) => {
    const { me, id } = await draftLeague(db);
    const [one] = await some(db, 1);
    const page = await visit(`/leagues/${id}`, me);
    await page.getByRole('button', { name: 'Paste a list' }).click();
    await pasteBox(page).getByRole('textbox').fill(one.name);
    const block = '**/rest/v1/**draft_list**';
    await page.route(block, (route) => (route.request().method() === 'GET' ? route.continue() : route.abort()));
    await pasteBox(page).getByRole('button', { name: 'Add to my list' }).click();
    await expect(page.getByText("Your last change didn't save.")).toBeVisible();
    await expect(pasteBox(page).getByRole('textbox')).toHaveValue(one.name);
    await page.unroute(block);
    await pasteBox(page).getByRole('button', { name: 'Add to my list' }).click();
    await expect.poll(() => ids(db, id)).toEqual([one.id]);
});

test('in a live draft, pasted names stay while you look at another tab', async ({ visit, db, isMobile }) => {
    const { me, league, id } = await draftLeague(db, { draft_style: 'live' });
    for (const n of ['Jo', 'Kim', 'Lee']) await addTeam(db, league, await addPlayer(db, n));
    const gs = (await some(db, 40)).slice(30, 34);
    const page = await visit(`/leagues/${id}/draft`, me);
    await page.getByRole('button', { name: 'Start draft' }).click();
    await page.getByRole('button', { name: 'Start now' }).click();
    await expect(page.getByRole('region', { name: 'On the clock' })).toBeVisible();
    const tab = (name: RegExp) => page.getByRole('tab', { name }).or(page.getByRole('button', { name })).first();
    if (isMobile) await tab(/^Draft list/).click();
    await page.getByRole('button', { name: 'Paste a list' }).click();
    const box = page.getByLabel(/^Gymnast names/);
    await box.fill(gs.map((g: any) => g.name).join('\n'));
    const wide = (await box.locator('xpath=ancestor::*[contains(@class,"dl-paste__box")]').boundingBox())!.width;
    expect(wide).toBeGreaterThan((await page.locator('.ld-listpanel').boundingBox())!.width - 40);
    await shot(page, '6-live');
    expect(await problems(page)).toEqual([]);
    await fitsAcross(page);
    await tab(isMobile ? /^Board/ : /^Team$/).click();
    await tab(/^Draft list/).click();
    await expect(box).toHaveValue(gs.map((g: any) => g.name).join('\n'));
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    // Asked in the bar at the bottom, so the clock stays in sight.
    const bar = page.getByRole('region', { name: 'Remove the names you pasted?' });
    await expect(bar).toBeVisible();
    expect(await problems(page)).toEqual([]);
    await shot(page, '6b-live-ask');
    await bar.getByRole('button', { name: 'Keep them' }).click();
    await page.getByRole('button', { name: 'Add to my list' }).click();
    await expect(page.getByText('Added 4 from your pasted list')).toBeVisible();
    await expect.poll(() => ids(db, id)).toEqual(gs.map((g: any) => g.id));
});

test('a team drafted elsewhere: no Done beside pasted names, and one tap adds them', async ({ visit, db }) => {
    const me = await addPlayer(db, 'Morgan');
    const league = await addLeague(db, me);
    const [one, two] = await some(db, 2);
    const page = await visit(`/leagues/${league.host.id}`, me);
    await page.getByRole('button', { name: /add gymnasts/i }).first().click();
    const box = page.getByRole('dialog', { name: 'Add gymnasts' });
    await box.getByRole('textbox').fill(`1. ${one.name}\n2. ${two.name}`);
    await expect(box.getByRole('button', { name: 'Done' })).toHaveCount(0);
    expect(await problems(page)).toEqual([]);
    await fitsAcross(page);
    await shot(page, '7-roster');
    await box.getByRole('button', { name: 'Close' }).click();
    await expect(askBox(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(box.getByRole('textbox')).toHaveValue(/2\. /);
    await box.getByRole('button', { name: 'Add to my roster' }).click();
    await expect.poll(() => roster(db, league.host)).toEqual([one.id, two.id]);
    await expect(box.getByRole('button', { name: 'Done' })).toBeVisible();
    await expect(box.getByRole('textbox')).toHaveValue('');
    await shot(page, '8-roster-added');
});

test('a name nobody matches holds up a pasted team, so it can be fixed', async ({ visit, db }) => {
    const me = await addPlayer(db, 'Morgan');
    const league = await addLeague(db, me);
    const [one] = await some(db, 1);
    const page = await visit(`/leagues/${league.host.id}`, me);
    await page.getByRole('button', { name: /add gymnasts/i }).first().click();
    const box = page.getByRole('dialog', { name: 'Add gymnasts' });
    await box.getByRole('textbox').fill(`${one.name}\nZzyzx Qwertyuiop`);
    await box.getByRole('button', { name: 'Add to my roster' }).click();
    await expect(box.getByText('No match for "Zzyzx Qwertyuiop"')).toBeVisible();
    await expect(box.getByRole('button', { name: 'Done' })).toHaveCount(0);
    expect(await roster(db, league.host)).toEqual([]);
    await fitsAcross(page);
    await shot(page, '9-roster-check');
    await box.getByRole('button', { name: 'Add 1 gymnast' }).click();
    await expect.poll(() => roster(db, league.host)).toEqual([one.id]);
});
