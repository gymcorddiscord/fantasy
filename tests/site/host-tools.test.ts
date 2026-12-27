import type { Locator, Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
import { expect, fitsAcross, pickColors, test, joinLeague } from './fixtures';

test.use({ moment: 'season' });

/** The label must end above where the typed text starts, checked right as typing begins. */
async function labelIsClear(field: Locator) {
    const gap = () => field.evaluate((el: HTMLInputElement) => el.getBoundingClientRect().top - el.labels![0].getBoundingClientRect().bottom);
    expect(await gap()).toBeGreaterThanOrEqual(0);
    await field.fill('Beam Team');
    expect(await gap()).toBeGreaterThanOrEqual(0);
}

// Week 4. Two players beside the host, each with gymnasts and a Week 1 lineup.
async function league(db: any) {
    const l = await addLeague(db, await addPlayer(db, 'Host'), { name: `Beam Team League ${Math.random().toString(36).slice(2, 7)}` });
    const rude = await addTeam(db, l, await addPlayer(db, 'Sam'), 'Rude Name');
    const other = await addTeam(db, l, await addPlayer(db, 'Alex'), 'Vault Vixens');
    for (const [i, team] of [l.host, rude, other].entries()) {
        await addGymnasts(db, team, [1, 2, 3, 4, 5].map((n) => 10 + i * 10 + n));
        await putUp(db, team, 1, 'vault', [11 + i * 10]);
    }
    return { l, host: l.host, rude, other };
}

test('the host renames a team, and the player can’t change it back', async ({ visit, db }, info) => {
    const { host, rude } = await league(db);
    const page = await visit(`/leagues/${host.id}/info`, host.player);
    await expect(page.getByRole('button', { name: /^Manage/ })).toHaveCount(2);
    await page.getByRole('button', { name: 'Manage Rude Name' }).scrollIntoViewIfNeeded();
    await fitsAcross(page);
    await page.screenshot({ path: info.outputPath('1-teams.png') });
    await page.getByRole('button', { name: 'Manage Rude Name' }).click();
    await page.screenshot({ path: info.outputPath('2-manage.png') });
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /Rename team/ }).click();
    await labelIsClear(dialog.getByLabel('Team name'));
    await dialog.getByLabel('Team name').fill('Vault Vixens');
    await dialog.getByRole('button', { name: 'Save name' }).click();
    await expect(dialog.getByText('That team name is already taken in this league.')).toBeVisible();
    await dialog.getByLabel('Team name').fill('Tumble Bees');
    await page.screenshot({ path: info.outputPath('3-rename.png') });
    await dialog.getByRole('button', { name: 'Save name' }).click();
    await expect(page.getByText('Team name saved')).toBeVisible();
    await expect(page.getByText('Tumble Bees')).toBeVisible();

    const theirs = await visit(`/leagues/${rude.id}/info?settings=team`, rude.player);
    await expect(theirs.getByRole('dialog').getByLabel('Team name')).toBeDisabled();
    await expect(theirs.getByText('Your league host set this name.')).toBeVisible();
    await expect(theirs.getByRole('button', { name: /^Manage/ })).toHaveCount(0);
});

test('the host removes a team and brings it back', async ({ visit, db }, info) => {
    const { host, rude } = await league(db);
    const page = await visit(`/leagues/${host.id}/info`, host.player);
    await page.getByRole('button', { name: 'Manage Rude Name' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /Remove team/ }).click();
    await expect(dialog).toContainText('Its 5 gymnasts go back to the draft pool.');
    await page.screenshot({ path: info.outputPath('4-remove.png') });
    await dialog.getByRole('button', { name: 'Remove team' }).click();
    await expect(page.getByText('Rude Name was removed')).toBeVisible();
    await expect(page.locator('.li-teams').getByText('Removed', { exact: true })).toBeVisible();

    const theirs = await visit(`/leagues/${rude.id}/lineups`, rude.player);
    await expect(theirs.getByText(/The league host removed it/)).toBeVisible();
    await theirs.goto(`/fantasy/#/leagues/${rude.id}/trades`);
    await expect(theirs.getByText('The league host removed your team, so it can\'t make trades. Ask your league host to bring it back.')).toBeVisible();

    await page.goto(`/fantasy/#/leagues/${host.id}/trades?tab=host`);
    await expect(page.getByRole('heading', { name: 'Removed teams' })).toBeVisible();
    await fitsAcross(page);
    await page.screenshot({ path: info.outputPath('5-bring-back.png') });
    await page.getByRole('button', { name: 'Bring back' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Bring back' }).click();
    await expect(page.getByText('Rude Name is back with 5 of 5 gymnasts.')).toBeVisible();
    await page.getByText('History', { exact: true }).click();
    await expect(page.getByText('“Team removed by the league host”')).toBeVisible();
});

test('a removed player who never started can’t rejoin until the host allows it', async ({ visit, db }) => {
    const { l, host } = await league(db);
    const idle = await addTeam(db, l, await addPlayer(db, 'Idle'), 'Idle Team');
    const page = await visit(`/leagues/${host.id}/info`, host.player);
    await page.getByRole('button', { name: 'Manage Idle Team' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /Remove team/ }).click();
    await expect(dialog).toContainText('is taken out of the league');
    await dialog.getByRole('button', { name: 'Remove team' }).click();
    await expect(page.getByText('Idle Team is out of the league')).toBeVisible();
    await expect(page.locator('.li-teams').getByText('Idle Team')).toHaveCount(0);

    const theirs = await visit(`/join/${l.join_code}`, idle.player);
    await joinLeague(theirs);
    await expect(theirs.getByText(/Your team was removed from this league/)).toBeVisible();
    await page.goto(`/fantasy/#/leagues/${host.id}/trades?tab=host`);
    await page.getByRole('button', { name: 'Let them rejoin' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Let them rejoin' }).click();
    await expect(page.getByText('They can join the league again.')).toBeVisible();
    await joinLeague(theirs);
    await theirs.getByLabel('Team name').fill('Back Again');
    await pickColors(theirs, 'Red', 'Black');
    await theirs.getByRole('button', { name: 'Save team' }).click();
    await expect(theirs.getByRole('heading', { name: 'Back Again is ready' })).toBeVisible();
});

test('the host hands the league over', async ({ visit, db }, info) => {
    const { l, host, other } = await league(db);
    const page = await visit(`/leagues/${host.id}/info`, host.player);
    await expect(page.getByText(l.join_code)).toBeVisible();
    await page.getByRole('button', { name: 'Manage Vault Vixens' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /Make league host/ }).click();
    await page.screenshot({ path: info.outputPath('6-hand-over.png') });
    await dialog.getByRole('button', { name: 'Make host' }).click();
    await expect(page.getByText(`${other.player.name} is now the league host`)).toBeVisible();
    await expect(page.getByRole('button', { name: /^Manage/ })).toHaveCount(0);
    await expect(page.getByText(l.join_code)).toHaveCount(0);
    const theirs = await visit(`/leagues/${other.id}/info`, other.player);
    await expect(theirs.getByRole('button', { name: 'Manage Host Team' })).toBeVisible();
    await expect(theirs.getByText(l.join_code)).toBeVisible();
    await theirs.goto(`/fantasy/#/leagues/${other.id}/trades`);
    await theirs.getByText('History', { exact: true }).click();
    await expect(theirs.getByText(`The league host made ${other.player.name} the league host.`)).toBeVisible();
});

test('deleting a league takes its name', async ({ visit, db }, info) => {
    const { l, host, rude } = await league(db);
    const page = await visit(`/leagues/${host.id}/info?settings=league`, host.player);
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Delete league' }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath('7-settings.png') });
    await dialog.getByRole('button', { name: 'Delete league' }).click();
    const last = dialog.getByRole('button', { name: 'Delete league' });
    await expect(last).toBeDisabled();
    await labelIsClear(dialog.getByLabel(/Type the league name/));
    await expect(last).toBeDisabled();
    await page.screenshot({ path: info.outputPath('8-delete.png') });
    await dialog.getByLabel(/Type the league name/).fill(l.name.toLowerCase());
    await last.click();
    await expect(page.getByText(`${l.name} was deleted`)).toBeVisible();
    await expect(page).toHaveURL(/#\/join/);
    expect((await db.query('select count(*)::int as n from leagues where id = $1', [l.id])).rows[0].n).toBe(0);
    // A player with the league still in their browser just lands somewhere sensible.
    const theirs = await visit(`/leagues/${rude.id}/lineups`, rude.player);
    await expect(theirs).toHaveURL(/#\/join/);
});

test('a player who quit mid-season needs the host to let them back in', async ({ visit, db }, info) => {
    const { l, host, rude } = await league(db);
    const theirs = await visit(`/leagues/${rude.id}/info?settings=team`, rude.player);
    await theirs.getByRole('button', { name: 'Leave league' }).click();
    await expect(theirs.getByText(/you can only rejoin if your league host lets you/)).toBeVisible();
    await theirs.screenshot({ path: info.outputPath('9-leave.png') });
    await theirs.getByRole('dialog').getByRole('button', { name: 'Leave league' }).click();
    await expect(theirs).toHaveURL(/#\/home/);
    // Home sends someone with no league to Join a league.
    await expect(theirs.getByRole('heading', { name: 'Join a league' })).toBeVisible();
    await theirs.goto(`/fantasy/#/join/${l.join_code}`);
    await joinLeague(theirs);
    await expect(theirs.getByText('You left this league. Ask your league host to let you rejoin.')).toBeVisible();
    await theirs.screenshot({ path: info.outputPath('10-refused.png') });
    const page = await visit(`/leagues/${host.id}/trades?tab=host`, host.player);
    await expect(page.getByText(/Rude Name left the league/)).toBeVisible();
    await page.getByRole('button', { name: 'Let them rejoin' }).scrollIntoViewIfNeeded();
    await fitsAcross(page);
    await page.screenshot({ path: info.outputPath('11-host.png') });
    await page.getByRole('button', { name: 'Let them rejoin' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Let them rejoin' }).click();
    await expect(page.getByText('They can join the league again.')).toBeVisible();
    await joinLeague(theirs);
    await theirs.getByLabel('Team name').fill('Back Again');
    await pickColors(theirs, 'Red', 'Black');
    await theirs.getByRole('button', { name: 'Save team' }).click();
    await expect(theirs.getByRole('heading', { name: 'Back Again is ready' })).toBeVisible();
});

test('an admin who plays in a league they don’t host has no Host tab in Trades', async ({ visit, db }) => {
    const admin = await addPlayer(db, 'Admin', { admin: true });
    const { l, host, rude } = await league(db);
    const theirs = await addTeam(db, l, admin, 'Admin Team');
    const hostTab = (page: Page) => page.getByText('Host', { exact: true });

    // Also not by the address the site uses for hosts.
    for (const path of ['trades', 'trades?tab=host']) {
        const page = await visit(`/leagues/${theirs.id}/${path}`, admin);
        await expect(page.getByText('History', { exact: true })).toBeVisible();
        await expect(hostTab(page)).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Make a move' })).toHaveCount(0);
    }

    // The league's host still has it, and so does an admin in a league they host.
    for (const [team, who] of [[host, host.player], [(await addLeague(db, admin)).host, admin]] as const) {
        const page = await visit(`/leagues/${team.id}/trades`, who);
        await hostTab(page).click();
        await expect(page.getByRole('button', { name: 'Make a move' })).toBeVisible();
    }

    // An admin helping a league they don't play in has it too.
    const helping = await visit(`/leagues/${rude.id}/trades`, await addPlayer(db, 'Helper', { admin: true }));
    await expect(hostTab(helping)).toBeVisible();
});
