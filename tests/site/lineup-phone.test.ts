import { addGymnasts, addLeague, addPlayer } from '../lib/world.mjs';
import { expect, test } from './fixtures';

const TWENTY = Array.from({ length: 20 }, (_, i) => 100 + i);

test('Changing event on a phone starts at the top of the list, and rows leave out the school name', async ({ visit, db, isMobile }) => {
    test.skip(!isMobile, 'Computers show all four events at once');
    const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 20, up_count: 5, count_score: 2 });
    await addGymnasts(db, host, TWENTY);
    const page = await visit(`/leagues/${host.id}/lineups`, host.player);
    await expect(page.locator('.lu-mrow')).toHaveCount(20);
    await expect(page.locator('.lu-mrow .lu-name__meet').first()).toHaveText(/^(vs|@) /);
    // The check is right of the score, with room beside it for a scrolling thumb.
    const [check, score, row] = await Promise.all(['.lu-pick__box', '.lu-pick__score', ''].map((part) => page.locator(`.lu-mrow ${part}`.trim()).first().boundingBox()));
    expect(check!.x).toBeGreaterThan(score!.x + score!.width);
    expect(row!.x + row!.width - (check!.x + check!.width)).toBeGreaterThanOrEqual(16);

    await page.evaluate(() => window.scrollTo(0, 700));
    await page.getByRole('tab', { name: /Beam/ }).click();
    const gap = () => page.evaluate(() => document.querySelector('.lu-mrow')!.getBoundingClientRect().top - document.querySelector('.lu-evtabs')!.getBoundingClientRect().bottom);
    await expect.poll(gap).toBeGreaterThanOrEqual(0);
    expect(await gap()).toBeLessThan(30);
});

test('On phones the events and the list are two cards with a gap, pinned or not, and long names fit on one line', async ({ visit, db, isMobile }) => {
    test.skip(!isMobile, 'Computers have a table');
    const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 20, up_count: 5, count_score: 2 });
    await addGymnasts(db, host, TWENTY);
    const page = await visit(`/leagues/${host.id}/lineups`, host.player);
    await expect(page.locator('.lu-mrow')).toHaveCount(20);
    const look = () =>
        page.evaluate(() => {
            const [card, tabs, list] = ['.lu-mobile', '.lu-evtabs', '.lu-mlist'].map((c) => document.querySelector(c)!);
            const [t, panel, l, top] = [getComputedStyle(tabs), getComputedStyle(tabs, '::before'), getComputedStyle(list), getComputedStyle(card, '::before')];
            // The bar includes the gap, in the page's color, so gymnasts don't show in it. The round top is as far above the pinned tabs as the page has scrolled past them.
            return { space: parseFloat(panel.bottom), below: list.getBoundingClientRect().top - tabs.getBoundingClientRect().bottom, round: [panel.borderBottomLeftRadius, l.borderTopLeftRadius].every((r) => parseFloat(r) > 8), opaque: t.backgroundColor === getComputedStyle(document.body).backgroundColor, roundTop: tabs.getBoundingClientRect().top - card.getBoundingClientRect().top - parseFloat(top.height) };
        });
    for (const width of [360, 390]) {
        await page.setViewportSize({ width, height: 740 });
        await page.evaluate(() => window.scrollTo(0, 0));
        const { below, roundTop, ...rest } = await look();
        expect(Math.abs(below)).toBeLessThan(0.5);
        expect(rest).toEqual({ space: 10, round: true, opaque: true });
        expect(roundTop).toBeLessThan(0);
        await page.evaluate(() => window.scrollTo(0, 400));
        await expect.poll(async () => (await look()).roundTop, 'pinned, its round corners are gone under the menu').toBeGreaterThan(0);
        await page.evaluate(() => window.scrollTo(0, 0));
        // A long name beside a perfect 10.
        const height = await page.locator('.lu-mrow').first().evaluate((row) => {
            const name = row.querySelector<HTMLElement>('.lu-name__text')!;
            row.querySelector('.lu-pick__score')!.textContent = '10.00';
            name.textContent = 'Joscelyn Roberson';
            return name.parentElement!.getBoundingClientRect().height;
        });
        expect(height, `one line at ${width}px`).toBeLessThan(32);
    }
    const first = page.locator('.lu-mrow').first();
    await expect(first.locator('.lu-name__meet .lu-icon')).toHaveAttribute('title', /^(Home|Away) meet$/);
    await expect(first.locator('.lu-icons .lu-icon--home, .lu-icons .lu-icon--away')).toHaveCount(0);
});

test('Your own lineup leaves out the names the header has, and still says when it saves', async ({ visit, db, isMobile }) => {
    const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 6, up_count: 3, count_score: 2 });
    await addGymnasts(db, host, TWENTY.slice(0, 6));
    const page = await visit(`/leagues/${host.id}/lineups`, host.player);
    await expect(page.getByRole('heading', { level: 1 }), 'only screen readers get the title').toHaveText(/^Lineups, /);
    const lock = page.locator('.lu-ribbon__state');
    await expect(lock).toHaveText(/^Locks .+ left$/);
    await expect(page.locator('main').getByText(host.name, { exact: true })).toHaveCount(0);
    if (!isMobile) return;
    await page.locator('.lu-mrow .lu-pick').first().click();
    await expect(lock.getByText('Saved', { exact: true })).toBeVisible();
    await expect(lock.getByText(/ left$/).last()).toBeHidden();
    await expect(lock.getByText('Saved', { exact: true }), 'the countdown comes back').toHaveCount(0, { timeout: 6000 });
    await expect(lock.getByText(/ left$/).last()).toBeVisible();
});

test.describe('before the season', () => {
    test.use({ moment: 'preseason' });
    test('Last season is said once instead of marked on every score', async ({ visit, db }) => {
        const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 6, up_count: 3, count_score: 2 });
        await addGymnasts(db, host, TWENTY.slice(0, 5));
        const page = await visit(`/leagues/${host.id}/lineups`, host.player);
        await expect(page.locator('.lu-toolbar').getByText('Last season', { exact: true })).toBeVisible();
        await expect(page.locator('.lu-pick__prev-mark')).toHaveCount(0);
    });
});
