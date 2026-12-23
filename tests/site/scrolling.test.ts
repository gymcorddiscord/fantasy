import { addGymnasts, addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, test } from './fixtures';

test.use({ moment: 'season' });

/** Where the menu is on every frame, and where the page starts, counted from the top of the document. */
interface Frame {
    y: number;
    menu: number;
    start: number;
}

test('the menu stays put while scrolling', async ({ visit, db }) => {
    const l = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 15 });
    await addTeam(db, l, await addPlayer(db, 'Rival'));
    await addGymnasts(db, l.host, [11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
    const page = await visit(`/leagues/${l.host.id}/lineups`, l.host.player);
    const size = page.viewportSize()!;
    // Every page long enough to scroll, whatever is on it.
    await page.addStyleTag({ content: '.page { min-height: 2400px !important }' });

    for (const path of ['lineups', 'leaderboard', 'trades', 'analytics', 'info']) {
        await page.evaluate((to) => (location.hash = to), `#/leagues/${l.host.id}/${path}`);
        await page.waitForLoadState('networkidle');
        await expect(page.locator('.page').first()).toBeVisible();
        await page.evaluate(() => {
            window.scrollTo(0, 0);
            const w = window as any;
            const frames: Frame[] = (w.frames = []);
            cancelAnimationFrame(w.watching);
            const look = () => {
                const top = (s: string) => document.querySelector(s)!.getBoundingClientRect().top;
                if (document.querySelector('.page')) frames.push({ y: scrollY, menu: top('.gds-m3-navbar'), start: top('.page') + scrollY });
                w.watching = requestAnimationFrame(look);
            };
            look();
        });
        const scroll = async (by: number, times: number) => {
            for (let i = 0; i < times; i++) {
                await page.mouse.wheel(0, by);
                await page.waitForTimeout(16);
            }
            await page.waitForTimeout(150);
        };
        await page.mouse.move(size.width / 2, size.height / 2);
        await scroll(20, 20);
        // A phone's address bar goes away, the finger wobbles back up a little, and on down.
        await page.setViewportSize({ width: size.width, height: size.height + 56 });
        await scroll(-10, 2);
        await scroll(20, 10);
        await page.setViewportSize(size);

        const frames: Frame[] = await page.evaluate(() => (window as any).frames);
        expect(frames.at(-1)!.y, `${path} scrolled`).toBeGreaterThan(300);
        const stuck = frames.filter((f) => f.y > 100).map((f) => Math.round(f.menu));
        expect([...new Set(stuck)], `where the menu sits on ${path}`).toHaveLength(1);
        // On a phone the logo row scrolls away, so the menu ends up right under the test banner.
        if (size.width <= 600) expect(stuck[0], `the menu reaches the top on ${path}`).toBe(32);
        const starts = frames.map((f) => f.start);
        expect(Math.max(...starts) - Math.min(...starts), `how far ${path} moved by itself`).toBeLessThanOrEqual(1);
    }
});

test('the event headings on Lineups stop right under the menu', async ({ visit, db }) => {
    const l = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 15 });
    await addGymnasts(db, l.host, [11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
    const page = await visit(`/leagues/${l.host.id}/lineups`, l.host.player);
    const headings = page.locator('.lu-evtabs, .lu-matrix thead th').first();
    await expect(headings).toBeVisible();
    const gap = () => headings.evaluate((h) => Math.round(h.getBoundingClientRect().top - document.querySelector('.gds-app-header-shell')!.getBoundingClientRect().bottom));
    await page.evaluate(() => {
        const h = document.querySelector('.lu-evtabs, .lu-matrix thead th')!;
        window.scrollTo(0, h.getBoundingClientRect().top + 60);
    });
    await expect.poll(gap).toBeGreaterThanOrEqual(-1);
    expect(await gap()).toBeLessThanOrEqual(1);
});
