import type { Page } from '@playwright/test';
import type pg from 'pg';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, seeTipsAgain, test } from './fixtures';

test.use({ moment: 'preseason' });

const room = (page: Page) => page.getByRole('region', { name: 'On the clock' });
const waiting = (page: Page) => page.getByRole('region', { name: 'Live draft' });

/** A live draft league with two players. Not started yet. */
async function liveLeague(db: pg.Client) {
    const { rows } = await db.query("select now() + interval '5 minutes' as at");
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { name: 'Tuesday Tumblers', draft_style: 'live', draft_order: 'snake', max_teams: 8, up_count: 2, count_score: 1, autodraft_start_at: rows[0].at });
    return { league, jo: await addTeam(db, league, await addPlayer(db, 'Jo')) };
}

async function start(host: Page) {
    await host.getByRole('button', { name: 'Start draft' }).click();
    await host.getByRole('button', { name: 'Start now' }).click();
    await expect(room(host)).toBeVisible();
}

/** Notes if the page for waiting shows, even for a moment. */
const watchForWaiting = (page: Page) =>
    page.evaluate(() => {
        const look = () => document.querySelector('.dw-hero, .dw-guide') && ((window as any).sawWaiting = true);
        new MutationObserver(look).observe(document.body, { childList: true, subtree: true });
    });
const sawWaiting = (page: Page) => page.evaluate(() => Boolean((window as any).sawWaiting));

test('during the draft, the Draft tab goes straight to the draft room, and Back leaves it', async ({ visit, db }, info) => {
    const { league, jo } = await liveLeague(db);
    const page = await visit(`/leagues/${jo.id}/info`, jo.player);
    // Someone who has never seen the live draft guide doesn't get it on the way.
    await seeTipsAgain(page, db, jo.player, ['draft-deadline:2027', 'host-news:2026-12', 'switcher-tour']);
    await expect(page.getByRole('heading', { name: 'Tuesday Tumblers' })).toBeVisible();
    await start(await visit(`/leagues/${league.host.id}`, league.host.player));

    await watchForWaiting(page);
    const tab = page.getByRole('button', { name: 'Draft', exact: true }).or(page.getByRole('tab', { name: 'Draft', exact: true })).first();
    await tab.click();
    await expect(room(page)).toBeVisible();
    expect(await sawWaiting(page)).toBe(false);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/leagues/${jo.id}/info$`));
    await expect(page.getByRole('heading', { name: 'Tuesday Tumblers' })).toBeVisible();

    // And in again. The link at the top of the room leaves it too.
    await tab.click();
    await expect(room(page)).toBeVisible();
    await page.getByRole('link', { name: '‹ Tuesday Tumblers' }).click();
    await expect(page.getByRole('heading', { name: 'Tuesday Tumblers' })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/leagues/${jo.id}/info$`));
    await fitsAcross(page);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-out.png` });
});

test('someone waiting when the draft starts can leave with Back too', async ({ visit, db }) => {
    const { league, jo } = await liveLeague(db);
    const page = await visit(`/leagues/${jo.id}/info`, jo.player);
    await page.getByRole('button', { name: 'Draft', exact: true }).or(page.getByRole('tab', { name: 'Draft', exact: true })).first().click();
    await expect(waiting(page)).toBeVisible();
    await start(await visit(`/leagues/${league.host.id}`, league.host.player));
    await expect(room(page)).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/leagues/${jo.id}/info$`));
    await page.waitForTimeout(1500);
    await expect(page).toHaveURL(new RegExp(`/leagues/${jo.id}/info$`));
});

test('if the draft can\u2019t be checked, the Draft tab still opens', async ({ visit, db }) => {
    const { jo } = await liveLeague(db);
    const page = await visit(`/leagues/${jo.id}/info`, jo.player);
    // The first check never gets an answer.
    let asked = 0;
    await page.route('**/rpc/live_draft_sync', (route) => (asked++ === 0 ? undefined : route.continue()));
    await page.getByRole('button', { name: 'Draft', exact: true }).or(page.getByRole('tab', { name: 'Draft', exact: true })).first().click();
    await expect(waiting(page)).toBeVisible();
});

test('an admin who plays in a league they don\u2019t host sees the Draft tab like any player', async ({ visit, db }, info) => {
    const { league, jo } = await liveLeague(db);
    const admin = await addPlayer(db, 'Admin', { admin: true });
    const theirs = await addTeam(db, league, admin);
    const rules = (page: Page) => page.locator('.lw-rules');

    const page = await visit(`/leagues/${theirs.id}`, admin);
    const player = await visit(`/leagues/${jo.id}`, jo.player);
    for (const p of [page, player]) {
        await expect(rules(p)).toBeVisible();
        await expect(rules(p).getByText('Set it myself')).toHaveCount(0);
        await expect(p.getByRole('button', { name: 'Start draft' })).toHaveCount(0);
    }
    expect(await rules(page).innerText()).toBe(await rules(player).innerText());
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-admin.png`, fullPage: true });

    // The host still has them.
    const host = await visit(`/leagues/${league.host.id}`, league.host.player);
    await expect(host.getByRole('button', { name: 'Start draft' })).toBeVisible();
    await expect(rules(host).getByText('Set it myself')).toBeVisible();
});
