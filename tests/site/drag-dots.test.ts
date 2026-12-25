import type { Page } from '@playwright/test';
import { addLeague, addPlayer } from '../lib/world.mjs';
import { expect, test } from './fixtures';

test.use({ moment: 'preseason' });

const rows = (page: Page) => page.locator('.dls__list > li');
const order = async (page: Page) => page.locator('.dls__list .dls__grip').evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset.grip)));

/** Moves the way a finger does. `grab` rests a moment first, which picks a row up; `down` doesn't, like a swipe. */
async function finger(page: Page) {
    const cdp = await page.context().newCDPSession(page);
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    let at = { x: 0, y: 0 };
    return {
        down: (x: number, y: number) => send('touchStart', [(at = { x, y })]),
        async grab(x: number, y: number) {
            await send('touchStart', [(at = { x, y })]);
            await expect(page.locator('.dls__row--held')).toHaveCount(1);
        },
        async to(y: number, steps = 10) {
            const from = at.y;
            for (let i = 1; i <= steps; i++) {
                at = { x: at.x, y: from + ((y - from) * i) / steps };
                await send('touchMove', [at]);
                await page.waitForTimeout(16);
            }
        },
        up: () => send('touchEnd', [])
    };
}

async function draftList(db: any, visit: any, count: number) {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z' });
    const { rows: ids } = await db.query('select id from gymnasts order by id limit $1', [count]);
    for (const [i, g] of ids.entries()) await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, $2, $3)', [league.host.id, g.id, i + 1]);
    const page: Page = await visit(`/leagues/${league.host.id}`, league.host.player);
    await expect(rows(page).first()).toBeVisible();
    return { page, ids: ids.map((g: any) => Number(g.id)) };
}

/** Puts the top of the list a third of the way down the screen, once everything above it has loaded. */
async function settle(page: Page) {
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => scrollTo(0, document.querySelector('.dls__list')!.getBoundingClientRect().top + scrollY - 280));
    await page.waitForTimeout(200);
}

const middle = async (page: Page, n: number) => {
    const box = (await rows(page).nth(n).boundingBox())!;
    return box.y + box.height / 2;
};
const dots = async (page: Page, n: number) => (await rows(page).nth(n).locator('.dls__grip').boundingBox())!;

test('on a phone, a short rest on the dots picks a gymnast up', async ({ visit, db, isMobile }) => {
    test.skip(!isMobile, 'computers drag with a mouse');
    const { page, ids } = await draftList(db, visit, 8);
    await settle(page);
    const scrolled = await page.evaluate(() => scrollY);
    const hand = await finger(page);
    const box = await dots(page, 3);
    await hand.grab(box.x + box.width / 2, box.y + box.height / 2);
    // It shows before the finger moves.
    await expect(rows(page).nth(3)).toHaveClass(/dls__row--held/);
    await hand.to((await middle(page, 0)) - 6);
    await page.waitForTimeout(250);
    await hand.up();
    expect(await page.evaluate(() => scrollY), 'the page stays still').toBe(scrolled);
    await expect.poll(() => order(page)).toEqual([ids[3], ids[0], ids[1], ids[2], ...ids.slice(4)]);
    await expect(page.locator('.dls__row--held')).toHaveCount(0);
    // Saved, not only shown.
    await page.reload();
    await expect.poll(() => order(page)).toEqual([ids[3], ids[0], ids[1], ids[2], ...ids.slice(4)]);
});

test('on a phone, a finger that misses the dots a little still gets them, and a tap moves nothing', async ({ visit, db, isMobile }) => {
    test.skip(!isMobile, 'computers drag with a mouse');
    const { page, ids } = await draftList(db, visit, 8);
    for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 844 });
        await settle(page);
        const row = (await rows(page).nth(3).boundingBox())!;
        const box = await dots(page, 3);
        expect(box.width).toBeGreaterThanOrEqual(56);
        expect(box.height).toBeGreaterThanOrEqual(row.height - 2);
        // Anywhere in the row's height, from beside the X to past the row's end.
        for (const [x, y] of [[box.x + 2, row.y + 4], [box.x + box.width - 2, row.y + row.height - 4]]) {
            expect(await page.evaluate(([px, py]) => Boolean(document.elementFromPoint(px, py)?.closest('.dls__grip')), [x, y])).toBe(true);
        }
    }
    const hand = await finger(page);
    const box = await dots(page, 3);
    await hand.down(box.x + 20, box.y + 20);
    await hand.up();
    await expect(page.locator('.dls__row--held')).toHaveCount(0);
    expect(await order(page)).toEqual(ids);
});

test('on a phone, holding a gymnast near the edge scrolls a long list', async ({ visit, db, isMobile }) => {
    test.skip(!isMobile, 'computers drag with a mouse');
    const { page, ids } = await draftList(db, visit, 40);
    await page.getByRole('button', { name: /^Show \d+ more/ }).click();
    await expect.poll(() => rows(page).count()).toBeGreaterThan(20);
    await settle(page);
    const hand = await finger(page);
    const box = await dots(page, 1);
    await hand.grab(box.x + 20, box.y + 20);
    await hand.to(page.viewportSize()!.height - 29);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(1200);
    await hand.up();
    await expect.poll(async () => (await order(page)).indexOf(ids[1])).toBeGreaterThan(15);

    // And back up, under the menu that stays at the top, once the rows have settled.
    await page.waitForTimeout(300);
    const at = (await order(page)).indexOf(ids[1]);
    await rows(page).nth(at).scrollIntoViewIfNeeded();
    // A finger that lands on a page that's still moving doesn't pick anyone up.
    await page.waitForTimeout(300);
    const again = await dots(page, at);
    await hand.grab(again.x + 20, again.y + 20);
    await hand.to(115);
    await expect.poll(() => page.evaluate(() => scrollY), { timeout: 15_000 }).toBeLessThan(400);
    await hand.up();
    await expect.poll(async () => (await order(page)).indexOf(ids[1])).toBeLessThan(6);
});

test('on a phone, swiping anywhere else on a row still scrolls', async ({ visit, db, isMobile }) => {
    test.skip(!isMobile, 'computers use a wheel');
    const { page, ids } = await draftList(db, visit, 40);
    await settle(page);
    const before = await page.evaluate(() => scrollY);
    const hand = await finger(page);
    await hand.down(150, 700);
    await hand.to(400);
    await hand.up();
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(before + 150);
    expect(await order(page)).toEqual(ids.slice(0, await rows(page).count()));
});

test('on a phone, a swipe that starts on the dots scrolls and moves nobody', async ({ visit, db, isMobile }) => {
    test.skip(!isMobile, 'computers use a wheel');
    const { page, ids } = await draftList(db, visit, 40);
    await settle(page);
    const hand = await finger(page);
    const swipe = async (from: number, to: number, rest = 0) => {
        const before = await page.evaluate(() => scrollY);
        const box = await dots(page, 0);
        await hand.down(box.x + 20, from);
        await page.waitForTimeout(rest);
        await hand.to(to, 6);
        await hand.up();
        return (await page.evaluate(() => scrollY)) - before;
    };
    expect(await swipe(700, 400), 'up the list').toBeGreaterThan(150);
    // A thumb that lands while the page still moves is scrolling on, even if it rests there first.
    expect(await swipe(700, 400, 200), 'catching a moving page').toBeGreaterThan(150);
    await page.waitForTimeout(600);
    expect(await swipe(450, 700), 'and back down').toBeLessThan(-150);
    await page.waitForTimeout(300);
    expect(await order(page)).toEqual(ids.slice(0, await rows(page).count()));
    await expect(page.locator('.dls__row--held')).toHaveCount(0);
    await expect(page.getByText(/^Moved /)).toHaveCount(0);
});

test('on a computer, the mouse drags by the dots', async ({ visit, db, isMobile }) => {
    test.skip(isMobile, 'phones use a finger');
    const { page, ids } = await draftList(db, visit, 6);
    const box = await dots(page, 3);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, (await middle(page, 0)) - 6, { steps: 12 });
    await page.waitForTimeout(250);
    await page.mouse.up();
    await expect.poll(() => order(page)).toEqual([ids[3], ids[0], ids[1], ids[2], ids[4], ids[5]]);
});
