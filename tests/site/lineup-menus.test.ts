import { addGymnasts, addLeague, addPlayer } from '../lib/world.mjs';
import { expect, test } from './fixtures';

test.use({ moment: 'season' });

test('Every choice in the Lineups menus has an icon, and the menus fit narrow phones', async ({ visit, db, isMobile }) => {
    const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 7, up_count: 3, count_score: 2 });
    await addGymnasts(db, host, [0, 1, 2, 3, 4, 5, 6].map((i) => (isMobile ? 231 : 241) + i));
    const page = await visit(`/leagues/${host.id}/lineups`, host.player);
    if (isMobile) await page.setViewportSize({ width: 320, height: 640 });
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    const everyChoiceHasAnIcon = async (choices: ReturnType<typeof page.locator>, count: number) => {
        await expect(choices).toHaveCount(count);
        await expect(choices.filter({ has: page.locator('svg') })).toHaveCount(count);
        for (const box of await choices.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()))) {
            expect(box.left).toBeGreaterThanOrEqual(0);
            expect(box.right).toBeLessThanOrEqual(page.viewportSize()!.width);
        }
        expect(await fits()).toBe(true);
    };

    await page.getByRole('button', { name: 'Lineup options' }).click();
    await everyChoiceHasAnIcon(page.getByRole('menuitem'), 7);
    await expect(page.getByRole('menuitem').last()).toHaveText('Share team stats');
    await page.keyboard.press('Escape');

    const dropdown = page.locator('.lu-toolbar .gds-dropdown__trigger');
    await dropdown.click();
    await everyChoiceHasAnIcon(page.getByRole('option'), 7);
    await expect(page.getByRole('option').last()).toHaveText('My order');
    expect((await page.getByRole('option').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '))).toEqual(['Average', 'NQS (last season)', 'Median', 'Season high', 'Home average', 'Away average', 'My order']);
    await page.locator('.lu-toolbar').getByRole('button', { name: 'More', exact: true }).click();
    await everyChoiceHasAnIcon(page.getByRole('option'), 8);
    expect((await page.getByRole('option').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '))).toEqual(['Most recent', 'Last 3 meets', 'Level 10 high FR only', 'Hit rate %', 'Meets competed %', '9.95+ scores', '9.9+ scores', 'Rank on team']);
    await page.getByRole('button', { name: 'More, back to the first scores' }).click();
    // The longest choice still leaves room for the buttons beside it.
    await page.getByRole('option', { name: 'NQS (last season)' }).click();
    await expect(dropdown.locator('svg')).toHaveCount(2);
    expect(await fits()).toBe(true);
    const [left, right] = [await dropdown.boundingBox(), await page.getByRole('button', { name: 'Lineup options' }).boundingBox()];
    expect(left!.y).toBe(right!.y);

    // A locked week sorts instead.
    await page.goto(`/fantasy/#/leagues/${host.id}/lineups/3`);
    await expect(page.locator('.lu-ribbon__score')).toBeVisible();
    await dropdown.click();
    await everyChoiceHasAnIcon(page.getByRole('option'), isMobile ? 4 : 7);
});
