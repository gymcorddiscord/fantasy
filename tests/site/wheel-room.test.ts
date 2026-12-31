import type { Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, minutesAhead, test } from './fixtures';

test.use({ moment: 'preseason' });

const SLOW = { draft_style: 'live', slow_draft: true, slow_seconds: 43200, draft_order: 'fixed', random_draft_order: false, roster_size: 20, up_count: 12, count_score: 5 };
const header = (page: Page) => page.locator('.gds-app-header');

async function open(visit: any, db: any, set: object): Promise<{ page: Page; jo: Page }> {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...SLOW, ...set, autodraft_start_at: await minutesAhead(db, 30) });
    const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    const page: Page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    await expect(header(page)).toBeVisible();
    await page.getByRole('button', { name: 'Start early' }).click();
    await page.getByRole('button', { name: 'Start now' }).click();
    await expect(page.locator('.ld--room')).toBeVisible();
    return { page, jo: await visit(`/leagues/${other.id}/draft`, other.player) };
}

test('on phones the wheel and its button are on the screen without scrolling, and the site header is gone', async ({ visit, db }, info) => {
    test.setTimeout(90_000);
    const phone = info.project.name === 'phone';
    const { page, jo } = await open(visit, db, { draft_wheel: 'gymnast' });
    const spin = page.locator('.sw__spin');
    await spin.click();
    await expect(page.locator('.sw')).toHaveAttribute('data-state', 'landed', { timeout: 20_000 });
    // Jo's page asks for news slowly, so it's opened again for her turn.
    await jo.reload();
    await jo.locator('.sw__spin').click({ timeout: 20_000 });
    await expect(jo.locator('.sw')).toHaveAttribute('data-state', 'landed', { timeout: 20_000 });
    await page.reload();
    await expect(spin).toHaveText('Hold to spin', { timeout: 20_000 });
    if (!phone) return expect(header(page)).toBeVisible();
    await expect(header(page)).toBeHidden();
    // With the count for each event above the wheel, which comes with the first gymnast.
    await expect(page.locator('.ld-mine')).toBeVisible();
    for (const [width, height] of [[360, 640], [360, 560], [320, 568]]) {
        await page.setViewportSize({ width, height });
        await page.evaluate(() => window.scrollTo(0, 0));
        await expect(spin).toBeInViewport({ ratio: 1 });
        // This has the test site's banner above it, which players don't have.
        if (height >= 640) await expect(page.locator('.sw__less')).toBeInViewport({ ratio: 0.2 });
        // The arrow is level with the middle of the button.
        await expect(async () => {
            const [box, at] = [(await page.locator('.sw canvas').boundingBox())!, (await spin.boundingBox())!];
            expect(Math.abs(box.y + box.height / 2 - at.y - at.height / 2)).toBeLessThan(3);
        }).toPass({ timeout: 3000 });
        await fitsAcross(page);
    }
    expect(await problems(page, 'Wheel room')).toEqual([]);
    // The league's name is the way out, and the header is back there.
    await page.locator('.ld-back').click();
    await expect(page).toHaveURL(/\/info/);
    await expect(header(page).first()).toBeVisible();
});

test('a draft without a wheel keeps the site header', async ({ visit, db }) => {
    const { page } = await open(visit, db, {});
    await expect(header(page)).toBeVisible();
});
