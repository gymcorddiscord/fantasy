import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, popupsClosed, seeTips, test } from './fixtures';

test.use({ moment: 'preseason' });

const tip = (page: Page) => page.locator('.tour__card');
const seen = async (db: any, who: { id: string }): Promise<string[]> => (await db.query('select seen_tips from profiles where id = $1', [who.id])).rows[0].seen_tips;
const picture = (page: Page, name: string, info: { project: { name: string } }) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-${name}.png` });

/** Opens the page again with only these tips behind them. */
async function open(page: Page, db: any, who: { id: string }, tips: string[]) {
    await seeTips(db, who, tips);
    await page.reload();
}

test('a new host is shown League settings once, and the switchers wait for the next visit', async ({ visit, db }, info) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    await open(page, db, host, []);
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await wizard.getByLabel('League name').fill('Chalk Club');
    await wizard.getByLabel('Team name').fill('Host Hawks');
    await wizard.getByRole('button', { name: 'Blue' }).click();
    await wizard.getByRole('button', { name: 'White' }).click();
    for (let i = 0; i < 3; i++) await wizard.getByRole('button', { name: /^Next/ }).click();
    await wizard.getByText('Autodraft', { exact: true }).first().click();
    await wizard.getByRole('button', { name: /^Next/ }).click();
    await wizard.getByRole('button', { name: /^Create/ }).click();
    await expect(page.getByRole('heading', { name: 'Chalk Club is ready' })).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(tip(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Go to my draft list' }).click();

    await expect(tip(page)).toContainText('league settings');
    await expect(page.getByRole('menuitem', { name: 'League settings', includeHidden: true })).toBeVisible();
    await page.waitForTimeout(400);
    await fitsAcross(page);
    await picture(page, 'host', info);
    await tip(page).getByRole('button', { name: 'Got it' }).click();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await page.waitForTimeout(1500);
    await expect(tip(page)).toHaveCount(0);
    await expect.poll(() => seen(db, host)).toContain('host-settings');

    await popupsClosed(page);
    // There are no weeks to pick from before the draft, and a new league says so right away.
    await page.reload();
    await page.waitForTimeout(2000);
    await expect(tip(page)).toHaveCount(0);
    await db.query('update leagues set autodraft_completed_at = now() where commissioner_id = $1', [host.id]);
    await page.reload();
    await expect(tip(page)).toContainText('Share your team on Discord');
    await tip(page).getByRole('button', { name: 'Got it' }).click();
    await popupsClosed(page);
    await page.reload();
    await expect(tip(page)).toContainText('Switch leagues');
});

test('the lit League settings opens it', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'previously_drafted' });
    const page = await visit(`/leagues/${league.host.id}/info`, league.host.player);
    await page.evaluate((id) => localStorage.setItem(`gymcord-fre-switchers-pending:${id}`, '1'), league.host.player.id);
    await open(page, db, league.host.player, ['share-team']);
    await expect(tip(page)).toBeVisible();
    await page.locator('.tour__target').click();
    await expect(page.getByRole('dialog', { name: 'League settings' })).toBeVisible();
});

test('after an autodraft, each player is shown the picture of their team once', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5, up_count: 3, count_score: 2, draft_style: 'autodraft', autodraft_start_at: '2026-12-27T17:00:00Z', autodraft_completed_at: '2026-12-27T17:00:00Z' });
    const team = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Vault Assault');
    await addGymnasts(db, league.host, [11, 12, 13, 17, 18]);
    await addGymnasts(db, team, [14, 15, 16, 19, 20]);
    const page = await visit(`/leagues/${team.id}/lineups`, team.player);
    const phone = info.project.name === 'phone';
    if (phone) await page.addInitScript(() => (navigator.canShare = () => true));
    await open(page, db, team.player, ['lineup-menus']);
    await expect(tip(page)).toContainText('Share your team on Discord');
    await page.waitForTimeout(400);
    await fitsAcross(page);
    await picture(page, 'share-menu', info);
    await page.locator('.tour__target').click();
    const share = page.getByRole('dialog', { name: 'Share team stats' });
    await expect(share.getByRole('img', { name: /^Vault Assault/ })).toBeVisible();
    await expect(share.getByRole('button', { name: phone ? 'Share or save' : 'Copy picture' })).toBeVisible();
    await picture(page, 'share-dialog', info);
    await expect.poll(() => seen(db, team.player)).toContain('share-team');
    await page.keyboard.press('Escape');
    await popupsClosed(page);
    await page.reload();
    await expect(page.getByRole('region', { name: 'Your team is drafted' })).toBeVisible();
    await page.waitForTimeout(2000);
    await expect(tip(page)).toHaveCount(0);
});

test('a finished live draft points at Share after the confetti', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { roster_size: 5, up_count: 2, count_score: 1, draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2026-12-28T17:00:00Z' });
    const jo = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Vault Assault');
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    await seeTips(db, league.host.player, ['live-draft-guide', 'switcher-tour']);
    if (info.project.name === 'phone') await page.addInitScript(() => (navigator.canShare = () => true));
    await visit(`/leagues/${jo.id}/draft`, jo.player);
    await page.reload();
    await page.getByRole('button', { name: 'Start draft' }).click();
    await db.query('insert into live_draft_seats (league_member_id, autopick) select id, true from league_members where league_id = $1 on conflict (league_member_id) do update set autopick = true', [league.id]);
    await expect
        .poll(async () => {
            await db.query(`update live_drafts set auto_at = now() where league_id = $1 and phase = 'live'`, [league.id]);
            // The open pages ask for the same pick. Whoever is late is told so, and this tries again.
            await db.query('select live_draft_autopick($1)', [league.id]).catch(() => {});
            return (await db.query('select phase from live_drafts where league_id = $1', [league.id])).rows[0]?.phase;
        }, { timeout: 25_000 })
        .toBe('done');
    await expect(page.getByRole('heading', { name: 'Draft finished' })).toBeVisible();
    await expect(tip(page)).toHaveCount(0);
    await expect(tip(page)).toContainText('Discord');
    await page.waitForTimeout(400);
    await picture(page, 'share-draft', info);
    // The keyboard stays on the card.
    for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
    await expect(tip(page).getByRole('button', { name: 'Got it' })).toBeFocused();
    await page.locator('.tour__target').click();
    await expect(page.getByRole('dialog', { name: 'Share team stats' })).toBeVisible();
});
