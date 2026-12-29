import type { Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'preseason' });
const LABEL = 'Teams in the league';

async function toFormatStep(page: Page) {
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await wizard.getByLabel('League name').fill('Room Club');
    await wizard.getByLabel('Team name').fill('Host Hawks');
    await wizard.getByRole('button', { name: 'Blue' }).click();
    await wizard.getByRole('button', { name: 'White' }).click();
    await wizard.getByRole('button', { name: /^Next/ }).click();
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
    for (let i = 0; i < 3; i++) await wizard.getByRole('button', { name: /^Next/ }).click();
    await wizard.getByRole('button', { name: /^Create/ }).click();
    await expect(page.getByText('Up to 12')).toBeVisible();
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
    for (let i = 0; i < 2; i++) await wizard.getByRole('button', { name: /^Next/ }).click();
    await wizard.locator('summary', { hasText: 'Who can be drafted' }).click();
    await wizard.getByRole('checkbox', { name: 'Freshmen only' }).check();
    await expect(wizard.getByText('75 freshmen, enough for 3 teams of 20.')).toBeVisible();
    await wizard.getByRole('button', { name: /^Next/ }).click();
    await wizard.getByRole('button', { name: /^Create/ }).click();
    await expect(page.getByText('Up to 3')).toBeVisible();
    expect((await db.query('select max_teams from leagues where commissioner_id = $1', [host.id])).rows).toEqual([{ max_teams: 3 }]);
});

test('one team: nobody to invite once the league is made', async ({ visit, db }, info) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    const wizard = await toFormatStep(page);
    const teams = wizard.getByLabel(LABEL, { exact: true });
    await teams.fill('1');
    await teams.blur();
    await expect(teams).toHaveValue('1');
    // Partners need two.
    await wizard.getByRole('radio', { name: /^Duel/ }).click();
    await expect(teams).toHaveValue('2');
    await wizard.getByRole('radio', { name: /^Solo/ }).click();
    await teams.fill('1');
    await teams.blur();
    for (let i = 0; i < 3; i++) await wizard.getByRole('button', { name: /^Next/ }).click();
    await wizard.getByRole('button', { name: 'Create league' }).click();
    await expect(page.getByRole('heading', { name: 'Room Club is ready' })).toBeVisible();
    await expect(page.getByText('Just you')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy invite link' })).toHaveCount(0);
    await expect(page.getByText('Next, find your players')).toHaveCount(0);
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
    await expect(page.getByRole('button', { name: 'Share link' })).toHaveCount(0);
    await expect(page.getByText('Looking for players?')).toHaveCount(0);
    await fitsAcross(page);
    await page.screenshot({ path: info.outputPath('one-3-draft.png') });
    await top.getByRole('button', { name: 'Start draft' }).click();
    await expect(top.getByText(/No one can join/)).toHaveCount(0);
    await top.getByRole('button', { name: 'Start now' }).click();
    await expect(page.getByRole('region', { name: 'On the clock' })).toBeVisible();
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
