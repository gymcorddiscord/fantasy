import { addGymnasts, addLeague, addPlayer, putUp } from '../lib/world.mjs';
import { expect, test } from './fixtures';

test.use({ moment: 'season' });
test.beforeEach(({ isMobile }) => test.skip(isMobile, 'computers only'));

const TEAM = [11, 12, 13, 14, 15];

async function league(db: any) {
    const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5, up_count: 3, count_score: 2 });
    await addGymnasts(db, host, TEAM);
    return host;
}

test('the week’s arrows stay put, so one spot can be clicked again and again', async ({ visit, db }) => {
    const host = await league(db);
    const page = await visit(`/leagues/${host.id}/lineups/9`, host.player);
    for (const width of [1024, 1440]) {
        await page.setViewportSize({ width, height: 800 });
        // Upcoming, open and finished weeks have words of different lengths beside them.
        for (const { arrow, from, weeks } of [
            { arrow: 'prev', from: 9, weeks: [8, 7, 6, 5, 4, 3, 2] },
            { arrow: 'next', from: 2, weeks: [3, 4, 5, 6, 7, 8, 9] }
        ]) {
            await page.goto(`/fantasy/#/leagues/${host.id}/lineups/${from}`);
            await expect(page.locator('.week-pill')).toContainText(`Week ${from}`);
            const spot = (await page.locator(`.week-pill__arrow--${arrow}`).boundingBox())!;
            for (const week of weeks) {
                await page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height / 2);
                await expect(page.locator('.week-pill'), `${arrow} to Week ${week} at ${width}`).toContainText(`Week ${week}`);
            }
        }
    }
});

test('the header, the tabs and every league page line up', async ({ visit, db }) => {
    const host = await league(db);
    const page = await visit(`/leagues/${host.id}/lineups`, host.player);
    const edges = (selector: string) =>
        page.locator(selector).first().evaluate((e) => {
            const box = e.getBoundingClientRect();
            return [Math.round(box.left), Math.round(box.right)];
        });
    for (const path of ['draft', 'lineups', 'leaderboard', 'trades', 'analytics', 'info']) {
        await page.goto(`/fantasy/#/leagues/${host.id}/${path}`);
        await expect(page.locator('main.page')).toBeVisible();
        for (const width of [1024, 1440, 1920, 2560]) {
            await page.setViewportSize({ width, height: 900 });
            const header = await edges('.gds-app-header__row');
            expect(header[1] - header[0], `width at ${width}`).toBeLessThanOrEqual(1200);
            expect(await edges('.gds-m3-navbar__row'), `tabs on ${path} at ${width}`).toEqual(header);
            await expect.poll(() => edges('main.page'), `${path} at ${width}`).toEqual(header);
        }
    }
});

test('the league’s name has room in a small window', async ({ visit, db }) => {
    const host = await league(db);
    const page = await visit(`/leagues/${host.id}/lineups`, host.player);
    for (const width of [768, 1024, 1100, 1101, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        await expect(page.locator('.gds-app-header__logo-link').first()).toBeVisible({ visible: width > 1100 });
        const over = await page.locator('.gds-app-header__row').evaluate((row) => row.scrollWidth - row.clientWidth);
        expect(over, `header too wide at ${width}`).toBeLessThanOrEqual(0);
    }
});

test('the key only explains marks that are on the page', async ({ visit, db }) => {
    const host = await league(db);
    await putUp(db, host, 3, 'vault', [11, 12, 13]);
    const page = await visit(`/leagues/${host.id}/lineups/3`, host.player);
    const keys = page.locator('.lu-legend__item .lu-res');
    await expect(keys.first()).toBeVisible();
    const marks = (all: Element[]) => [...new Set(all.map((e) => [...e.classList].find((c) => /^lu-res--(?!chip)/.test(c))))].sort();
    const inTable = await page.locator('.lu-matrix .lu-res').evaluateAll(marks);
    expect(inTable).toContain('lu-res--counted');
    expect(await keys.evaluateAll(marks)).toEqual(inTable);
    await expect(page.locator('.lu-legend'), 'nothing is still to come in a finished week').not.toContainText('still to come');
    // The total shares the menu's row.
    const menu = (await page.locator('.lu-toolbar').boundingBox())!;
    const total = (await page.locator('.lu-ribbon__score').boundingBox())!;
    expect(total.y).toBeGreaterThanOrEqual(menu.y - 1);
    expect(total.y + total.height).toBeLessThanOrEqual(menu.y + menu.height + 1);
});
