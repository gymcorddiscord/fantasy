import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, test } from './fixtures';

test.use({ moment: 'season' });

const isPage = (url: URL) => url.pathname === '/fantasy/';

/** Puts the tab in the background, lets time pass, and brings it back. */
async function comeBack(page: Page, minutes: number) {
    await page.evaluate((ms) => {
        const w = window as any;
        const hide = (hidden: boolean) => {
            Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
            Object.defineProperty(document, 'visibilityState', { configurable: true, value: hidden ? 'hidden' : 'visible' });
            document.dispatchEvent(new Event('visibilitychange'));
        };
        w.realNow ??= Date.now;
        w.ahead ??= 0;
        hide(true);
        w.ahead += ms;
        Date.now = () => w.realNow() + w.ahead;
        hide(false);
    }, minutes * 60_000);
}

/** The next release: the page asks for a file this tab has never heard of. */
const release = (page: Page) =>
    page.route((url) => isPage(url) && url.searchParams.has('fresh'), async (route) => {
        if (route.request().resourceType() === 'document') return route.continue();
        const answer = await route.fetch();
        await route.fulfill({ response: answer, body: (await answer.text()).replace(/\/index-[\w-]+\.js/, '/index-newer.js') });
    });

const mark = (page: Page) => page.evaluate(() => void ((window as any).sameVisit = true));
const sameVisit = (page: Page) => page.evaluate(() => (window as any).sameVisit === true).catch(() => null);
/** Long enough for a reload to have happened. */
const stays = async (page: Page) => {
    await page.waitForTimeout(1500);
    expect(await sameVisit(page), 'the page did not reload').toBe(true);
};

test('a tab from before a release gets the new version, in the same spot, once', async ({ visit }) => {
    const page = await visit('/faq');
    await expect(page.locator('.site-footer')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 400));
    await mark(page);
    await release(page);
    // A quick look at another app isn't worth it.
    await comeBack(page, 2);
    await stays(page);
    await comeBack(page, 6);
    await expect.poll(() => sameVisit(page)).toBe(false);
    await expect(page.locator('.site-footer')).toBeVisible();
    await expect(page).toHaveURL(/\/fantasy\/#\/faq$/);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(400);
    // If the new copy turns out to be the old one, it doesn't keep reloading.
    await mark(page);
    await comeBack(page, 0);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await stays(page);
});

test('filters, search, order and tabs are still there in the new version, but not after an ordinary refresh', async ({ visit, db, isMobile }) => {
    const l = await addLeague(db, await addPlayer(db, 'Host'));
    const page = await visit('/gymnasts', l.host.player);
    const filters = page.getByRole('group', { name: 'More filters' });
    const names = () => page.locator('tbody tr').allInnerTexts();
    await expect(page.locator('tbody tr').first()).toBeVisible();
    const start = await names();
    await page.getByRole('tab', { name: 'BB', exact: true }).click();
    await page.getByRole('button', { name: /^More filters/ }).click();
    await filters.getByRole('button', { name: /^(Fr|Freshm[ae]n)$/ }).first().click();
    await (isMobile ? page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click() : page.keyboard.press('Escape'));
    await expect(filters).toHaveCount(0);
    const pressed = (await page.getByRole('button', { name: /^More filters/ }).textContent())!;
    const search = page.getByRole('searchbox', { name: 'Search gymnasts or schools' });
    await search.fill('a');
    await expect.poll(names).not.toEqual(start);
    await page.waitForTimeout(500);
    const before = await names();
    await mark(page);
    await release(page);
    await comeBack(page, 6);
    await expect.poll(() => sameVisit(page)).toBe(false);
    await expect(search).toHaveValue('a');
    await expect.poll(names).toEqual(before);
    await expect(page.getByRole('button', { name: /^More filters/ })).toHaveText(pressed);
    expect(await page.evaluate(() => 'kept' in (history.state ?? {}))).toBe(false);
    await page.reload();
    await expect(search).toHaveValue('');
    await expect.poll(names).toEqual(start);

    await page.evaluate((to) => (location.hash = to), `#/leagues/${l.host.id}/trades`);
    await page.getByRole('tab', { name: 'History' }).click();
    const history = () => page.evaluate(() => [...document.querySelectorAll('main [aria-selected=true]')].map((e) => e.textContent));
    await expect.poll(async () => (await history()).join()).toContain('History');
    const open = await history();
    await page.evaluate(() => history.replaceState({ ...history.state, freshAt: 0 }, ''));
    await mark(page);
    await comeBack(page, 6);
    await expect.poll(() => sameVisit(page)).toBe(false);
    await expect.poll(history).toEqual(open);
});

test('without a release nothing reloads', async ({ visit }) => {
    const page = await visit('/faq');
    await expect(page.locator('.site-footer')).toBeVisible();
    await mark(page);
    const asked = page.waitForRequest((r) => r.url().includes('/fantasy/?fresh='));
    await comeBack(page, 6);
    await asked;
    await stays(page);
});

test('something half typed or an open pop-up waits for the next time', async ({ visit, db }) => {
    const l = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 15 });
    await addGymnasts(db, l.host, [11, 12, 13, 14, 15, 16]);
    const page = await visit('/feedback', l.host.player);
    const box = page.getByRole('textbox').first();
    await box.fill('I have an idea');
    await mark(page);
    await release(page);
    await comeBack(page, 60);
    await stays(page);
    await expect(box).toHaveValue('I have an idea');

    await page.evaluate((to) => (location.hash = to), `#/leagues/${l.host.id}/lineups`);
    await page.locator('.lu-mrow__info, .lu-row__info, .lu-name').first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await comeBack(page, 60);
    await stays(page);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // It's still due, so even a short trip away is enough now.
    await comeBack(page, 1);
    await expect.poll(() => sameVisit(page)).toBe(false);
    await expect(page.locator('main')).toBeVisible();
});

test('after a long break the data is new, without a loading message or a jump', async ({ visit, db }) => {
    const l = await addLeague(db, await addPlayer(db, 'Host'));
    const rival = await addTeam(db, l, await addPlayer(db, 'Rival'), 'Before');
    const page = await visit(`/leagues/${l.host.id}/leaderboard`, l.host.player);
    await expect(page.locator('main')).toContainText('Before');
    await page.waitForLoadState('networkidle');
    await mark(page);
    await db.query(`update league_members set team_name = 'After' where id = $1`, [rival.id]);
    await comeBack(page, 6);
    await stays(page);
    await expect(page.locator('main')).toContainText('Before');
    await page.evaluate(() => {
        const w = window as any;
        w.loaders = 0;
        new MutationObserver(() => document.querySelector('.full-page-loader') && w.loaders++).observe(document.body, { childList: true, subtree: true });
    });
    await comeBack(page, 31);
    await expect(page.locator('main')).toContainText('After');
    expect(await sameVisit(page)).toBe(true);
    expect(await page.evaluate(() => (window as any).loaders)).toBe(0);
});

test('without a connection it keeps the page, and tries once more', async ({ visit, db }) => {
    const l = await addLeague(db, await addPlayer(db, 'Host'));
    const rival = await addTeam(db, l, await addPlayer(db, 'Rival'), 'Before');
    const page = await visit(`/leagues/${l.host.id}/leaderboard`, l.host.player);
    await expect(page.locator('main')).toContainText('Before');
    await page.waitForLoadState('networkidle');
    await mark(page);
    await db.query(`update league_members set team_name = 'After' where id = $1`, [rival.id]);
    const off = (url: URL) => url.searchParams.has('fresh');
    await page.route(off, (route) => route.abort());
    await comeBack(page, 31);
    await page.waitForTimeout(1000);
    await expect(page.locator('main')).toContainText('Before');
    await page.unroute(off);
    await expect(page.locator('main')).toContainText('After');
    expect(await sameVisit(page)).toBe(true);
});

test.describe('before the season', () => {
    test.use({ moment: 'preseason' });
    test('a live draft never reloads, a slow draft does', async ({ visit, db }) => {
        const l = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2026-12-28T17:00:00Z', up_count: 2, count_score: 1 });
        const other = await addTeam(db, l, await addPlayer(db, 'Jo'), 'Jo Team');
        const page = await visit(`/leagues/${l.host.id}/draft`, l.host.player);
        await visit(`/leagues/${other.id}/draft`, other.player);
        await expect(page.getByRole('region', { name: 'Live draft' }).getByText('2 of 2')).toBeVisible();
        await page.getByRole('button', { name: 'Start draft' }).click();
        const clock = page.getByRole('region', { name: 'On the clock' });
        await expect(clock).toBeVisible();
        await release(page);
        await mark(page);
        await comeBack(page, 60);
        await stays(page);

        await db.query('update live_drafts set slow = true where league_id = $1', [l.id]);
        await page.reload();
        await expect(clock).toBeVisible();
        await mark(page);
        await page.getByRole('tab', { name: 'FX', exact: true }).click();
        await comeBack(page, 60);
        await expect.poll(() => sameVisit(page)).toBe(false);
        await expect(page.getByRole('tab', { name: 'FX', exact: true })).toHaveAttribute('aria-selected', 'true');
        await expect(clock).toBeVisible();
    });
});
