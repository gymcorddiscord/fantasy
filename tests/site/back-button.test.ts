import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, test } from './fixtures';
import { toPage } from './wizard';

const popUp = (page: Page) => page.getByRole('dialog');
const at = (page: Page, path: string | RegExp) => expect(page).toHaveURL(typeof path === 'string' ? new RegExp(`#${path.replace('?', '\\?')}$`) : path);
const steps = (page: Page) => page.evaluate(() => history.state?.layer ?? 0);

/** On a team's Lineups, after its Leaderboard, so there's a page to go back to by mistake. */
async function onLineups(visit: (path: string, who: any) => Promise<Page>, db: any) {
    const made = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'previously_drafted', roster_size: 6 });
    await addGymnasts(db, made.host, [21, 22, 23]);
    const { rows } = await db.query(`select first_name || ' ' || last_name as name from gymnasts where id = 21`);
    const page = await visit(`/leagues/${made.host.id}/leaderboard`, made.host.player);
    await page.locator('.gds-m3-tab', { hasText: 'Lineups' }).click();
    const name = page.getByRole('button', { name: rows[0].name }).first();
    await expect(name).toBeVisible();
    return { page, name, made, lineups: /\/lineups/, leaderboard: /\/leaderboard/ };
}

test('Back closes a gymnast’s stats and stays on Lineups', async ({ visit, db }) => {
    const { page, name, lineups, leaderboard } = await onLineups(visit, db);
    const before = page.url();
    for (let i = 0; i < 2; i++) {
        await name.click();
        await expect(popUp(page)).toBeVisible();
        await expect.poll(() => steps(page)).toBe(1);
        await page.goBack();
        await expect(popUp(page)).toHaveCount(0);
        await expect(name).toBeVisible();
        expect(page.url()).toBe(before);
    }
    await at(page, lineups);
    await page.goBack();
    await at(page, leaderboard);
    await page.goForward();
    await at(page, lineups);
});

test('closing with the X or Escape doesn’t leave an extra Back', async ({ visit, db }) => {
    const { page, name, lineups, leaderboard } = await onLineups(visit, db);
    for (const close of [() => popUp(page).getByRole('button', { name: 'Close', exact: true }).click(), () => page.keyboard.press('Escape')]) {
        await name.click();
        await expect.poll(() => steps(page)).toBe(1);
        await close();
        await expect(popUp(page)).toHaveCount(0);
        await expect.poll(() => steps(page)).toBe(0);
    }
    await at(page, lineups);
    await page.goBack();
    await at(page, leaderboard);
});

test('Forward and refreshing never leave you stuck on a closed pop-up', async ({ visit, db }) => {
    const { page, name, lineups, leaderboard } = await onLineups(visit, db);
    await name.click();
    await expect.poll(() => steps(page)).toBe(1);
    await page.goBack();
    await expect(popUp(page)).toHaveCount(0);
    await page.evaluate(() => history.forward());
    await page.waitForTimeout(300);
    await expect.poll(() => steps(page)).toBe(0);
    await expect(popUp(page)).toHaveCount(0);

    await name.click();
    await expect.poll(() => steps(page)).toBe(1);
    await page.reload();
    await expect(name).toBeVisible();
    await expect.poll(() => steps(page)).toBe(0);
    await at(page, lineups);
    await page.goBack();
    await at(page, leaderboard);
});

test('opening another page right as a pop-up closes lands on that page, one Back away', async ({ visit, db }) => {
    const { page, name, lineups, made } = await onLineups(visit, db);
    await name.click();
    await expect.poll(() => steps(page)).toBe(1);
    // The close takes its step out a moment later. The tab is tapped before and while that happens.
    await page.evaluate(async (wait) => {
        const tab = [...document.querySelectorAll<HTMLElement>('.gds-m3-tab')].find((t) => t.textContent!.includes('Trades'))!;
        document.querySelector<HTMLElement>('.gds-dialog__close')!.click();
        await new Promise((r) => setTimeout(r, wait));
        tab.click();
    }, 1);
    await at(page, `/leagues/${made.host.id}/trades`);
    await page.waitForTimeout(300);
    await at(page, `/leagues/${made.host.id}/trades`);
    expect(await steps(page)).toBe(0);
    await page.goBack();
    await at(page, lineups);
    await expect(name).toBeVisible();
});

test('settings opened from another page: Back closes them, then goes to the page before', async ({ visit, db }) => {
    const { page, made, lineups } = await onLineups(visit, db);
    await page.getByRole('button', { name: 'More', exact: true }).last().click();
    await page.getByRole('menuitem', { name: 'League settings' }).click();
    await expect(popUp(page)).toBeVisible();
    await expect.poll(() => steps(page)).toBe(1);
    await popUp(page).getByRole('button', { name: 'Close', exact: true }).click();
    await expect(popUp(page)).toHaveCount(0);
    await at(page, `/leagues/${made.host.id}/info`);
    await expect.poll(() => steps(page)).toBe(0);
    await at(page, `/leagues/${made.host.id}/info`);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Account' })).toBeVisible();
    await page.waitForTimeout(500);
    await expect(popUp(page)).toHaveCount(0);
    await page.goBack();
    await at(page, lineups);
});

test('Back closes only the filters on top of Gymnast stats, a page at a time on phones', async ({ visit, db, isMobile }) => {
    test.skip(!isMobile, 'a drop-down menu on computers');
    const page = await visit('/updates', await addPlayer(db, 'Member'));
    await page.evaluate(() => (location.hash = '#/gymnasts'));
    await page.getByRole('button', { name: /filters/i }).first().click();
    await popUp(page).getByRole('button', { name: /^School or conference/ }).click();
    await expect(popUp(page).getByRole('searchbox')).toBeVisible();
    await expect.poll(() => steps(page)).toBe(2);
    await page.goBack();
    await expect(popUp(page).getByRole('searchbox')).toHaveCount(0);
    await expect(popUp(page).getByRole('heading', { name: 'Filters' })).toBeVisible();
    await page.goBack();
    await expect(popUp(page)).toHaveCount(0);
    await at(page, '/gymnasts');
    await page.goBack();
    await at(page, '/updates');
});

test('the feedback form and the create league form close on Back, and the league keeps what you typed', async ({ visit, db }) => {
    const page = await visit('/updates', await addPlayer(db, 'Member'));
    await page.evaluate(() => (location.hash = '#/faq'));
    await page.getByRole('button', { name: 'Report feedback or a bug' }).click();
    await expect.poll(() => steps(page)).toBe(1);
    await page.goBack();
    await expect(popUp(page)).toHaveCount(0);
    await at(page, '/faq');
    await page.evaluate(() => (location.hash = '#/join'));
    await page.getByRole('button', { name: 'Start a league' }).click();
    await toPage(popUp(page), 'Name your league');
    await popUp(page).getByLabel('League name').fill('Back Button League');
    await page.goBack();
    await expect(popUp(page)).toHaveCount(0);
    await at(page, '/join');
    await page.getByRole('button', { name: 'Start a league' }).click();
    await expect(popUp(page).getByLabel('League name')).toHaveValue('Back Button League');
});

test('switching leagues from the full-screen list is one step, not two', async ({ visit, db, isMobile }) => {
    test.skip(!isMobile, 'computers keep the drop-down menu');
    const me = await addPlayer(db, 'Me');
    const host = await addPlayer(db, 'Host');
    const a = await addTeam(db, await addLeague(db, host, { name: 'Back League A' }), me, 'Back Team A');
    const b = await addTeam(db, await addLeague(db, host, { name: 'Back League B' }), me, 'Back Team B');
    const page = await visit(`/leagues/${a.id}/leaderboard`, me);
    await page.locator('.gds-league-switcher').click();
    await expect.poll(() => steps(page)).toBe(1);
    await popUp(page).getByRole('button', { name: /Back Team B/ }).click();
    await at(page, new RegExp(`/leagues/${b.id}`));
    await page.waitForTimeout(300);
    await page.goBack();
    await at(page, `/leagues/${a.id}/leaderboard`);
    await expect(popUp(page)).toHaveCount(0);
});

test.describe('before the draft', () => {
    test.use({ moment: 'preseason' });

    test('a pop-up on top of another closes first, and pasted names are never lost', async ({ visit, db }) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z' });
        const page = await visit(`/leagues/${league.host.id}/info`, league.host.player);
        await page.locator('.gds-m3-tab', { hasText: 'Draft' }).first().click();
        await page.getByRole('button', { name: 'Pick my own' }).click();
        const list = popUp(page).filter({ has: page.getByPlaceholder(/search/i) });
        await expect(page.getByRole('button', { name: 'Skip' })).toBeVisible();
        // The guide, on top of the list.
        await page.goBack();
        await expect(page.getByRole('button', { name: 'Skip' })).toHaveCount(0);
        await expect(list).toBeVisible();
        await list.locator('.tr-g__name').first().click();
        await expect(popUp(page)).toHaveCount(2);
        await page.goBack();
        await expect(popUp(page)).toHaveCount(1);
        await expect(list).toBeVisible();
        await page.goBack();
        await expect(popUp(page)).toHaveCount(0);

        await page.getByRole('button', { name: 'Paste a list' }).click();
        await popUp(page).getByRole('textbox').fill('Someone Somebody');
        await page.goBack();
        // Asks first. Another Back returns to the names.
        await expect(popUp(page).getByRole('textbox')).toHaveCount(0);
        await expect(popUp(page)).toHaveCount(1);
        await page.goBack();
        await expect(popUp(page).getByRole('textbox')).toHaveValue('Someone Somebody');
        await at(page, new RegExp(`/leagues/${league.host.id}(/draft)?$`));
    });
});

test('a refresh just as a pop-up opens does not send the page back and forth', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'previously_drafted' });
    const page = await visit(`/leagues/${league.host.id}`, league.host.player);
    // A league that has drafted opens on its Lineups.
    await at(page, /\/lineups/);
    await page.waitForTimeout(300);
    // What the browser is left with: the pop-up's step, without the page's own step under it.
    await page.evaluate((id) => History.prototype.pushState.call(history, { idx: history.state.idx + 1, layer: 1 }, '', `#/leagues/${id}/info`), league.host.id);
    // The way back passes the page before, so it has to wait until the site has read the address.
    await page.addInitScript(() => {
        const go = History.prototype.go;
        History.prototype.go = function (by) {
            (window as any).wentEarly ??= !document.getElementById('root')?.childElementCount;
            go.call(this, by);
        };
    });
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Scoring' })).toBeVisible();
    const moves = await page.evaluate(async () => {
        let n = 0;
        const go = history.go.bind(history);
        history.go = (by) => (n++, go(by));
        await new Promise((done) => setTimeout(done, 1500));
        return n;
    });
    expect(moves, 'moves through the history with nothing going on').toBe(0);
    expect(await page.evaluate(() => (window as any).wentEarly), 'moves before the site has read its address').toBe(false);
    expect(page.url()).toContain('/info');
    await page.goBack();
    await at(page, /\/lineups/);
});
