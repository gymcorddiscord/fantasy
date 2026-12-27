import type { Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, test } from './fixtures';

test.use({ moment: 'preseason' });

const LIVE = { draft_style: 'live', draft_order: 'snake', random_draft_order: false, up_count: 2, count_score: 1 };
/** The test copy's own clock, this many seconds from now. */
const from = async (db: any, seconds: number) => new Date(Number((await db.query('select extract(epoch from now()) * 1000 as t')).rows[0].t) + seconds * 1000).toISOString();

/** Reloads the page and notes when each sound is due and which ones were called off. */
async function listen(page: Page, muted = false) {
    await page.addInitScript((off) => {
        if (off) localStorage.setItem('gymcord-draft-sound', 'off');
        const w = window as any;
        w.dings = [];
        const { start, stop } = AudioBufferSourceNode.prototype;
        AudioBufferSourceNode.prototype.start = function (at = 0) {
            w.dings.push({ source: this, due: Date.now() + Math.max(0, at - this.context.currentTime) * 1000, off: false });
            return start.call(this, at);
        };
        AudioBufferSourceNode.prototype.stop = function () {
            for (const d of w.dings) if (d.source === this) d.off = true;
            return stop.call(this);
        };
    }, muted);
    await page.reload();
    await expect(page.getByRole('timer')).toBeVisible();
    // Browsers allow sound after the first tap.
    await page.getByRole('timer').click();
}
/** How many sounds have played by now. */
const heard = (page: Page) => page.evaluate(() => (window as any).dings.filter((d: any) => !d.off && d.due <= Date.now()).length);
const waiting = (page: Page) => page.evaluate(() => (window as any).dings.filter((d: any) => !d.off && d.due > Date.now()).length);

test('the league host hears a ding when the countdown ends, once, and nobody else does', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), LIVE);
    const jo = await addTeam(db, league, await addPlayer(db, 'Jo'));
    await db.query('update leagues set autodraft_start_at = $2 where id = $1', [league.id, await from(db, 25)]);
    const host = await visit(`/leagues/${league.host.id}`, league.host.player);
    const player = await visit(`/leagues/${jo.id}`, jo.player);
    await listen(host);
    await listen(player);
    await expect.poll(() => waiting(host)).toBe(1);
    expect(await heard(host)).toBe(0);
    await expect(host.getByRole('timer')).toHaveText("It's time", { timeout: 40_000 });
    await expect.poll(() => heard(host)).toBe(1);
    await host.waitForTimeout(2500);
    expect(await heard(host)).toBe(1);
    expect(await heard(player)).toBe(0);
    expect(await waiting(player)).toBe(0);

    // Opening the page after the time has passed stays quiet.
    await host.reload();
    await expect(host.getByRole('timer')).toHaveText("It's time");
    await host.getByRole('timer').click();
    await host.waitForTimeout(1000);
    expect(await heard(host)).toBe(0);
});

test('no ding for a host who muted the draft sound, or when the time moves', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), LIVE);
    await addTeam(db, league, await addPlayer(db, 'Jo'));
    await db.query('update leagues set autodraft_start_at = $2 where id = $1', [league.id, await from(db, 60)]);
    const muted = await visit(`/leagues/${league.host.id}`, league.host.player);
    const moved = await visit(`/leagues/${league.host.id}`, league.host.player);
    await listen(muted, true);
    await listen(moved);
    await expect.poll(() => waiting(moved)).toBe(1);
    expect(await waiting(muted)).toBe(0);
    await db.query('update leagues set autodraft_start_at = $2 where id = $1', [league.id, await from(db, 3600)]);
    await expect.poll(() => waiting(moved), { timeout: 20_000 }).toBe(0);
    expect(await heard(moved)).toBe(0);
});
