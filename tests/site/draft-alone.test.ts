import { addGymnasts, addLeague, addPlayer, putUp, roster } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, test } from './fixtures';

const LIVE = { name: 'Party of One', draft_style: 'live', draft_order: 'snake', random_draft_order: true, max_teams: 8, up_count: 2, count_score: 1 };

test.describe('before the season', () => {
    test.use({ moment: 'preseason' });

    test('a host nobody joined drafts alone, from the Draft tab to a full roster', async ({ visit, db }, info) => {
        const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, autodraft_start_at: '2027-01-05T20:00:00Z' });
        const shot = async (name: string) => process.env.SHOTS && (await page.waitForTimeout(400), await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-${name}.png` }));
        const page = await visit(`/leagues/${league.host.id}`, league.host.player);
        const top = page.getByRole('region', { name: 'Live draft' });
        await expect(top.getByText("You're the only one in this league.")).toBeVisible();
        await fitsAcross(page);
        expect(await problems(page, 'Draft tab, alone')).toEqual([]);
        await shot('1-waiting');

        // It asks first, because nobody can join during the draft.
        await top.getByRole('button', { name: 'Draft by myself' }).click();
        await expect(top.getByText(/No one can join the league while you draft/)).toBeVisible();
        await fitsAcross(page);
        await expect(page.getByText('Looking for players?')).toHaveCount(0);
        await shot('2-sure');
        await top.getByRole('button', { name: 'Wait' }).click();
        await top.getByRole('button', { name: 'Draft by myself' }).click();
        await top.getByRole('button', { name: 'Start now' }).click();
        await expect(page.getByRole('region', { name: 'On the clock' })).toBeVisible();
        expect(await problems(page, 'Live draft, alone')).toEqual([]);
        await expect(page.getByRole('list', { name: 'Upcoming turns' })).toHaveCount(0);
        await shot('3-draft');

        // Two missed turns: one pick from the site, then it waits.
        for (let i = 0; i < 2; i++) await db.query('select live_draft_autopick($1)', [league.id]);
        await expect(page.getByText('The draft paused itself while you were away. Tap Resume to keep going.')).toBeVisible();
        await fitsAcross(page);
        await shot('4-paused');
        await page.getByRole('button', { name: 'Resume' }).click();
        for (let n = 1; n < 5; n++) {
            await expect(page.getByText(`Round ${n + 1} of 5`, { exact: false })).toBeVisible();
            await page.getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).first().click();
            await page.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
        }
        await expect.poll(() => roster(db, league.host)).toHaveLength(5);
        await expect(page.getByRole('region', { name: 'On the clock' })).toHaveCount(0);
        await shot('5-done');
    });

    test('Versus and Duel say how to play alone instead', async ({ visit, db }) => {
        const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, format: 'duel', autodraft_start_at: '2027-01-05T20:00:00Z' });
        const page = await visit(`/leagues/${league.host.id}`, league.host.player);
        await expect(page.getByText(/^Duel needs at least two players/)).toBeVisible();
        await expect(page.getByRole('button', { name: 'Draft by myself' })).toHaveCount(0);
    });
});

test.describe('during the season', () => {
    test.use({ moment: 'season' });

    test('every tab works with one team', async ({ visit, db }, info) => {
        const league = await addLeague(db, await addPlayer(db, 'Hana'), { name: 'Party of One', any_reason_swaps: true });
        await addGymnasts(db, league.host, [11, 12, 13, 14, 15]);
        for (const week of [1, 2, 3]) await putUp(db, league.host, week, 'vault', [11, 12, 13]);
        const page = await visit(`/leagues/${league.host.id}/lineups`, league.host.player);
        for (const tab of ['lineups', 'leaderboard', 'trades', 'analytics', 'info']) {
            await page.goto(`/fantasy/#/leagues/${league.host.id}/${tab}`);
            await expect(page.locator('main')).toBeVisible();
            await expect(page.locator('.full-page-loader')).toHaveCount(0);
            await fitsAcross(page);
            expect(await problems(page, `${tab}, one team`)).toEqual([]);
            if (process.env.SHOTS) await page.waitForTimeout(800), await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-season-${tab}.png`, fullPage: true });
        }
        // There's nobody to compare with.
        await page.goto(`/fantasy/#/leagues/${league.host.id}/leaderboard`);
        await expect(page.getByText('39.450').first()).toBeVisible();
        await expect(page.getByText(/If teams tie|weekly win/)).toHaveCount(0);
        await page.goto(`/fantasy/#/leagues/${league.host.id}/analytics`);
        await expect(page.getByText('Your score each week.')).toBeVisible();
        await expect(page.getByText(/League avg|above average|^Place$/)).toHaveCount(0);
        await page.goto(`/fantasy/#/leagues/${league.host.id}/trades`);
        await expect(page.getByRole('button', { name: 'Add trades' }).first()).toBeVisible();
    });
});
