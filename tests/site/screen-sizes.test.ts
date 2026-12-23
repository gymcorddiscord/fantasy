import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam, putUp, roster } from '../lib/world.mjs';
import { expect, test } from './fixtures';

test.use({ moment: 'season' });

/** The smallest phone, a phone on its side, a tablet and a small laptop. */
const SIZES = [
    { width: 320, height: 568 },
    { width: 844, height: 390 },
    { width: 768, height: 1024 },
    { width: 1024, height: 768 }
];

async function league(db: any) {
    const l = await addLeague(db, await addPlayer(db, 'Host'));
    const rival = await addTeam(db, l, await addPlayer(db, 'Rival'), 'Supercalifragilisticexpialidoc');
    await addGymnasts(db, l.host, [11, 12, 13, 14, 15]);
    await addGymnasts(db, rival, [21, 22, 23, 24, 25]);
    return { mine: l.host, rival };
}

/** How many areas of the open pop-up scroll: one inside another traps the scroll. */
const scrollAreas = (page: Page) =>
    page.getByRole('dialog').evaluate((d) => [d, ...d.querySelectorAll('*')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.clientHeight > 0 && e.scrollHeight > e.clientHeight + 1).length);

test('league pages fit every width', async ({ visit, db }) => {
    const { mine, rival } = await league(db);
    for (const week of [1, 2, 3]) for (const team of [mine, rival]) await putUp(db, team, week, 'vault', team === mine ? [11, 12] : [21, 22]);
    const page = await visit(`/leagues/${mine.id}/leaderboard`, mine.player);
    for (const path of ['leaderboard', 'lineups', 'trades', 'analytics', 'info']) {
        await page.goto(`/fantasy/#/leagues/${mine.id}/${path}`);
        await page.waitForLoadState('networkidle');
        for (const size of SIZES) {
            await page.setViewportSize(size);
            await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth), `${path} at ${size.width}`).toBeLessThanOrEqual(size.width + 1);
        }
    }
});

test('the menu’s shading covers the icon and the word', async ({ visit, db }) => {
    const { mine } = await league(db);
    const page = await visit(`/leagues/${mine.id}/leaderboard`, mine.player);
    for (const width of [320, 390, 640, 768]) {
        await page.setViewportSize({ width, height: 844 });
        const inside = () =>
            page.locator('.gds-m3-tab--active').evaluate((tab) => {
                const box = (name: string) => tab.querySelector(`.gds-m3-tab__${name}`)!.getBoundingClientRect();
                const shade = box('indicator');
                return ['icon', 'label'].every((name) => {
                    const b = box(name);
                    return b.left >= shade.left && b.right <= shade.right && b.top >= shade.top && b.bottom <= shade.bottom;
                });
            });
        await expect.poll(inside, `at ${width}`).toBe(true);
    }
});

test('the host makes a move, with one scroll area at every step', async ({ visit, db }) => {
    const { mine, rival } = await league(db);
    const page = await visit(`/leagues/${mine.id}/trades?tab=host`, mine.player);
    await page.getByRole('button', { name: 'Make a move' }).click();
    const dialog = page.getByRole('dialog');
    const before = page.viewportSize()!;
    const oneScroll = async () => {
        for (const size of [...SIZES, before]) {
            await page.setViewportSize(size);
            await expect.poll(() => scrollAreas(page), `${size.width} by ${size.height}`).toBeLessThanOrEqual(1);
        }
    };
    // Opal Archer is gymnast 15, and Ada Archer is gymnast 1.
    await dialog.getByRole('button', { name: 'Remove Opal Archer' }).click({ position: { x: 10, y: 10 } });
    await oneScroll();
    await dialog.getByRole('button', { name: 'Next', exact: true }).click();
    await oneScroll();
    await dialog.getByPlaceholder(/search/i).fill('Ada Archer');
    await dialog.getByRole('button', { name: 'Choose Ada Archer' }).click({ position: { x: 10, y: 10 } });
    await dialog.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Make move' })).toBeDisabled();
    await dialog.getByRole('textbox').fill('Injury replacement');
    await dialog.getByRole('button', { name: 'Make move' }).click();
    await expect(dialog).toHaveCount(0);
    expect((await roster(db, mine)).sort((a: number, b: number) => a - b)).toEqual([1, 11, 12, 13, 14]);
    expect(await roster(db, rival)).toHaveLength(5);
});
