import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
import { expect, fitsAcross, test, type Moment } from './fixtures';

/** Every page opens without an error, shows its content and fits the screen. */
const PAGES = ['', '/lineups', '/trades', '/leaderboard', '/analytics', '/info'];

for (const moment of ['preseason', 'season'] as Moment[]) {
    test.describe(moment, () => {
        test.use({ moment });
        test('every league page', async ({ visit, db }) => {
            const league = await addLeague(db, await addPlayer(db, 'Host'));
            const rival = await addTeam(db, league, await addPlayer(db, 'Rival'));
            await addGymnasts(db, league.host, [11, 12, 13, 14, 15]);
            await addGymnasts(db, rival, [21, 22, 23]);
            if (moment === 'season') for (const week of [1, 2, 3, 4]) await putUp(db, league.host, week, 'beam', [11, 12]);
            const page = await visit(`/leagues/${league.host.id}`, league.host.player);
            for (const path of PAGES) {
                await page.goto(`/fantasy/#/leagues/${league.host.id}${path}`);
                await page.waitForLoadState('networkidle');
                await expect(page.locator('main').first(), path).toContainText(/\w{3}/);
                await fitsAcross(page);
            }
        });
    });
}

test('every page that isn’t in a league', async ({ visit, db }) => {
    const page = await visit('/join', await addPlayer(db, 'Reader', { admin: true }));
    for (const path of ['/join', '/gymnasts', '/why', '/updates', '/credits', '/add-to-phone', '/admin']) {
        await page.goto(`/fantasy/#${path}`);
        await page.waitForLoadState('networkidle');
        await expect(page.locator('main').first(), path).toContainText(/\w{3}/);
        await fitsAcross(page);
    }
});

test('Why Gymcord Fantasy? opens logged out', async ({ visit }) => {
    const page = await visit('/why');
    await expect(page.getByRole('heading', { level: 1, name: 'Why Gymcord Fantasy?' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Log in with Discord' })).toBeVisible();
    // Versus leagues aren't built yet, so they stay under Coming soon.
    await expect(page.locator('section', { has: page.getByRole('heading', { name: 'Coming soon' }) })).toContainText('Versus');
    await fitsAcross(page);
});
