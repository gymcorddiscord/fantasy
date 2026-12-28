import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { expect, pickColors, test, joinLeague } from './fixtures';

test.use({ moment: 'preseason' });

test('a host starts a league and a friend joins from the invite link', async ({ visit, db }) => {
    const [host, friend] = [await addPlayer(db, 'Host'), await addPlayer(db, 'Friend')];
    const page = await visit('/join', host);
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await wizard.getByLabel('League name').fill('Chalk Club');
    await wizard.getByLabel('Team name').fill('Host Hawks');
    await wizard.getByRole('button', { name: 'Blue' }).click();
    await wizard.getByRole('button', { name: 'White' }).click();
    for (let i = 0; i < 3; i++) await wizard.getByRole('button', { name: /^Next/ }).click();
    await wizard.getByRole('button', { name: /^Live draft/ }).click();
    await wizard.getByRole('button', { name: /^Next/ }).click();
    await wizard.getByRole('button', { name: /^Create/ }).click();
    await expect(page.getByRole('heading', { name: 'Chalk Club is ready' })).toBeVisible();

    const { rows } = await db.query('select id, join_code from leagues where commissioner_id = $1', [host.id]);
    expect(rows).toHaveLength(1);
    await expect(page.getByRole('button', { name: /share the code/ })).toContainText(rows[0].join_code);

    const theirs = await visit(`/join/${rows[0].join_code}`, friend);
    await expect(theirs.getByRole('heading', { name: 'Join Chalk Club' })).toBeVisible();
    await joinLeague(theirs);
    await theirs.getByLabel('Team name').fill('Host Hawks');
    await pickColors(theirs, 'Navy', 'Maroon');
    await theirs.getByRole('button', { name: 'Save team' }).click();
    await expect(theirs.getByText('That team name is already taken in this league.')).toBeVisible();
    await theirs.getByLabel('Team name').fill('Friendly Flips');
    await theirs.getByRole('button', { name: 'Save team' }).click();
    // Straight to the page they wait for the live draft on.
    await expect(theirs.getByText("You're in Chalk Club")).toBeVisible();
    await expect(theirs.getByRole('region', { name: 'Live draft' }).getByText('of 2')).toBeVisible();
    const teams = await db.query('select team_name, team_color_1, team_color_2 from league_members where league_id = $1 order by id', [rows[0].id]);
    expect(teams.rows.map((r) => r.team_name)).toEqual(['Host Hawks', 'Friendly Flips']);
    expect([teams.rows[1].team_color_1, teams.rows[1].team_color_2]).toEqual(['#011f5b', '#7a0019']);
});

test('a wrong code and a full league explain themselves', async ({ visit, db }) => {
    const player = await addPlayer(db, 'Player');
    const full = await addLeague(db, await addPlayer(db, 'Host'), { max_teams: 2 });
    await addTeam(db, full, await addPlayer(db, 'Second'));
    const page = await visit('/join', player);
    const box = page.getByLabel('Invite link or code');
    await box.fill('NOTACODE');
    await page.getByRole('button', { name: /^Next/ }).click();
    await expect(page.getByText("We can't find a league with that code.")).toBeVisible();
    await box.fill(`https://gymcorddiscord.github.io/fantasy/#/join/${full.join_code}`);
    await page.getByRole('button', { name: /^Next/ }).click();
    await expect(page.getByText(`${full.name} is full.`)).toBeVisible();
});

test('a player pastes the team they drafted', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'));
    const page = await visit(`/leagues/${league.host.id}`, league.host.player);
    await page.getByRole('button', { name: /add gymnasts/i }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText(/paste/i).first().click();
    await dialog.getByRole('textbox').fill('1. Ada Archer\n2. Bea Archer\n3. Nobody Known');
    await dialog.getByRole('button', { name: 'Add to my roster' }).click();
    await dialog.getByRole('button', { name: /add 2/i }).click();
    await expect.poll(() => roster(db, league.host)).toEqual([1, 2]);
});
