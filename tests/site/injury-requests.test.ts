import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'preseason' });

const shots = (page: Page, project: string) => async (n: string) => {
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${project}-early-${n}.png` });
};
const hit = (row: ReturnType<Page['locator']>) => row.locator('.tr-pick__hit').click({ position: { x: 8, y: 20 } });

/** A league that drafted here before Week 1, with one injured gymnast on My Team. */
async function team(db: any, settings = {}, status = 'long_term') {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', name: 'Injury League', manual_injury_trades: true, roster_size: 5, ...settings });
    const mine = await addTeam(db, league, await addPlayer(db, 'Player'), 'My Team');
    const ids = (await db.query(`select id::int from gymnasts where active and injury_status = 'healthy' order by id limit 4`)).rows.map((r: any) => r.id);
    // Someone from the end of the list, so tests that use the first gymnasts still find them healthy.
    const { rows: [her] } = await db.query(`update gymnasts set injury_status = $1, injury_note = 'Achilles' where id = (
        select id from gymnasts where active and injury_status = 'healthy' order by id desc offset floor(random() * 20) limit 1) returning id::int`, [status]);
    ids.unshift(her.id);
    await db.query(`select set_config('gymcord.live_draft', 'on', false)`);
    await addGymnasts(db, mine, ids);
    await db.query(`select set_config('gymcord.live_draft', '', false)`);
    await db.query(`update leagues set autodraft_completed_at = '2026-12-27T01:05:00Z' where id = $1`, [league.id]);
    return { host: league.host, mine, ids };
}

test('an injured gymnast can be replaced right after the draft, once the host says yes', async ({ visit, db }, info) => {
    const { mine, host, ids } = await team(db);
    const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
    const shot = shots(page, info.project.name);
    const dialog = page.getByRole('dialog');
    await expect(page.getByRole('heading', { name: 'Replace an injured gymnast' })).toBeVisible();
    await shot('1-trades');
    await page.getByRole('button', { name: 'Request a trade' }).click();
    const rows = dialog.locator('.tr-pick:visible');
    await hit(rows.first());
    await dialog.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(dialog.getByText('Only showing gymnasts who are hurt or have left their school’s roster.')).toBeVisible();
    await expect(rows).toHaveCount(1);
    await hit(rows.first());
    await dialog.getByLabel(/Why\?/).fill('Out for the season with an Achilles injury');
    await shot('2-drop');
    await fitsAcross(page);
    await dialog.getByRole('button', { name: 'Send to league host' }).click();
    await expect(page.locator('.tr-chip--pending')).toBeVisible();
    await shot('3-sent');

    const hosts = await visit(`/leagues/${host.id}/trades?tab=host`, host.player);
    await expect(hosts.getByText('Out for the season with an Achilles injury')).toBeVisible();
    await hosts.locator('.tq-queue').scrollIntoViewIfNeeded();
    await shots(hosts, info.project.name)('4-host');
    await hosts.locator('.tq-queue').getByRole('button', { name: 'Approve' }).click();
    await hosts.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
    await expect(hosts.getByText('Approved. Rosters are updated.')).toBeVisible();
    const { rows: left } = await db.query('select gymnast_id::int as id from roster_gymnasts where league_member_id = $1', [mine.id]);
    expect(left).toHaveLength(5);
    expect(left.map((r: any) => r.id)).not.toContain(ids[0]);
});

test('with nobody injured there’s nothing to ask for', async ({ visit, db }, info) => {
    const { mine } = await team(db, { season_ending_only: true }, 'short_term');
    const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
    await page.getByRole('radio', { name: 'Injury trades' }).or(page.getByRole('button', { name: 'Injury trades' })).or(page.getByRole('tab', { name: 'Injury trades' })).first().click();
    await expect(page.getByText(/Nobody on your team is out long term/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Request a trade' })).toHaveCount(0);
    await shots(page, info.project.name)('5-nobody');
});

test('after a draft here, the page for changing your own team is gone', async ({ visit, db }) => {
    const { mine } = await team(db);
    const page = await visit(`/leagues/${mine.id}`, mine.player);
    await expect(page.getByRole('heading', { name: 'Lineups, My Team' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Remove [A-Z]/ })).toHaveCount(0);
});
