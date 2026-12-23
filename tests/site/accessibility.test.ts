import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, test, type Moment } from './fixtures';

test('pages anyone can open', async ({ visit }) => {
    const page = await visit('/');
    const found: string[] = [];
    for (const path of ['/', '/why', '/faq', '/public/gymnasts', '/feedback', '/credits', '/updates', '/add-to-phone']) {
        await page.goto(`/fantasy/#${path}`);
        found.push(...(await problems(page, path)));
    }
    expect(found).toEqual([]);
});

for (const moment of ['preseason', 'season'] as Moment[]) {
    test.describe(moment, () => {
        test.use({ moment });
        test('league pages', async ({ visit, db }) => {
            const league = await addLeague(db, await addPlayer(db, 'Host'));
            const rival = await addTeam(db, league, await addPlayer(db, 'Rival'));
            await addGymnasts(db, league.host, [11, 12, 13, 14, 15]);
            await addGymnasts(db, rival, [21, 22, 23]);
            if (moment === 'season') for (const week of [1, 2, 3, 4]) await putUp(db, league.host, week, 'beam', [11, 12]);
            const home = `/leagues/${league.host.id}`;
            const page = await visit(home, league.host.player);
            const found: string[] = [];
            for (const path of [home, `${home}/lineups`, `${home}/trades`, `${home}/leaderboard`, `${home}/analytics`, `${home}/info`, '/gymnasts', '/join']) {
                await page.goto(`/fantasy/#${path}`);
                found.push(...(await problems(page, path)));
            }
            expect(found).toEqual([]);
        });
    });
}

test('screen readers hear which league and page is open', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'));
    const page = await visit(`/leagues/${league.host.id}/leaderboard`, league.host.player);
    await expect(page.getByRole('button', { name: league.name })).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Primary' });
    await expect(nav.locator('[aria-current="page"]')).toHaveText('Leaderboard');
    await nav.getByRole('button', { name: 'Trades' }).click();
    await expect(nav.locator('[aria-current="page"]')).toHaveText('Trades');
});

test('the keyboard opens a gymnast from the stats table', async ({ visit }) => {
    const page = await visit('/public/gymnasts');
    const name = page.getByRole('button', { name: /^View performance detail/ }).first();
    await name.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(1);
});
