import type { Locator, Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'preseason' });
const SHOTS = process.env.SHOTS;
const SHORT = 'Short term or unknown';
const LONG = 'Long term';

/** The best gymnasts by average are injured, only for this page: two short term, two long term. */
async function withInjuries(page: Page, short = [5, 6], long = [7, 9]) {
    const names: Record<number, string> = {};
    await page.route('**/rest/v1/gymnasts?*', async (route) => {
        const response = await route.fetch();
        const rows = await response.json();
        if (!Array.isArray(rows)) return route.fulfill({ response });
        for (const g of rows) {
            if (![...short, ...long].includes(g.id)) continue;
            names[g.id] = `${g.first_name} ${g.last_name}`;
            g.injury_status = short.includes(g.id) ? 'short_term' : 'long_term';
            g.injury_note = short.includes(g.id) ? 'Ankle (timeline unknown)' : 'Achilles, out for 2027';
        }
        await route.fulfill({ response, json: rows });
    });
    return names;
}

const opener = (picker: Locator, isMobile: boolean) => picker.getByRole('button', { name: isMobile ? /^(Sort and|More) filters/ : 'Hide injured' });
const kinds = (picker: Locator, isMobile: boolean) => {
    const menu = picker.page().getByRole('group', { name: 'Hide injured' });
    return { [SHORT]: menu.getByRole('switch', { name: isMobile ? 'Short or unknown' : SHORT }), [LONG]: menu.getByRole('switch', { name: isMobile ? 'Long' : LONG }) };
};

/** Shows or hides one kind of injury, on whichever menu this screen has. */
async function choose(picker: Locator, isMobile: boolean, kind: string, show: boolean) {
    await opener(picker, isMobile).click();
    const toggle = kinds(picker, isMobile)[kind];
    await expect(toggle).toHaveAttribute('aria-checked', String(show));
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', String(!show));
    await picker.page().keyboard.press('Escape');
    await expect(toggle).toHaveCount(0);
}

async function checkBoth(page: Page, picker: Locator, isMobile: boolean, names: Record<number, string>, shot: (n: string) => Promise<unknown> | '' | undefined) {
    const search = picker.getByPlaceholder('Search by name or school');
    const see = async (id: number, there: boolean) => {
        await search.fill(names[id]);
        await expect(picker.locator('.tr-pick').filter({ hasText: names[id] })).toHaveCount(there ? 1 : 0);
        await search.fill('');
    };
    // At first, only long term injuries are hidden.
    await see(5, true);
    await see(7, false);
    await opener(picker, isMobile).click();
    await expect(kinds(picker, isMobile)[SHORT]).toHaveAttribute('aria-checked', 'false');
    await expect(kinds(picker, isMobile)[LONG]).toHaveAttribute('aria-checked', 'true');
    // All of the menu is on screen, its bottom button too.
    if (isMobile) await expect(page.getByRole('button', { name: /^Show [\d,]+ gymnasts?$/ })).toBeInViewport({ ratio: 1 });
    await fitsAcross(page);
    // The class buttons' short names and the list's group role were here before, and aren't about injuries.
    expect((await problems(page, 'hide injured')).filter((p) => !/aria-label="Freshman"|listitem/.test(p))).toEqual([]);
    await shot('start');
    if (isMobile)
        for (const width of [360, 320, 390]) {
            await page.setViewportSize({ width, height: 844 });
            await fitsAcross(page);
        }
    await page.keyboard.press('Escape');

    await choose(picker, isMobile, LONG, true);
    await see(7, true);
    await shot('all');
    await choose(picker, isMobile, SHORT, false);
    await see(5, false);
    await see(7, true);
    await fitsAcross(page);

    // Searching for someone hidden offers the kind of injury she has.
    await search.fill(names[5]);
    await picker.getByRole('button', { name: 'Show her' }).click();
    await expect(picker.locator('.tr-pick').filter({ hasText: names[5] })).toHaveCount(1);
    await search.fill('');

    // The tags put each kind back to how it started.
    await choose(picker, isMobile, SHORT, false);
    await picker.getByRole('button', { name: 'Remove filter: Short term or unknown injuries hidden' }).click();
    await see(5, true);
    await picker.getByRole('button', { name: 'Remove filter: Long term injuries shown' }).click();
    await see(7, false);
}

test('show short term or long term injuries in a live draft', async ({ visit, db, isMobile }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', draft_order: 'snake', random_draft_order: false, autodraft_start_at: '2027-01-05T01:00:00Z' });
    await addTeam(db, league, await addPlayer(db, 'Player'));
    const page = await visit('/', league.host.player);
    const names = await withInjuries(page);
    await page.goto(`/fantasy/#/leagues/${league.host.id}/draft`);
    await page.reload();
    await page.getByRole('button', { name: /^Start/ }).click();
    await page.getByRole('button', { name: 'Start now' }).click();
    await expect(page.locator('.tr-fa .tr-pick').first()).toBeVisible();
    await checkBoth(page, page.locator('.tr-fa'), isMobile, names, (n) => SHOTS && page.screenshot({ path: `${SHOTS}/${info.project.name}-live-${n}.png` }));
});

test('show short term or long term injuries for an autodraft list, and add one', async ({ visit, db, isMobile }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z' });
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, 1, 1)', [league.host.id]);
    const page = await visit('/', league.host.player);
    const names = await withInjuries(page);
    await page.goto(`/fantasy/#/leagues/${league.host.id}/draft`);
    await page.reload();
    await page.getByRole('button', { name: 'Add gymnasts' }).click();
    await page.getByRole('button', { name: 'Skip' }).click();
    const picker = page.locator('.tr-fa');
    await expect(picker.locator('.tr-pick').first()).toBeVisible();
    await checkBoth(page, picker, isMobile, names, (n) => SHOTS && page.screenshot({ path: `${SHOTS}/${info.project.name}-list-${n}.png` }));

    await choose(picker, isMobile, LONG, true);
    await picker.getByPlaceholder('Search by name or school').fill(names[7]);
    await picker.getByRole('button', { name: `Add ${names[7]}` }).click();
    await expect.poll(async () => (await db.query('select gymnast_id from draft_list_entries where league_member_id = $1 order by rank', [league.host.id])).rows.map((r: { gymnast_id: number }) => Number(r.gymnast_id))).toEqual([1, 7]);
    // The pop-up has room for the button's icon only, so the menu says what it's for.
    if (!isMobile) {
        await opener(picker, isMobile).click();
        await expect(picker.locator('.pf__panel--injured p')).toBeVisible();
    }
});

test('in a league that drafts one conference, the switches only bring back its gymnasts', async ({ visit, db, isMobile }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', draft_order: 'snake', random_draft_order: false, autodraft_start_at: '2027-01-05T01:00:00Z', pool_limit: 'conference:Conference 1' });
    await addTeam(db, league, await addPlayer(db, 'Player'));
    const ids = async (inside: boolean): Promise<number[]> =>
        (await db.query(`select g.id from gymnasts g join ncaa_teams s on s.id = g.ncaa_team_id where (s.conference = 'Conference 1') = $1 order by g.id limit 2`, [inside])).rows.map((r: { id: number }) => Number(r.id));
    const [inShort, inLong] = await ids(true);
    const [outShort, outLong] = await ids(false);
    const page = await visit('/', league.host.player);
    const names = await withInjuries(page, [inShort, outShort], [inLong, outLong]);
    await page.goto(`/fantasy/#/leagues/${league.host.id}/draft`);
    await page.reload();
    await page.getByRole('button', { name: /^Start/ }).click();
    await page.getByRole('button', { name: 'Start now' }).click();
    const pool = page.locator('.tr-fa');
    await expect(pool.getByText('This league’s draft pool is Conference 1 only.')).toBeVisible();
    const shows = async (expected: number[]) => {
        for (const id of [inShort, inLong, outShort, outLong]) {
            await pool.getByPlaceholder('Search by name or school').fill(names[id]);
            await expect(pool.locator('.tr-pick').filter({ hasText: names[id] })).toHaveCount(expected.includes(id) ? 1 : 0);
        }
        await pool.getByPlaceholder('Search by name or school').fill('');
    };
    await shows([inShort]);
    await choose(pool, isMobile, LONG, true);
    await shows([inShort, inLong]);
    await choose(pool, isMobile, SHORT, false);
    await shows([inLong]);
});
