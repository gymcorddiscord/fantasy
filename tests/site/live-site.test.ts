import { addGymnasts, addLeague, addPlayer } from '../lib/world.mjs';
import { expect, test } from './fixtures';

/** The live site is built from the same code, so check that nothing meant for testing shows there. */
test('the live site has no test banner, test dates or sample wording', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'));
    await addGymnasts(db, league.host, [11, 12, 13]);
    const page = await visit('/', league.host.player);
    for (const path of ['/', '/join', '/gymnasts', '/updates', '/credits', '', '/lineups', '/trades', '/leaderboard', '/info'].map((p, i) => (i < 5 ? p : `/leagues/${league.host.id}${p}`))) {
        await page.goto(`/fantasy/#${path}`);
        await page.waitForLoadState('networkidle');
        await expect(page.locator('main').first(), path).toContainText(/\w{3}/);
        await expect(page.locator('.test-site-banner')).toHaveCount(0);
        expect(await page.locator('body').innerText(), path).not.toMatch(/test site|test date|time travel|sample score/i);
    }
});

test('the live site opens for a member, and stats open for everyone', async ({ visit, db }) => {
    await expect((await visit('/', await addPlayer(db, 'Member'))).getByRole('heading', { name: 'Join a league' })).toBeVisible();
    await expect((await visit('/public/gymnasts')).getByRole('button', { name: /^View performance detail/ }).first()).toBeVisible();
});
