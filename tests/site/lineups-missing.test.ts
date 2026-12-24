import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, test } from './fixtures';

/** The pages under test are 3 days before the lock, when the database says nothing. This is its answer a day later. */
const answer = (page: Page, ids: number[]) => page.route('**/rpc/teams_without_lineup', (r) => r.fulfill({ json: ids }));

async function league(db: any, settings = {}) {
    const l = await addLeague(db, await addPlayer(db, 'Host'), settings);
    const rival = await addTeam(db, l, await addPlayer(db, 'Rival'), 'Tens Across the Whole Board!');
    await addGymnasts(db, l.host, [11, 12]);
    await addGymnasts(db, rival, [21, 22]);
    return { l, rival };
}

for (const moment of ['preseason', 'season'] as const) {
    test.describe(moment, () => {
        test.use({ moment });
        const week = moment === 'season' ? 4 : 1;

        test('the Leaderboard marks who still needs a lineup', async ({ visit, db, isMobile }) => {
            const { l, rival } = await league(db);
            const page = await visit(`/leagues/${l.host.id}/leaderboard`, l.host.player);
            await expect(page.getByText('Tens Across the Whole Board!')).toBeVisible();
            await expect(page.locator('.lb-missing, .lb-nolineup'), 'nothing 3 days ahead').toHaveCount(0);

            await answer(page, [rival.id]);
            await page.reload();
            await expect(page.getByText(`1 team still needs a Week ${week} lineup by Fri 9 AM.`)).toBeVisible();
            const mark = page.getByRole('img', { name: `This player hasn’t set their Week ${week} lineup yet` });
            await expect(mark).toHaveCount(1);
            await fitsAcross(page);
            expect(await problems(page, 'leaderboard')).toEqual([]);
            if (isMobile) return;
            await mark.hover();
            const tip = page.getByRole('tooltip');
            await expect(tip).toHaveText(`This player hasn’t set their Week ${week} lineup yet`);
            expect(await tip.evaluate((e) => e.scrollWidth <= e.clientWidth), 'the words stay inside the box').toBe(true);
        });

        test('yours comes with a link to set it', async ({ visit, db }) => {
            const { l, rival } = await league(db);
            const page = await visit(`/leagues/${rival.id}/leaderboard`, rival.player);
            await answer(page, [rival.id, l.host.id]);
            await page.reload();
            await expect(page.getByText(`You and 1 other still need a Week ${week} lineup by Fri 9 AM.`)).toBeVisible();
            await expect(page.getByRole('img', { name: `You haven’t set your Week ${week} lineup yet` })).toBeVisible();
            await page.getByRole('link', { name: 'Set yours' }).click();
            await expect(page).toHaveURL(new RegExp(`leagues/${rival.id}/lineups/${week}$`));
        });
    });
}

for (const format of ['versus', 'duel'] as const) {
    test(`${format}: the sides and pairs are marked too`, async ({ visit, db }) => {
        const { l, rival } = await league(db, format === 'versus' ? { format, side_names: ['Sun', 'Moon'] } : { format });
        await db.query(`select set_config('gymcord.groups', 'on', false)`);
        await db.query('update league_members set group_no = 1 where id = $1', [l.host.id]);
        await db.query('update league_members set group_no = $2 where id = $1', [rival.id, format === 'versus' ? 2 : 1]);
        await db.query(`select set_config('gymcord.groups', '', false)`);
        const page = await visit(`/leagues/${l.host.id}/leaderboard`, l.host.player);
        await answer(page, [rival.id]);
        await page.reload();
        await expect(page.locator(format === 'versus' ? '.gr-side' : '.gr-pair').getByRole('img', { name: /hasn’t set their Week 4 lineup/ })).toHaveCount(1);
        await fitsAcross(page);
    });
}
