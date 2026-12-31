import type { CDPSession, Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
import { expect, test } from './fixtures';

test.use({ moment: 'season' });
test.skip(({ hasTouch }) => !hasTouch, 'computers have a refresh button');

const LOADER = '.full-page-loader';
const ring = (page: Page) => page.locator('.ptr');

/** A real finger, as the browser sees it. */
async function finger(page: Page) {
    const cdp: CDPSession = await page.context().newCDPSession(page);
    let at = { x: 0, y: 0 };
    const send = (type: string, points: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: points });
    return {
        down: (x: number, y: number) => send('touchStart', [(at = { x, y })]),
        move: async (dx: number, dy: number, steps = 12) => {
            const from = at;
            for (let i = 1; i <= steps; i++) {
                await send('touchMove', [(at = { x: from.x + (dx * i) / steps, y: from.y + (dy * i) / steps })]);
                await page.waitForTimeout(12);
            }
        },
        up: () => send('touchEnd', [])
    };
}

async function swipe(page: Page, by = 260, from = 300) {
    const f = await finger(page);
    await f.down(190, from);
    await f.move(4, by);
    await f.up();
}

/** How far down the page has been pulled. */
const pulled = (page: Page) => page.evaluate(() => {
    const main = document.querySelector('main');
    return main ? new DOMMatrix(getComputedStyle(main).transform).m42 : 0;
});

const settled = async (page: Page) => {
    await expect(ring(page)).toBeHidden();
    expect(await page.evaluate(() => document.querySelector('main')!.getAttribute('style') ?? '')).toBe('');
};

test('a swipe loads every league page again and keeps what was on screen', async ({ visit, db }) => {
    const l = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 15 });
    const rival = await addTeam(db, l, await addPlayer(db, 'Rival'), 'Before');
    await addGymnasts(db, l.host, [11, 12, 13, 14, 15, 16]);
    await addGymnasts(db, rival, [21, 22, 23]);
    for (const week of [1, 2, 3]) await putUp(db, l.host, week, 'beam', [11, 12]);
    const page = await visit(`/leagues/${l.host.id}/lineups`, l.host.player);
    await page.evaluate(() => {
        const w = window as any;
        w.sameVisit = true;
        w.loaders = 0;
    });
    for (const path of ['lineups', 'leaderboard', 'trades', 'analytics', 'info']) {
        await page.evaluate((to) => (location.hash = to), `#/leagues/${l.host.id}/${path}`);
        // 'networkidle' has already happened by now and moving inside the site doesn't reset it, so wait until nothing is asked for a while.
        let last = Date.now();
        const busy = () => (last = Date.now());
        page.on('request', busy);
        page.on('requestfinished', busy);
        await expect.poll(() => Date.now() - last, { timeout: 15_000, intervals: [100] }).toBeGreaterThan(1000);
        page.off('request', busy);
        page.off('requestfinished', busy);
        await expect(page.locator('main')).toBeVisible();
        await page.evaluate((loader) => {
            const w = window as any;
            w.watch?.disconnect();
            w.loaders = 0;
            w.watch = new MutationObserver(() => document.querySelector(loader) && w.loaders++);
            w.watch.observe(document.body, { childList: true, subtree: true });
        }, LOADER);
        const asked: string[] = [];
        const listen = (r: { url: () => string }) => r.url().includes('/rest/v1/') && asked.push(r.url());
        page.on('request', listen);
        await swipe(page);
        await expect(ring(page)).toHaveClass(/ptr--on/);
        await settled(page);
        page.off('request', listen);
        expect(asked.length, `${path} asked for its data`).toBeGreaterThan(1);
        expect(asked.length, `${path} asked for its data once`).toBeLessThan(25);
        expect(await page.evaluate(() => (window as any).loaders), `${path} showed the loading message`).toBe(0);
        expect(await page.evaluate(() => (window as any).sameVisit), 'the site did not reload').toBe(true);
    }
    await page.evaluate((to) => (location.hash = to), `#/leagues/${l.host.id}/leaderboard`);
    await expect(page.locator('main')).toContainText('Before');
    await db.query(`update league_members set team_name = 'After' where id = $1`, [rival.id]);
    await swipe(page);
    await expect(page.locator('main')).toContainText('After');
});

test('the page follows the finger, and a short pull goes back', async ({ visit, db }) => {
    const l = await addLeague(db, await addPlayer(db, 'Host'));
    const page = await visit(`/leagues/${l.host.id}/leaderboard`, l.host.player);
    await expect(page.locator('main')).toBeVisible();
    await page.waitForLoadState('networkidle');
    let asked = 0;
    page.on('request', (r) => r.url().includes('/rest/v1/league_members') && asked++);
    const f = await finger(page);
    await f.down(190, 300);
    const places: number[] = [];
    for (let i = 0; i < 4; i++) {
        await f.move(0, 16, 4);
        await page.waitForTimeout(40);
        places.push(await pulled(page));
    }
    await expect(ring(page)).toHaveAttribute('data-ready', 'false');
    for (let i = 1; i < places.length; i++) expect(places[i], `pull ${i}: ${places}`).toBeGreaterThan(places[i - 1] + 2);
    // Back up: the page comes along.
    await f.move(0, -30, 6);
    await page.waitForTimeout(40);
    expect(await pulled(page)).toBeLessThan(places.at(-1)!);
    await f.up();
    await settled(page);
    expect(asked).toBe(0);
    // Far enough, then a change of mind.
    await f.down(190, 300);
    await f.move(0, 200);
    await expect(ring(page)).toHaveAttribute('data-ready', 'true');
    await f.move(0, -190);
    await expect(ring(page)).toHaveAttribute('data-ready', 'false');
    await f.up();
    await settled(page);
    expect(asked).toBe(0);
});

test('scrolling, sideways swipes and pop-ups don’t refresh', async ({ visit, db }) => {
    const l = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 15 });
    await addGymnasts(db, l.host, [11, 12, 13, 14, 15, 16, 17, 18]);
    const page = await visit(`/leagues/${l.host.id}/lineups`, l.host.player);
    await expect(page.locator('main')).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.addStyleTag({ content: '.page { min-height: 2400px !important }' });
    const f = await finger(page);
    // Down the page and part of the way back up.
    await f.down(190, 600);
    await f.move(0, -400);
    await f.up();
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(200);
    await page.waitForTimeout(500);
    await f.down(190, 300);
    await f.move(0, 120);
    await expect(ring(page)).toBeHidden();
    await f.up();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    // To the left: to the right is the browser's own swipe back.
    await f.down(330, 300);
    await f.move(-250, 40);
    await expect(ring(page)).toBeHidden();
    await f.up();
    await page.locator('.lu-mrow__info').first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await swipe(page);
    await expect(ring(page)).toBeHidden();
});

test.describe('before the season', () => {
    test.use({ moment: 'preseason' });
    test('dragging the draft list doesn’t refresh, and a refresh brings changes from another device', async ({ visit, db }) => {
        const l = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', draft_order: 'snake', autodraft_start_at: '2027-01-02T17:00:00Z' });
        await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, 1, 1), ($1, 4, 2), ($1, 9, 3)', [l.host.id]);
        const page = await visit(`/leagues/${l.host.id}`, l.host.player);
        const rows = page.locator('.dls__list li');
        await expect(rows).toHaveCount(3);
        // With room below to drag down into.
        await rows.first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
        // A finger right after a scroll doesn't pick up a row.
        await page.waitForTimeout(300);
        const grip = (await rows.first().locator('.dls__grip').boundingBox())!;
        const f = await finger(page);
        await f.down(grip.x + grip.width / 2, grip.y + grip.height / 2);
        await page.waitForTimeout(300);
        await f.move(0, 130);
        await expect(ring(page)).toBeHidden();
        await page.waitForTimeout(300);
        await f.up();
        const order = async () => (await db.query('select gymnast_id from draft_list_entries where league_member_id = $1 order by rank', [l.host.id])).rows.map((r) => Number(r.gymnast_id));
        await expect.poll(async () => (await order())[0]).not.toBe(1);
        await db.query('delete from draft_list_entries where league_member_id = $1 and gymnast_id = 4', [l.host.id]);
        // On a short screen the drag also scrolled the page, and only the top of a page refreshes.
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(300);
        await swipe(page, 260, 250);
        await expect(rows).toHaveCount(2);
        await settled(page);
    });
});

test('a lineup change made during a refresh stays', async ({ visit, db }) => {
    const l = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 15 });
    await addGymnasts(db, l.host, [11, 12, 13, 14, 15]);
    const page = await visit(`/leagues/${l.host.id}/lineups`, l.host.player);
    const box = page.getByRole('checkbox').first();
    await expect(box).toBeVisible();
    await page.waitForLoadState('networkidle');
    const was = await box.getAttribute('aria-checked') ?? String(await box.isChecked());
    // The lineup is read right away, but its answer arrives late: after the tap below.
    await page.route(/lineup_selections\?select/, async (route) => {
        const answer = await route.fetch();
        await new Promise((r) => setTimeout(r, 1500));
        await route.fulfill({ response: answer });
    });
    await swipe(page);
    await expect(ring(page)).toHaveClass(/ptr--on/);
    await box.click();
    const now = async () => (await box.getAttribute('aria-checked')) ?? String(await box.isChecked());
    await expect.poll(now).not.toBe(was);
    await settled(page);
    expect(await now()).not.toBe(was);
    await expect.poll(async () => (await db.query('select 1 from lineup_selections where league_member_id = $1', [l.host.id])).rowCount).toBe(1);
});

test('without a connection it says so and keeps the page', async ({ visit, db }) => {
    const l = await addLeague(db, await addPlayer(db, 'Host'));
    const page = await visit(`/leagues/${l.host.id}/leaderboard`, l.host.player);
    await expect(page.locator('main')).toContainText('Host Team');
    await page.waitForLoadState('networkidle');
    await page.route(/\/rest\/v1\//, (route) => route.abort());
    await swipe(page);
    await expect(page.getByText("Couldn't refresh. Check your connection and try again.")).toBeVisible();
    await settled(page);
    await expect(page.locator('main')).toContainText('Host Team');
});

test('it works on pages outside a league, logged in or not', async ({ visit, db }) => {
    const inside = await visit('/gymnasts', await addPlayer(db, 'Reader'));
    const outside = await visit('/');
    for (const [page, paths] of [[inside, ['/gymnasts', '/faq', '/join']], [outside, ['/', '/why', '/updates']]] as const) {
        for (const path of paths) {
            await page.evaluate((to) => (location.hash = to), `#${path}`);
            await page.waitForLoadState('networkidle');
            await expect(page.locator('main')).toBeVisible();
            await swipe(page);
            await expect(ring(page), path).toHaveClass(/ptr--on/);
            await settled(page);
        }
    }
});

test('a swipe still ends when the page changes under the finger', async ({ visit }) => {
    const page = await visit('/why');
    await expect(page.locator('main')).toBeVisible();
    await page.waitForLoadState('networkidle');
    const f = await finger(page);
    await f.down(190, 300);
    await f.move(0, 100);
    await expect(ring(page)).toBeVisible();
    await page.evaluate(() => (location.hash = '#/updates'));
    await expect(page.getByRole('heading', { level: 1, name: 'Updates' })).toBeVisible();
    await f.move(0, 160);
    await f.up();
    await expect(ring(page)).toHaveClass(/ptr--on/);
    await settled(page);
});
