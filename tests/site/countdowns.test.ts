import type { Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, test } from './fixtures';

test.use({ moment: 'preseason' });

const dbTime = async (db: any) => Number((await db.query('select extract(epoch from clock_timestamp()) * 1000 as t')).rows[0].t);
const from = async (db: any, minutes: number) => new Date((await dbTime(db)) + minutes * 60_000).toISOString();
/** Opens the page again on a device whose clock is this far off the database's, and can be moved along. */
async function withClock(page: Page, db: any, offBy = 0) {
    // The test copy is a few days ahead, so keep the login from looking expired there.
    await page.evaluate(() => {
        const key = 'sb-localhost-auth-token';
        const login = JSON.parse(localStorage.getItem(key)!);
        localStorage.setItem(key, JSON.stringify({ ...login, expires_at: login.expires_at + 30 * 86400 }));
    });
    await page.clock.install({ time: (await dbTime(db)) + offBy });
    await page.reload();
}
/** "1h 39m" or "38m" as minutes. */
const minutes = (text: string) => Number(text.match(/(\d+)h/)?.[1] ?? 0) * 60 + Number(text.match(/(\d+)m/)?.[1] ?? 0);

test('the autodraft countdown keeps time while the page stays open', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'autodraft', autodraft_start_at: await from(db, 100) });
    const jo = await addTeam(db, league, await addPlayer(db, 'Jo'));
    const page = await visit(`/leagues/${jo.id}`, jo.player);
    await withClock(page, db);
    const left = page.locator('.ad-countdown strong');
    await expect(left).toHaveText(/^1h (39|40)m$/);
    const before = minutes(await left.innerText());
    // Half a minute at a time, like the page's own timers.
    for (let i = 0; i < 40; i++) await page.clock.runFor(30_000);
    const gone = before - minutes(await left.innerText());
    expect(gone, 'minutes gone after 20 minutes').toBeGreaterThanOrEqual(19);
    expect(gone, 'minutes gone after 20 minutes').toBeLessThanOrEqual(21);
});

test('the time left on an invite link keeps time too', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'autodraft', max_teams: 8, autodraft_start_at: await from(db, 50) });
    const page = await visit(`/join/${league.join_code}`, await addPlayer(db, 'Jo'));
    await withClock(page, db);
    await expect(page.getByText(/in\s(49|50)\sminutes/)).toBeVisible();
    for (let i = 0; i < 40; i++) await page.clock.runFor(30_000);
    await expect(page.getByText(/in\s(29|30)\sminutes/)).toBeVisible();
});

test('an open Draft tab follows when the league host moves the autodraft', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'autodraft', autodraft_start_at: await from(db, 100) });
    const jo = await addTeam(db, league, await addPlayer(db, 'Jo'));
    const page = await visit(`/leagues/${jo.id}`, jo.player);
    await withClock(page, db);
    const left = page.locator('.ad-countdown strong');
    await expect(left).toHaveText(/^1h (39|40)m$/);
    await db.query('update leagues set autodraft_start_at = $2 where id = $1', [league.id, await from(db, 300)]);
    await page.clock.runFor(61_000);
    await expect(left).toHaveText(/^4h 5\dm$/);
});

for (const offBy of [45_000, -10 * 60_000])
    test(`the countdown and the pick clock are right on a phone whose clock is ${offBy / 1000} seconds off`, async ({ visit, db }) => {
        const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'live', draft_order: 'snake', random_draft_order: false, max_teams: 8, up_count: 2, count_score: 1, autodraft_start_at: await from(db, 20) });
        const jo = await addTeam(db, league, await addPlayer(db, 'Jo'));
        const host = await visit(`/leagues/${league.host.id}`, league.host.player);
        const page = await visit(`/leagues/${jo.id}`, jo.player);
        await withClock(page, db, offBy);
        const seconds = (text: string) => text.split(':').reduce((sum, n) => sum * 60 + Number(n), 0);
        const timer = page.getByRole('timer').first();
        const start = Date.parse((await db.query('select autodraft_start_at as t from leagues where id = $1', [league.id])).rows[0].t);
        // The database's clock is the one that counts.
        const off = async (end: number) => Math.abs(seconds((await timer.innerText()).trim()) - (end - (await dbTime(db))) / 1000);
        await expect(timer).toHaveText(/^\d+:\d\d/);
        await expect.poll(() => off(start), { message: 'seconds off before the draft' }).toBeLessThan(4);

        await host.getByRole('button', { name: 'Start draft' }).click();
        await host.getByRole('button', { name: 'Start now' }).click();
        await expect(page.getByRole('region', { name: 'On the clock' })).toBeVisible({ timeout: 15_000 });
        const ends = Date.parse((await db.query('select auto_at as t from live_drafts where league_id = $1', [league.id])).rows[0].t);
        await expect.poll(() => off(ends), { message: 'seconds off on the pick clock' }).toBeLessThan(4);
    });
