import type { Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, seeTipsAgain, test } from './fixtures';

test.use({ moment: 'preseason' });
const SHOTS = process.env.SHOTS;
// The Lineups drop-down's order, without most recent, last 3 meets, home and away, and with the best events after average.
const SORTS = ['Average', 'Best 3 total', 'Best 2 total', 'Highest single event', 'NQS', 'Median', 'Season high', 'Level 10 high FR only'];

/** Changes what this page loads, not the database other tests share: some NQS, and freshmen with club scores only. */
async function withScores(page: Page) {
    await page.route('**/rest/v1/gymnasts?*', async (route) => {
        const response = await route.fetch();
        const rows = await response.json();
        if (!Array.isArray(rows)) return route.fulfill({ response });
        for (const g of rows) {
            if (g.id % 10 === 0) for (const e of ['vault', 'bars', 'beam', 'floor']) g[`${e}_nqs`] = 9.6 + g.id / 1000;
            if (g.id === 5) g.vault_nqs = 9.975;
            if (g.id % 4 === 0) for (const k of Object.keys(g)) if (/_(avg|nqs)$|^season_average$/.test(k)) g[k] = null;
                else if (/^competes_|^is_all_around$/.test(k)) g[k] = false;
        }
        await route.fulfill({ response, json: rows });
    });
    await page.route('**/rest/v1/gymnast_event_season_metrics?*', async (route) => {
        const response = await route.fetch();
        const rows = await response.json();
        await route.fulfill({ response, json: rows.filter((r: { gymnast_id: number }) => r.gymnast_id % 4 !== 0) });
    });
    const high = (gymnast_id: number, level: string, aa: number | null, score: number | null = aa && aa / 4) => ({ gymnast_id, level, aa, vault: score, bars: aa && score, beam: aa && score, floor: aa && score, source_url: 'x' });
    await page.route('**/rest/v1/gymnast_club_highs?*', (route) => route.fulfill({ json: [high(4, '10', 38.2), high(8, '10', 39.4), high(12, '9', 39.6), high(16, '10', null, 9.9)] }));
}

test('sort the live draft by NQS, median or Level 10 high', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', draft_order: 'snake', random_draft_order: false, autodraft_start_at: '2027-01-05T01:00:00Z' });
    await addTeam(db, league, await addPlayer(db, 'Player'));
    const page = await visit('/', league.host.player);
    await withScores(page);
    let loads = 0;
    page.on('request', (r) => r.url().includes('gymnast_event_season_metrics') && loads++);
    await page.goto(`/fantasy/#/leagues/${league.host.id}/draft`);
    await page.reload();
    await page.getByRole('button', { name: /^Start/ }).click();
    await page.getByRole('button', { name: 'Start now' }).click();

    const picker = page.locator('.tr-fa');
    const row = (n: number) => picker.locator('.tr-pick').nth(n);
    const name = (n: number) => row(n).locator('.tr-g__name');
    const shot = (n: string) => SHOTS && page.screenshot({ path: `${SHOTS}/${info.project.name}-${n}.png` });
    const sortBy = async (sort: string) => {
        await picker.getByRole('button', { name: /^Sort and filters/ }).click();
        await page.getByRole('button', { name: /^Sort by / }).click();
        const options = page.locator('.pf__sorts').getByRole('button');
        await expect(options).toHaveText(SORTS);
        await shot(`menu-${sort}`);
        await options.nth(SORTS.findIndex((o) => o.replace(' FR only', '') === sort)).click();
        await expect(page.getByRole('button', { name: `Sort by ${sort}` })).toBeVisible();
        await fitsAcross(page);
        await page.getByRole('button', { name: /^Show [\d,]+ gymnasts?$/ }).click();
    };

    await expect(name(0)).toHaveText('Ada Archer');
    expect(loads).toBe(0);

    // Gymnast 290 has the best NQS: 9.89 on each event.
    await sortBy('NQS');
    await expect(name(0)).toHaveText('Joy Orchard');
    await expect(row(0).locator('.tr-g__evv')).toHaveText(['9.890', '9.890', '9.890', '9.890']);
    await expect(row(0).locator('.tr-g__aa')).toContainText('39.56');
    await expect(picker.getByText('Sorted by all-around: event NQS added up.')).toBeVisible();
    await shot('nqs');
    await fitsAcross(page);
    await picker.getByRole('tab', { name: 'VT' }).click();
    await expect(name(0)).toHaveText('Elsa Archer');
    await expect(row(0).locator('.tr-g__avg')).toHaveText('9.975 NQS');
    await shot('nqs-vt');
    await picker.getByRole('tab', { name: 'All' }).click();

    let loaded = 0;
    for (const [sort, words] of [['Median', 'medians'], ['Season high', 'season highs']]) {
        await sortBy(sort);
        await expect(picker.getByText(`Sorted by all-around: event ${words} added up.`)).toBeVisible();
        const totals = (await picker.locator('.tr-g__aa').allTextContents()).map((t) => Number(t.match(/[\d.]+$/)![0]));
        expect(totals.length).toBeGreaterThan(20);
        expect(totals, sort).toEqual([...totals].sort((a, b) => b - a));
        // Loaded once, for all of them.
        loaded ||= loads;
        expect(loads).toBe(loaded);
        await shot(sort);
    }
    expect(loaded).toBeGreaterThan(0);

    await sortBy('Level 10 high');
    await expect(name(0)).toHaveText('Hope Archer');
    await expect(name(1)).toHaveText('Dara Archer');
    await expect(name(2)).toHaveText('Pia Archer');
    await expect(row(3).locator('.tr-g__club')).toHaveText('39.60 AALevel 9 high');
    await expect(name(4)).toHaveText('Ada Archer');
    await expect(row(4)).toContainText('No Level 10 high');
    await shot('level10');
    await fitsAcross(page);
    if (info.project.name === 'phone') {
        // The smallest phones: the menu and every kind of row still fit.
        await page.setViewportSize({ width: 320, height: 700 });
        await fitsAcross(page);
        await shot('level10-320');
        await picker.getByRole('button', { name: /^Sort and filters/ }).click();
        await fitsAcross(page);
        await shot('menu-320');
        await page.getByRole('button', { name: /^Sort by / }).click();
        await fitsAcross(page);
        await shot('sorts-320');
        await page.getByRole('button', { name: 'Back', exact: true }).click();
        await page.getByRole('button', { name: /^Show [\d,]+ gymnasts?$/ }).click();
        await page.setViewportSize({ width: 390, height: 844 });
    }
    await picker.getByRole('tab', { name: 'VT' }).click();
    await shot('level10-vt');
    await picker.getByRole('tab', { name: 'All' }).click();

    // Back to averages from the tag.
    await picker.getByRole('button', { name: 'Stop sorting by Level 10 high' }).click();
    await expect(name(0)).toHaveText('Ada Archer');
});

test('if the scores don’t load, the list stays on averages and says so', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2027-01-05T01:00:00Z' });
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    await page.route('**/rest/v1/gymnast_event_season_metrics?*', (route) => route.abort());
    await seeTipsAgain(page, db, league.host.player, ['draft-deadline:2027', 'host-news:2026-12', 'draft-list-guide', 'draft-list-order', 'live-draft-guide']);
    await page.getByRole('button', { name: 'Pick my own' }).click();
    const picker = page.locator('.tr-fa');
    await picker.getByRole('button', { name: /^Sort and filters/ }).click();
    await page.getByRole('button', { name: 'Sort by Average' }).click();
    await page.getByRole('button', { name: 'Median' }).click();
    await expect(page.getByText("Those scores didn't load. Check your connection and try again.")).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sort by Average' })).toBeVisible();
});

test('an autodraft list can be sorted the same way', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z' });
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, 1, 1)', [league.host.id]);
    const page = await visit('/', league.host.player);
    await withScores(page);
    await page.goto(`/fantasy/#/leagues/${league.host.id}/draft`);
    await page.reload();
    await page.getByRole('button', { name: 'Add gymnasts' }).click();
    const skip = page.getByRole('button', { name: 'Skip' });
    await skip.click();
    const picker = page.getByRole('dialog').locator('.tr-fa');
    const shot = (n: string) => SHOTS && page.screenshot({ path: `${SHOTS}/${info.project.name}-auto-${n}.png` });
    const sortBy = async (sort: string) => {
        await picker.getByRole('button', { name: /^Sort and filters/ }).click();
        await page.getByRole('button', { name: /^Sort by / }).click();
        const options = page.locator('.pf__sorts').getByRole('button');
        await expect(options).toHaveText(SORTS);
        await shot(`menu-${sort}`);
        await options.nth(SORTS.findIndex((o) => o.replace(' FR only', '') === sort)).click();
        await page.getByRole('button', { name: /^Show [\d,]+ gymnasts?$/ }).click();
        await fitsAcross(page);
        await shot(sort);
    };
    await sortBy('Season high');
    await expect(picker.getByText('Sorted by all-around: event season highs added up.')).toBeVisible();
    await sortBy('Level 10 high');
    await expect(picker.locator('.tr-pick .tr-g__name').first()).toHaveText('Hope Archer');
    await sortBy('NQS');
    await expect(picker.locator('.tr-pick .tr-g__name').first()).toHaveText('Joy Orchard');
    await expect(picker.locator('.tr-pick .tr-g__evv').first()).toHaveText('9.890');
});

test('the short filter buttons are circles, and the sort lines up with its label', async ({ visit, db, isMobile }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', draft_order: 'snake', random_draft_order: false, autodraft_start_at: '2027-01-05T01:00:00Z' });
    await addTeam(db, league, await addPlayer(db, 'Player'));
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    await page.getByRole('button', { name: /^Start/ }).click();
    await page.getByRole('button', { name: 'Start now' }).click();
    for (const width of isMobile ? [390, 360, 320] : [1280]) {
        await page.setViewportSize({ width, height: 844 });
        const filters = page.locator('.tr-fa').getByRole('button', { name: /^Sort and filters/ });
        await filters.click();
        const round = page.locator('.pf__choices--round button');
        await expect(round.filter({ hasText: '5th' })).toBeVisible();
        await page.evaluate(() => Promise.all(document.getAnimations().map((x) => x.finished))); // it slides in
        for (const box of await round.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()))) expect([box.width, box.height]).toEqual([44, 44]);
        const middles = await page.getByRole('button', { name: /^Sort by / }).evaluate((row) =>
            [row.firstElementChild!, row.querySelector('.pf__sort')!.lastChild!].map((n) => {
                const words = document.createRange();
                words.selectNodeContents(n);
                const { top, height } = words.getBoundingClientRect();
                return top + height / 2;
            })
        );
        expect(Math.abs(middles[0] - middles[1])).toBeLessThan(0.6);
        await fitsAcross(page);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-round-${width}.png` });
        await page.getByRole('button', { name: /^Show [\d,]+ gymnasts?$/ }).click();
    }
});

test('sort by a gymnast’s best 3, best 2 or single best event', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', draft_order: 'snake', random_draft_order: false, autodraft_start_at: '2027-01-05T01:00:00Z' });
    await addTeam(db, league, await addPlayer(db, 'Player'));
    const page = await visit('/', league.host.player);
    // 7 is great on three events, 11 on two and 13 on one. Everyone else keeps four lower ones.
    const only: Record<number, Record<string, number>> = { 7: { vault: 9.96, bars: 9.96, beam: 9.96 }, 11: { bars: 9.97, floor: 9.96 }, 13: { beam: 9.98 } };
    await page.route('**/rest/v1/gymnasts?*', async (route) => {
        const response = await route.fetch();
        const rows = await response.json();
        if (!Array.isArray(rows)) return route.fulfill({ response });
        for (const g of rows) {
            if (!only[g.id]) continue;
            for (const e of ['vault', 'bars', 'beam', 'floor']) Object.assign(g, { [`${e}_avg`]: only[g.id][e] ?? null, [`competes_${e}`]: only[g.id][e] != null });
            g.is_all_around = false;
        }
        await route.fulfill({ response, json: rows });
    });
    await page.goto(`/fantasy/#/leagues/${league.host.id}/draft`);
    await page.reload();
    await page.getByRole('button', { name: /^Start/ }).click();
    await page.getByRole('button', { name: 'Start now' }).click();
    const named = async (id: number) => (await db.query(`select first_name || ' ' || last_name as name from gymnasts where id = $1`, [id])).rows[0].name;
    const picker = page.locator('.tr-fa');
    const first = picker.locator('.tr-pick').first();
    const sortBy = async (sort: string) => {
        await picker.getByRole('button', { name: /^Sort and filters/ }).click();
        await page.getByRole('button', { name: /^Sort by / }).click();
        await page.locator('.pf__sorts').getByRole('button', { name: sort }).click();
        await page.getByRole('button', { name: /^Show [\d,]+ gymnasts?$/ }).click();
        await fitsAcross(page);
    };
    for (const [sort, id, total, words] of [
        ['Best 3 total', 7, '29.88', 'Sorted by best 3 event averages added up.'],
        ['Best 2 total', 11, '19.93', 'Sorted by best 2 event averages added up.'],
        ['Highest single event', 13, 'BB 9.980', 'Sorted by highest event average.']
    ] as const) {
        await sortBy(sort);
        await expect(first.locator('.tr-g__name')).toHaveText(await named(id));
        await expect(first.locator('.tr-g__aa')).toContainText(total);
        await expect(picker.getByText(words)).toBeVisible();
        await expect(picker.getByRole('button', { name: `Stop sorting by ${sort[0].toLowerCase()}${sort.slice(1)}` })).toHaveText(sort);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-${sort}.png` });
    }
    // One event goes by its average, says so, and doesn't offer totals.
    await picker.getByRole('tab', { name: 'VT' }).click();
    await expect(first.locator('.tr-g__name')).toHaveText(await named(7));
    await expect(picker.getByText(/^Sorted by VT average/)).toBeVisible();
    await expect(picker.getByRole('button', { name: /^Stop sorting/ })).toHaveCount(0);
    await picker.getByRole('button', { name: /^Sort and filters/ }).click();
    await page.getByRole('button', { name: 'Sort by Average' }).click();
    await expect(page.locator('.pf__sorts').getByRole('button')).toHaveText(SORTS.filter((s) => !/total|single/.test(s)));
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.getByRole('button', { name: /^Show [\d,]+ gymnasts?$/ }).click();
    // And back to All, the total is still on.
    await picker.getByRole('tab', { name: 'All' }).click();
    await expect(first.locator('.tr-g__name')).toHaveText(await named(13));
});
