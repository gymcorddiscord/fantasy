import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, seeTipsAgain, test } from './fixtures';

test.use({ moment: 'preseason' });

const fill = (db: any, id: number, from: number, to: number) =>
    db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) select $1, g, g - $2 + 1 from generate_series($2::int, $3::int) g', [id, from, to]);
const ids = async (db: any, id: number) => (await db.query('select gymnast_id from draft_list_entries where league_member_id = $1 order by rank', [id])).rows.map((r: any) => Number(r.gymnast_id));
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

async function twoLeagues(db: any) {
    const me = await addPlayer(db, 'Morgan');
    const from = await addLeague(db, me, { name: 'Theme Chaos', draft_style: 'autodraft', autodraft_start_at: '2026-12-30T17:00:00Z' });
    const to = await addLeague(db, me, { name: 'Stuck Landing Club', draft_style: 'live', autodraft_start_at: '2026-12-31T17:00:00Z' });
    await fill(db, from.host.id, 1, 12);
    return { me, from, to };
}

test('an empty draft list can be copied from another team, and undone', async ({ visit, db }) => {
    const { me, from, to } = await twoLeagues(db);
    const page = await visit(`/leagues/${to.host.id}`, me);
    await page.getByRole('button', { name: 'Copy a list from another team' }).click();
    const box = page.getByRole('dialog', { name: 'Copy a draft list' });
    await expect(box.getByRole('radio')).toHaveCount(1);
    expect(await problems(page)).toEqual([]);
    await fitsAcross(page);
    await box.getByRole('button', { name: 'Copy 12 gymnasts' }).click();
    await expect(page.getByText('Copied 12 from Theme Chaos')).toBeVisible();
    await expect.poll(() => ids(db, to.host.id)).toEqual(range(1, 12));
    expect(await ids(db, from.host.id)).toEqual(range(1, 12));
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(() => ids(db, to.host.id)).toEqual([]);
});

test('a copied list goes after yours without repeats, or takes its place', async ({ visit, db }) => {
    const { me, to } = await twoLeagues(db);
    await fill(db, to.host.id, 10, 15);
    const page = await visit(`/leagues/${to.host.id}`, me);
    const open = page.getByRole('button', { name: 'Copy from another team' });
    await open.click();
    await expect(page.getByText('3 are already on your list.')).toBeVisible();
    await page.getByRole('button', { name: 'Add 9 gymnasts' }).click();
    await expect.poll(() => ids(db, to.host.id)).toEqual([...range(10, 15), ...range(1, 9)]);
    await open.click();
    await expect(page.getByRole('button', { name: 'Nothing to copy' })).toBeDisabled();
    await page.getByText('Replace them').click();
    await page.getByRole('button', { name: 'Replace with 12 gymnasts' }).click();
    await expect.poll(() => ids(db, to.host.id)).toEqual(range(1, 12));
});

test('only gymnasts this league can draft are copied', async ({ visit, db }) => {
    const { me, to } = await twoLeagues(db);
    const { conference } = (await db.query('select t.conference from gymnasts g join ncaa_teams t on t.id = g.ncaa_team_id where g.id = 1')).rows[0];
    const allowed = (await db.query('select g.id from gymnasts g join ncaa_teams t on t.id = g.ncaa_team_id where g.id between 1 and 12 and t.conference = $1 order by g.id', [conference])).rows.map((r: any) => Number(r.id));
    await db.query('update leagues set pool_limit = $2 where id = $1', [to.id, `conference:${conference}`]);
    const page = await visit(`/leagues/${to.host.id}`, me);
    await page.getByRole('button', { name: 'Copy a list from another team' }).click();
    await expect(page.getByText(`${12 - allowed.length} can’t be drafted here, because this league’s draft pool is ${conference} only.`)).toBeVisible();
    await page.getByRole('button', { name: /^Copy \d+ gymnasts?$/ }).click();
    await expect.poll(() => ids(db, to.host.id)).toEqual(allowed);
});

test('other people’s lists are never offered', async ({ visit, db }) => {
    const me = await addPlayer(db, 'Morgan');
    const league = await addLeague(db, me, { name: 'Stuck Landing Club', draft_style: 'live', autodraft_start_at: '2026-12-31T17:00:00Z' });
    const other = await addTeam(db, league, await addPlayer(db, 'Jo'));
    await fill(db, other.id, 1, 12);
    const page = await visit(`/leagues/${league.host.id}`, me);
    await expect(page.getByRole('button', { name: 'Pick my own' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('button', { name: /from another team/ })).toHaveCount(0);
});

test('someone just added can go straight to another spot', async ({ visit, db }) => {
    const { me, to } = await twoLeagues(db);
    await fill(db, to.host.id, 61, 75);
    const page = await visit(`/leagues/${to.host.id}`, me);
    await expect(page.getByRole('button', { name: 'Add gymnasts' })).toBeVisible();
    await seeTipsAgain(page, db, me, ['draft-deadline:2027', 'host-news:2026-12', 'draft-list-guide', 'draft-list-order', 'live-draft-guide', 'switcher-tour']);
    await page.getByRole('button', { name: 'Add gymnasts' }).click();
    await page.getByRole('button', { name: /^Add [A-Z]/ }).nth(2).click();
    const spot = page.locator('.spot');
    await expect(spot).toContainText(/^Added .* to spot/);
    await spot.locator('.dl-rank').click();
    await spot.locator('.dl-rank').fill('3');
    await spot.locator('.dl-rank').press('Enter');
    await expect(spot).toContainText(/^Moved .* to spot/);
    await expect.poll(async () => (await ids(db, to.host.id)).length).toBe(16);
    await expect.poll(async () => (await ids(db, to.host.id))[2]).toBeLessThan(61);
    // Undo takes her off again, not just back to the end.
    await page.locator('.dl-status').getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => ids(db, to.host.id)).toEqual(range(61, 75));
});

test('the spot and Undo stay side by side, however long the name is', async ({ visit, db }) => {
    const { me, to } = await twoLeagues(db);
    await fill(db, to.host.id, 61, 66);
    const page = await visit(`/leagues/${to.host.id}`, me);
    await expect(page.getByRole('button', { name: 'Add gymnasts' })).toBeVisible();
    await seeTipsAgain(page, db, me, ['draft-deadline:2027', 'host-news:2026-12', 'draft-list-guide', 'draft-list-order', 'live-draft-guide', 'switcher-tour']);
    await page.getByRole('button', { name: 'Add gymnasts' }).click();
    await page.getByRole('button', { name: /^Add [A-Z]/ }).nth(2).click();
    const middle = (selector: string) => page.locator(selector).evaluate((e) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; });
    for (const name of ['Oaklie Deputy', 'Charlotte Featherstone', 'Maximiliana Featherstonehaugh-Montgomery']) {
        // Only on screen: the other tests share these gymnasts.
        await page.locator('.spot__who b').evaluate((e, n) => (e.textContent = n), name);
        expect(Math.abs((await middle('.spot .dl-rank')) - (await middle('.spot__undo')))).toBeLessThan(1);
        await fitsAcross(page);
    }
    // Typing a spot doesn't move Undo.
    const left = () => page.locator('.spot__undo').evaluate((e) => Math.round(e.getBoundingClientRect().left));
    const before = await left();
    await page.locator('.spot .dl-rank').click();
    await expect(page.locator('.spot input')).toBeVisible();
    expect(await left()).toBe(before);
    expect(await problems(page)).toEqual([]);
});

test('during a live draft too, and the bar goes away by itself', async ({ visit, db }) => {
    const { me, to } = await twoLeagues(db);
    for (const n of ['Jo', 'Kim', 'Lee']) await addTeam(db, to, await addPlayer(db, n));
    await fill(db, to.host.id, 61, 75);
    const page = await visit(`/leagues/${to.host.id}/draft`, me);
    await page.getByRole('button', { name: 'Start draft' }).click();
    await page.getByRole('button', { name: 'Start now' }).click();
    await expect(page.getByRole('region', { name: 'On the clock' })).toBeVisible();
    // On your own turn the buttons draft instead, so pick once first.
    await db.query('select live_draft_autopick($1)', [to.id]);
    await page.getByRole('button', { name: / on your draft list$/ }).nth(8).click();
    const bar = page.getByRole('region', { name: 'Added to your draft list' });
    await expect(bar).toContainText(/Added .* to spot/);
    expect(await problems(page)).toEqual([]);
    await bar.locator('.dl-rank').click();
    await bar.locator('.dl-rank').fill('1');
    await bar.locator('.dl-rank').press('Enter');
    // 61 went to the autopick and keeps her place in the saved list, so the first one still free is the one just moved up.
    await expect.poll(async () => (await ids(db, to.host.id)).find((g) => g !== 61)).toBeLessThan(61);
    await page.locator('body').click({ position: { x: 2, y: 2 } });
    await expect(bar).toHaveCount(0, { timeout: 20000 });
    expect((await ids(db, to.host.id)).length).toBeGreaterThan(14);
});
