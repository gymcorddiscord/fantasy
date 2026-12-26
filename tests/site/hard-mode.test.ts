import type { Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'preseason' });

const SHOTS = process.env.SHOTS;
const NOTE = 'Hard mode is on, so stats are hidden until the draft ends.';
/** Every average and total in the made-up data has a decimal point, and so do club highs. */
const noScores = async (page: Page) => expect(await page.locator('body').innerText()).not.toMatch(/(?<![\d.])\d{1,2}\.\d{2,3}\b|\bAVG\b|Gymcord list/);

test('a host turns it on while creating a league, only for drafts on the site', async ({ visit, db }, info) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await wizard.getByLabel('League name').fill('Film Room');
    await wizard.getByLabel('Team name').fill('Host Hawks');
    await wizard.getByRole('button', { name: 'Blue' }).click();
    await wizard.getByRole('button', { name: 'White' }).click();
    const next = wizard.getByRole('button', { name: /^Next/ });
    for (let i = 0; i < 3; i++) await next.click();
    const box = wizard.getByRole('checkbox', { name: /^Hard mode/ });
    await expect(box).not.toBeChecked();
    await wizard.getByRole('button', { name: /^We draft ourselves/ }).click();
    await expect(box).toHaveCount(0);
    await wizard.getByRole('button', { name: /^Live draft/ }).click();
    await box.check();
    if (SHOTS) await page.locator('.gds-dialog__body').evaluate((e) => e.scrollTo(0, 9999));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-1-create.png` });
    await fitsAcross(page);
    await next.click();
    await wizard.getByRole('button', { name: /^Create/ }).click();
    await expect(page.getByRole('heading', { name: 'Film Room is ready' })).toBeVisible();
    expect((await db.query('select hard_mode from leagues where commissioner_id = $1', [host.id])).rows).toEqual([{ hard_mode: true }]);
});

test('an autodraft league hides stats from everyone until it has run', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z', hard_mode: true });
    const team = await addTeam(db, league, await addPlayer(db, 'Player'));
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) select $1, id, id from generate_series(1, 6) id', [team.id]);
    // The host is treated the same.
    const host = await visit(`/leagues/${league.host.id}`, league.host.player);
    await expect(host.getByText(NOTE)).toBeVisible();
    await expect(host.getByText('Each turn you\'ll get a random healthy gymnast.')).toBeVisible();
    await noScores(host);

    const page = await visit(`/leagues/${team.id}`, team.player);
    await expect(page.getByText(NOTE)).toBeVisible();
    await expect(page.locator('.dls__list li')).toHaveCount(6);
    await noScores(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-2-draft-tab.png` });
    await page.getByRole('button', { name: 'Add gymnasts' }).click();
    await page.getByRole('button', { name: 'Skip' }).click();
    const popUp = page.getByRole('dialog');
    await expect(popUp.getByText(NOTE)).toBeVisible();
    const names = popUp.locator('.dl-find .tr-g__name');
    await expect(names.first()).toBeVisible();
    // By last name, not best first.
    const last = (await names.allInnerTexts()).map((n) => n.trim().split(' ').pop()!);
    expect(last).toEqual([...last].sort((a, b) => a.localeCompare(b)));
    await expect(popUp.getByRole('tab', { name: 'VT' })).toHaveCount(0);
    await noScores(page);
    await fitsAcross(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-3-add.png` });
    await popUp.getByRole('button', { name: 'More filters' }).click();
    await expect(page.getByRole('group', { name: 'Class' })).toBeVisible();
    await expect(page.getByText('Sort by')).toHaveCount(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-3b-filters.png` });
    await page.keyboard.press('Escape');
    await names.first().click();
    const sheet = page.getByRole('dialog').last();
    await expect(sheet.getByText(NOTE)).toBeVisible();
    await noScores(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-4-gymnast.png` });

    await db.query('select run_autodraft_internal($1)', [league.id]);
    const after = await visit(`/leagues/${team.id}`, team.player);
    // Straight to Lineups, with everyone's averages back.
    await expect(after.getByRole('checkbox', { name: /, Vault, 9\.\d+/ }).first()).toBeVisible();
});

test('a live draft hides stats until the last pick', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'live', draft_order: 'snake', random_draft_order: false, autodraft_start_at: '2026-12-28T17:00:00Z', up_count: 2, count_score: 1, hard_mode: true });
    const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) select $1, id, id from generate_series(21, 26) id', [league.host.id]);
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    const jo = await visit(`/leagues/${other.id}/draft`, other.player);
    await expect(page.getByRole('region', { name: 'Live draft' }).getByText('2 of 2')).toBeVisible();
    await expect(page.getByText(NOTE)).toBeVisible();
    await noScores(page);
    await noScores(jo);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-5-lobby.png` });
    await page.getByRole('button', { name: 'Start draft' }).click();
    const picked = async () => Number((await db.query('select n from live_drafts where league_id = $1', [league.id])).rows[0].n);
    for (const [n, seat] of [0, 1, 1, 0, 0, 1, 1, 0, 0, 1].entries()) {
        const mine = seat ? jo : page;
        await expect(mine.getByRole('region', { name: 'On the clock' }).getByText('Your pick')).toBeVisible();
        if (n === 3) {
            await noScores(page);
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-6-draft.png` });
            await page.getByRole('tab', { name: /Team/ }).click();
            await expect(page.locator('.ld-roster')).toBeVisible();
            await noScores(page);
            await fitsAcross(page);
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-7-team.png` });
            await page.getByRole('tab', { name: info.project.name === 'phone' ? /Pool/i : /Draft list/ }).click();
        }
        await mine.locator('.tr-fa').getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).first().click();
        await mine.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
        await expect.poll(picked).toBe(n + 1);
    }
    await expect(page.getByRole('heading', { name: 'Draft finished' })).toBeVisible();
    await expect(page.getByText(/scoring potential/i).first()).toBeVisible();
});

test('a practice draft in a hard mode league never shows stats', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2027-01-05T01:00:00Z', hard_mode: true });
    const page = await visit(`/leagues/${league.host.id}/draft/practice`, league.host.player);
    await page.getByRole('button', { name: 'Start practice draft' }).click();
    await page.getByRole('tab', { name: /list/i }).click();
    await page.getByRole('switch', { name: 'Autopick for me' }).check();
    await page.getByRole('button', { name: 'Skip to the end' }).click();
    await expect(page.getByRole('heading', { name: 'Draft finished' })).toBeVisible();
    await expect(page.getByText(/scoring potential/i)).toHaveCount(0);
    await noScores(page);
});

test('League info, joining and League settings say it’s on', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z', hard_mode: true });
    const joiner = await visit(`/join/${league.join_code}`, await addPlayer(db, 'Joiner'));
    await joiner.getByText('Scoring and rules').click();
    await expect(joiner.getByText('Gymnasts’ stats are hidden until the draft ends', { exact: true })).toBeVisible();
    const page = await visit(`/leagues/${league.host.id}/info?settings=league`, league.host.player);
    const settings = page.getByRole('dialog');
    await settings.getByRole('tab', { name: 'Draft', exact: true }).click();
    const box = settings.getByRole('checkbox', { name: /^Hard mode/ });
    await expect(box).toBeChecked();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-8-settings.png` });
    await box.uncheck();
    await settings.getByRole('button', { name: /^Save/ }).click();
    await expect.poll(async () => (await db.query('select hard_mode from leagues where id = $1', [league.id])).rows[0].hard_mode).toBe(false);
});
