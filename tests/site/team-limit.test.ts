import type { Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';
import { finish, pickDraft, toPage } from './wizard';

test.use({ moment: 'preseason' });
const LABEL = 'Teams in the league';

async function toFormatStep(page: Page) {
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await toPage(wizard, 'What kind of league is it?');
    return wizard;
}

test('the host picks how many teams while creating a league', async ({ visit, db }, info) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    const wizard = await toFormatStep(page);
    const teams = wizard.getByLabel(LABEL, { exact: true });
    await expect(teams).toHaveValue('8');
    await wizard.getByRole('button', { name: `More: ${LABEL}` }).click();
    await expect(teams).toHaveValue('9');
    await fitsAcross(page);
    await page.screenshot({ path: info.outputPath('1-create.png') });
    // Pairs need an even number, also when it's typed.
    await wizard.getByRole('radio', { name: /^Duel/ }).click();
    await expect(teams).toHaveValue('10');
    await teams.fill('11');
    await teams.blur();
    await expect(teams).toHaveValue('12');
    // Versus asks for players on each side instead.
    await wizard.getByRole('radio', { name: /^Versus/ }).click();
    await expect(teams).toHaveCount(0);
    await wizard.getByRole('radio', { name: /^Solo/ }).click();
    await toPage(wizard, 'Check your league');
    await expect(wizard.getByText('Solo, up to 12 teams')).toBeVisible();
    await finish(wizard, page, 'Chalk Club');
    expect((await db.query('select max_teams from leagues where commissioner_id = $1', [host.id])).rows).toEqual([{ max_teams: 12 }]);
});

test('the host changes how many teams fit after the league is made', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { name: 'Tuesday Tumblers', draft_style: 'previously_drafted', max_teams: 4 });
    for (const name of ['Beam Queens', 'Vault Vixens']) await addTeam(db, league, await addPlayer(db), name);
    const page = await visit(`/leagues/${league.host.id}/info?settings=league`, league.host.player);
    const dialog = page.getByRole('dialog');
    const teams = dialog.getByLabel(LABEL, { exact: true });
    const save = dialog.getByRole('button', { name: 'Save changes' });
    await expect(teams).toHaveValue('4');
    await expect(dialog.getByText('3 have joined')).toBeVisible();
    await expect(save).toBeDisabled();
    // Not fewer than the teams that are in.
    await teams.fill('2');
    await teams.blur();
    await expect(teams).toHaveValue('3');
    await expect(dialog.getByRole('button', { name: `Fewer: ${LABEL}` })).toBeDisabled();
    await teams.fill('10');
    await teams.blur();
    await fitsAcross(page);
    await page.screenshot({ path: info.outputPath('2-settings.png') });
    await save.click();
    await expect(page.getByText('League settings saved')).toBeVisible();
    expect((await db.query('select max_teams from leagues where id = $1', [league.id])).rows[0].max_teams).toBe(10);
});

test('an odd number works once a Duel league goes back to Solo', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { format: 'duel', max_teams: 6 });
    const page = await visit(`/leagues/${league.host.id}/info?settings=league`, league.host.player);
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: `More: ${LABEL}` }).click();
    await expect(dialog.getByLabel(LABEL, { exact: true })).toHaveValue('8');
    await dialog.getByRole('tab', { name: 'Format' }).click();
    await dialog.getByRole('radio', { name: /^Solo/ }).click();
    await dialog.getByRole('tab', { name: 'Basics' }).click();
    await dialog.getByRole('button', { name: `Fewer: ${LABEL}` }).click();
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('League settings saved')).toBeVisible();
    expect((await db.query('select max_teams, format from leagues where id = $1', [league.id])).rows[0]).toEqual({ max_teams: 7, format: 'solo' });
});

test('a small draft pool caps it, and untouched it isn’t saved', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'previously_drafted', roster_size: 25, pool_limit: 'freshmen' });
    const page = await visit(`/leagues/${league.host.id}/info?settings=league`, league.host.player);
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(/No more than \d+, because the draft pool is/)).toBeVisible();
    await expect(dialog.getByRole('button', { name: `More: ${LABEL}` })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Save changes' })).toBeDisabled();
});

test('switching to Versus with a full side makes room on both', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { max_teams: 4 });
    for (let i = 0; i < 3; i++) await addTeam(db, league, await addPlayer(db));
    const page = await visit(`/leagues/${league.host.id}/info?settings=league`, league.host.player);
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('tab', { name: 'Format' }).click();
    await dialog.getByRole('radio', { name: /^Versus/ }).click();
    await dialog.getByRole('button', { name: 'Save changes' }).waitFor();
    for (const side of await dialog.getByRole('button', { name: 'Side 1', exact: true }).all()) await side.click();
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('League settings saved')).toBeVisible();
    expect((await db.query('select max_teams from leagues where id = $1', [league.id])).rows[0].max_teams).toBe(8);
});

test('a small draft pool makes room for fewer teams in a new league', async ({ visit, db }) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    const wizard = await toFormatStep(page);
    await wizard.getByRole('button', { name: /Back/ }).click();
    await wizard.locator('summary', { hasText: 'Gymnasts' }).click();
    await wizard.getByRole('checkbox', { name: /^Freshmen only/ }).check();
    await expect(wizard.getByText('75 freshmen, enough for 3 teams of 20.')).toBeVisible();
    await toPage(wizard, 'Check your league');
    await expect(wizard.getByText('Solo, up to 3 teams')).toBeVisible();
    await finish(wizard, page, 'Chalk Club');
    expect((await db.query('select max_teams from leagues where commissioner_id = $1', [host.id])).rows).toEqual([{ max_teams: 3 }]);
});

test('one team: no invite, no Discord post, and straight to a draft alone', async ({ visit, db }, info) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await pickDraft(wizard, 'Live draft');
    await toPage(wizard, 'What kind of league is it?');
    const teams = wizard.getByLabel(LABEL, { exact: true });
    await teams.fill('1');
    await teams.blur();
    await expect(teams).toHaveValue('1');
    await expect(wizard.getByRole('button', { name: `Fewer: ${LABEL}` })).toBeDisabled();
    await page.screenshot({ path: info.outputPath('one-1-create.png') });
    // Partners need two.
    await wizard.getByRole('radio', { name: /^Duel/ }).click();
    await expect(teams).toHaveValue('2');
    await wizard.getByRole('radio', { name: /^Solo/ }).click();
    await teams.fill('1');
    await teams.blur();
    await toPage(wizard, 'Check your league');
    await expect(wizard.getByText('Solo, 1 team')).toBeVisible();
    await expect(wizard.getByRole('button', { name: /^Players/ })).toHaveCount(0);
    await fitsAcross(page);
    await wizard.getByRole('button', { name: 'Create league' }).click();
    await expect(page.getByRole('heading', { name: 'Chalk Club is ready' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy invite link' })).toHaveCount(0);
    await fitsAcross(page);
    await page.waitForTimeout(500);
    await page.screenshot({ path: info.outputPath('one-2-ready.png') });
    expect((await db.query('select max_teams from leagues where commissioner_id = $1', [host.id])).rows).toEqual([{ max_teams: 1 }]);
});

test('the Draft tab of a one-team league doesn’t ask for players', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'live', draft_order: 'snake', max_teams: 1, autodraft_start_at: '2027-01-05T20:00:00Z' });
    const page = await visit(`/leagues/${league.host.id}`, league.host.player);
    const top = page.getByRole('region', { name: 'Live draft' });
    await expect(top.getByText('This league is just you')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Invite link' })).toHaveCount(0);
    await expect(page.getByText('Looking for players?')).toHaveCount(0);
    await fitsAcross(page);
    await page.screenshot({ path: info.outputPath('one-3-draft.png') });
    await top.getByRole('button', { name: 'Start draft' }).click();
    await expect(top.getByText(/No one can join/)).toHaveCount(0);
    await top.getByRole('button', { name: 'Start now' }).click();
    await expect(page.getByRole('region', { name: 'On the clock' })).toBeVisible();
});

test('a league for one never looks for players, also when its host isn’t playing', async ({ visit, db }) => {
    await db.query('update discord_settings set live_on = true, test_on = true');
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'live', draft_order: 'snake', max_teams: 1, autodraft_start_at: '2027-01-05T20:00:00Z' });
    const page = await visit(`/leagues/${league.host.id}`, league.host.player);
    const card = page.getByText('Looking for players?');
    const open = async (limit: number | null, playing: boolean, where: string) => {
        await db.query('update leagues set max_teams = $2 where id = $1', [league.id, limit]);
        await db.query('update league_members set is_playing = $2 where id = $1', [league.host.id, playing]);
        await page.goto('/fantasy/favicon.png');
        await page.goto(`/fantasy/#/leagues/${league.host.id}${where}`);
    };
    for (const where of ['', '/info']) {
        for (const playing of [true, false]) {
            for (const limit of [2, null]) {
                await open(limit, playing, where);
                await expect(card).toBeVisible();
            }
            await open(1, playing, where);
            await expect(where ? page.getByRole('region', { name: 'League at a glance' }) : page.getByRole('region', { name: 'Live draft' })).toBeVisible();
            await page.waitForTimeout(800);
            await expect(card).toHaveCount(0);
            await expect(page.getByRole('button', { name: 'Preview my Discord post' })).toHaveCount(0);
        }
    }
});

test('a slow draft stays at two teams or more', async ({ visit, db }) => {
    const page = await visit('/join', await addPlayer(db, 'Host'));
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await pickDraft(wizard, 'Slow draft');
    await toPage(wizard, 'What kind of league is it?');
    const teams = wizard.getByLabel(LABEL, { exact: true });
    await teams.fill('1');
    await teams.blur();
    await expect(teams).toHaveValue('2');
});

test('League settings go down to one team while nobody else is in', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { max_teams: 2 });
    const page = await visit(`/leagues/${league.host.id}/info?settings=league`, league.host.player);
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: `Fewer: ${LABEL}` }).click();
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('League settings saved')).toBeVisible();
    expect((await db.query('select max_teams from leagues where id = $1', [league.id])).rows[0].max_teams).toBe(1);
});

test('a full league’s link isn’t an invite anymore, until a spot opens', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'live', draft_order: 'snake', max_teams: 2, autodraft_start_at: '2027-01-05T20:00:00Z' });
    const bo = await addTeam(db, league, await addPlayer(db, 'Bo'));
    const page = await visit(`/leagues/${league.host.id}`, league.host.player);
    await expect(page.getByRole('button', { name: 'League link' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Invite link' })).toHaveCount(0);
    await fitsAcross(page);
    await page.screenshot({ path: info.outputPath('full-1-draft.png') });
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Copy league link' })).toBeVisible();
    await fitsAcross(page);
    await page.screenshot({ path: info.outputPath('full-2-menu.png') });
    await db.query('delete from league_members where id = $1', [bo.id]);
    const again = await visit(`/leagues/${league.host.id}`, league.host.player);
    await expect(again.getByRole('button', { name: 'Invite link' })).toBeVisible();
    await again.getByRole('button', { name: 'More', exact: true }).click();
    await expect(again.getByRole('menuitem', { name: 'Copy league invite link' })).toBeVisible();
});

test('a host without a team doesn’t count toward a full league', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'previously_drafted', max_teams: 2 });
    await db.query(`set session_replication_role = replica; update league_members set is_playing = false where id = ${league.host.id}; set session_replication_role = origin`);
    await addTeam(db, league, await addPlayer(db, 'Bo'));
    const page = await visit(`/leagues/${league.host.id}`, league.host.player);
    await expect(page.getByRole('button', { name: 'Copy invite link' })).toBeVisible();
    await addTeam(db, league, await addPlayer(db, 'Cy'));
    const full = await visit(`/leagues/${league.host.id}`, league.host.player);
    await expect(full.getByRole('button', { name: 'Copy league link' })).toBeVisible();
    await expect(full.getByText('Every spot in your league is taken.')).toBeVisible();
    await fitsAcross(full);
    await full.screenshot({ path: info.outputPath('full-3-host.png') });
});
