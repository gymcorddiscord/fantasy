import type { Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, popupsClosed, test } from './fixtures';

test.use({ moment: 'preseason' });
const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => {
    if (SHOTS) await page.waitForTimeout(600), await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-${name}.png` });
};
type Db = Parameters<typeof addPlayer>[0];
const name = async (db: Db, id: number): Promise<string> => (await db.query("select first_name || ' ' || last_name as n from gymnasts where id = $1", [id])).rows[0].n;
const saved = async (db: Db, id: number): Promise<number[]> => (await db.query('select gymnast_ids from elsewhere_gymnasts where league_member_id = $1', [id])).rows[0]?.gymnast_ids.map(Number) ?? [];
const AUTO = { pool_limit: 'leftovers', draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z' };

test('paste who you drafted elsewhere, and they leave your draft pool', async ({ visit, db }) => {
    const host = await addPlayer(db, 'Host');
    const league = await addLeague(db, host, AUTO);
    const id = league.host.id;
    await addTeam(db, league, await addPlayer(db, 'Player'));
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, 1, 1), ($1, 6, 2), ($1, 9, 3)', [id]);
    const names = await Promise.all([1, 2, 3, 4].map((g) => name(db, g)));
    const page = await visit(`/leagues/${id}`, host);
    await expect(page.locator('.dls__list')).toContainText(names[0]);
    await page.locator('.dls__elsewhere').scrollIntoViewIfNeeded();
    await shot(page, '1-before');
    await page.getByRole('button', { name: 'Hide gymnasts I drafted elsewhere' }).click();
    const box = page.getByRole('dialog', { name: 'Drafted elsewhere?' });
    await expect(box.getByRole('textbox')).toBeFocused();
    await shot(page, '2-open');
    await box.getByRole('textbox').fill(`${names.join('\n')}\nNobody Atall`);
    await box.getByRole('button', { name: 'Hide these gymnasts' }).click();
    await expect(box.getByText('4 gymnasts matched. Check this name.')).toBeVisible();
    await box.getByRole('button', { name: 'Hide 4 gymnasts' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('4 drafted elsewhere are hidden.')).toBeVisible();
    await expect(page.locator('.dls__list')).not.toContainText(names[0]);
    await expect(page.locator('.dls__list')).toContainText(await name(db, 6));
    expect(await saved(db, id)).toEqual([1, 2, 3, 4]);
    await fitsAcross(page);
    await shot(page, '3-after');

    // The picker leaves her out too.
    await page.getByRole('button', { name: 'Add gymnasts' }).click();
    await page.getByPlaceholder('Search by name or school').fill(names[1]);
    await expect(page.getByText(/No one left to add here/)).toBeVisible();
    await page.getByRole('button', { name: /^Done/ }).click();
    await popupsClosed(page);
    await page.reload();
    await page.locator('.dls__elsewhere').getByRole('button', { name: 'Edit' }).click();
    await expect(box.getByRole('heading', { name: 'Hidden now (4)' })).toBeVisible();
    await shot(page, '4-edit');
    expect(await problems(page)).toEqual([]);
    await fitsAcross(page);
    await box.getByRole('button', { name: `Put back ${names[0]}` }).click();
    await expect(box.getByRole('heading', { name: 'Hidden now (3)' })).toBeVisible();
    expect(await saved(db, id)).toEqual([2, 3, 4]);
    await box.getByRole('button', { name: 'Put everyone back' }).click();
    await expect(box.getByRole('heading', { name: /Hidden now/ })).toHaveCount(0);
    expect(await saved(db, id)).toEqual([]);
});

test('a list that leaves too few gymnasts isn’t saved, and the names stay', async ({ visit, db }) => {
    const host = await addPlayer(db, 'Host');
    const league = await addLeague(db, host, { ...AUTO, roster_size: 20, max_teams: 15 });
    const page = await visit(`/leagues/${league.host.id}`, host);
    await page.getByRole('button', { name: 'Hide gymnasts I drafted elsewhere' }).click();
    const box = page.getByRole('dialog', { name: 'Drafted elsewhere?' });
    const one = await name(db, 1);
    await box.getByRole('textbox').fill(one);
    await box.getByRole('button', { name: 'Hide these gymnasts' }).click();
    await expect(page.getByText('your draft pool has 299 gymnasts. A league of 15 teams needs 300')).toBeVisible();
    await expect(box.getByRole('textbox')).toHaveValue(one);
    expect(await saved(db, league.host.id)).toEqual([]);
});

test('before a live draft it’s there too, and the draft room leaves them out', async ({ visit, db }) => {
    const host = await addPlayer(db, 'Host');
    const league = await addLeague(db, host, { ...AUTO, draft_style: 'live', draft_order: 'fixed', random_draft_order: false });
    await addTeam(db, league, await addPlayer(db, 'Player'));
    const [her, next] = [await name(db, 1), await name(db, 2)];
    const page = await visit(`/leagues/${league.host.id}`, host);
    await page.getByRole('button', { name: 'Hide gymnasts I drafted elsewhere' }).click();
    await page.getByRole('dialog').getByRole('textbox').fill(her);
    await page.getByRole('button', { name: 'Hide these gymnasts' }).click();
    await expect(page.getByText('1 drafted elsewhere is hidden.')).toBeVisible();
    await page.getByRole('button', { name: /^Start/ }).click();
    await page.getByRole('button', { name: 'Start now' }).click();
    const pool = page.locator('.tr-fa');
    await pool.getByPlaceholder(/search/i).fill(her);
    await expect(pool.getByRole('button', { name: `Draft ${her}` })).toHaveCount(0);
    await pool.getByPlaceholder(/search/i).fill(next);
    await pool.getByRole('button', { name: `Draft ${next}` }).click();
    await page.locator('.ld-pickbar').getByRole('button', { name: /^Draft / }).click();
    await expect.poll(() => roster(db, league.host)).toEqual([2]);
});

test('a wheel that picks gymnasts has no draft list, but the link is still there', async ({ visit, db }) => {
    const host = await addPlayer(db, 'Host');
    const league = await addLeague(db, host, { ...AUTO, draft_style: 'live', draft_order: 'fixed', random_draft_order: false, draft_wheel: 'gymnast' });
    const page = await visit(`/leagues/${league.host.id}`, host);
    await expect(page.getByRole('heading', { name: 'The wheel picks for everyone' })).toBeVisible();
    await page.getByRole('button', { name: 'Hide gymnasts I drafted elsewhere' }).click();
    await page.getByRole('dialog').getByRole('textbox').fill(await name(db, 1));
    await page.getByRole('button', { name: 'Hide these gymnasts' }).click();
    await expect(page.getByText('1 drafted elsewhere is hidden.')).toBeVisible();
    expect(await saved(db, league.host.id)).toEqual([1]);
    const wheel = (await db.query('select id from wheel_gymnasts($1, $2)', [league.id, league.host.id])).rows.map((r: { id: number }) => Number(r.id));
    expect(wheel.length).toBeGreaterThan(0);
    expect(wheel).not.toContain(1);
    await fitsAcross(page);
    await page.locator('.dls__elsewhere').scrollIntoViewIfNeeded();
    await shot(page, '5-wheel');
});

test('other leagues don’t have it', async ({ visit, db }) => {
    const host = await addPlayer(db, 'Host');
    const league = await addLeague(db, host, { ...AUTO, pool_limit: null });
    const page = await visit(`/leagues/${league.host.id}`, host);
    await expect(page.getByRole('heading', { name: 'Your draft list' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Hide gymnasts I drafted elsewhere' })).toHaveCount(0);
});
