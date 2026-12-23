import { readFileSync } from 'node:fs';
import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
import { expect, test } from './fixtures';

test.use({ moment: 'season' });
test.beforeEach(({ isMobile }) => test.skip(!isMobile, 'phones only'));

/** Every address in the app, so a new page is opened here without anyone adding it. What sits under a scroll bar is reported by scrollbar.ts. */
const ROUTES = [...new Set([...readFileSync(new URL('../../frontend/src/App.tsx', import.meta.url), 'utf8').matchAll(/\bpath="(\/[^"]*)"/g)].map((m) => m[1]))];

test('nothing on any page sits under a phone’s scroll bar', async ({ visit, db }) => {
    test.slow();
    const host = await addPlayer(db, 'Host', { admin: true });
    const league = await addLeague(db, host);
    await addTeam(db, league, await addPlayer(db, 'Rival'), 'Supercalifragilisticexpialidoc');
    const other = await addLeague(db, await addPlayer(db, 'Other'));
    await addGymnasts(db, league.host, [11, 12, 13, 14, 15]);
    for (const week of [1, 2, 3, 4]) await putUp(db, league.host, week, 'beam', [11, 12]);
    const fill: Record<string, string> = { membershipId: league.host.id, leagueId: league.id, code: other.join_code, week: '3' };
    expect(ROUTES.length).toBeGreaterThan(15);
    const paths = ROUTES.map((route) =>
        route.replace(/:(\w+)/g, (_, name) => {
            expect(fill[name], `${route} needs a value for :${name} here`).toBeTruthy();
            return String(fill[name]);
        })
    );
    // One browser for each width, side by side.
    const pages = await Promise.all([320, 390, 430].map(async (width) => {
        const page = await visit('/faq', host);
        await page.setViewportSize({ width, height: 700 });
        return page;
    }));
    await Promise.all(pages.map(async (page) => {
        for (const path of paths) {
            await page.goto(`/fantasy/#${path}`);
            await page.waitForLoadState('networkidle');
            await page.waitForTimeout(650); // long enough to be looked at twice
        }
    }));
});

test('the account button stays off the edge when the week is locked', async ({ visit, db }) => {
    const mine = (await addLeague(db, await addPlayer(db, 'Host'))).host;
    const page = await visit(`/leagues/${mine.id}/leaderboard`, mine.player);
    for (const width of [320, 390, 421, 430, 480]) {
        await page.setViewportSize({ width, height: 700 });
        // The longest thing the week can say.
        await page.locator('.week-pill .gds-week-switcher__status').evaluateAll((all) => all.forEach((e) => (e.textContent = 'UPCOMING')));
        await expect.poll(() => page.getByRole('button', { name: 'Account' }).evaluate((e) => innerWidth - e.getBoundingClientRect().right), `at ${width}`).toBeGreaterThanOrEqual(8);
    }
});
