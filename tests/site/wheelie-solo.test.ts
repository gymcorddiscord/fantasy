import { addLeague, addPlayer } from '../lib/world.mjs';
import { expect, test } from './fixtures';
import { finish, heading, next, pickDraft, toPage } from './wizard';

test.use({ moment: 'preseason' });
const SHOTS = process.env.SHOTS;

test('a wheelie league only asks how many teams, also when the host picked Versus first', async ({ visit, db }, info) => {
    await db.query('update discord_settings set live_on = true, test_on = true');
    const host = await addPlayer(db, 'Morgan');
    const page = await visit('/join', host);
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await pickDraft(wizard, 'Live draft');
    await toPage(wizard, 'How do teams compete?');
    await wizard.getByRole('radio', { name: /^Versus/ }).click();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/compete-${info.project.name}.png` });
    await next(wizard);
    await heading(wizard, 'Who is on which side?');

    // Back to the wheel: no Versus, no sides.
    for (let i = 0; i < 3; i++) await wizard.getByRole('button', { name: /Back/ }).click();
    await heading(wizard, 'How do players pick?');
    await wizard.getByRole('radio', { name: /^Spin for a school/ }).click();
    await toPage(wizard, 'How many teams?');
    await expect(wizard.getByRole('radio')).toHaveCount(0);
    await expect(wizard.getByRole('textbox', { name: 'Teams in the league' })).toHaveValue('4'); // Division I in the test copy has room for 4
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/teams-${info.project.name}.png` });
    await next(wizard);
    await heading(wizard, 'How do teams score?');

    // Without the wheel, their pick is still there, and with it again it's Solo.
    for (let i = 0; i < 3; i++) await wizard.getByRole('button', { name: /Back/ }).click();
    await wizard.getByRole('radio', { name: 'Pick anyone in the draft pool' }).click();
    await toPage(wizard, 'How do teams compete?');
    await expect(wizard.getByRole('radio', { name: /^Versus/ })).toBeChecked();
    const name = `Solo Wheel ${info.project.name}`;
    await toPage(wizard, 'Check your league', { league: name });
    await wizard.getByRole('button', { name: /^Picking/ }).click();
    await wizard.getByRole('radio', { name: /^Spin for a gymnast/ }).click();
    await next(wizard);
    await expect(wizard.getByRole('button', { name: /^Teams/ })).toContainText('Up to 4 teams');
    await expect(wizard.getByRole('button', { name: /^Sides/ })).toHaveCount(0);
    await finish(wizard, page, name);
    const { rows } = await db.query('select format, side_names, max_teams, draft_wheel from leagues where name = $1', [name]);
    expect(rows).toEqual([{ format: 'solo', side_names: null, max_teams: 4, draft_wheel: 'gymnast' }]);
});

for (const [format, shows] of [['solo', false], ['versus', true]] as const) {
    test(`League settings of a ${format} wheelie league ${shows ? 'keep' : 'leave out'} the format`, async ({ visit, db }) => {
        const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'live', draft_order: 'snake', draft_wheel: 'school', format, autodraft_start_at: '2027-01-02T01:00:00Z' });
        const page = await visit(`/leagues/${league.host.id}/info`, league.host.player);
        await page.getByRole('button', { name: 'League settings' }).first().click();
        const settings = page.getByRole('dialog');
        await expect(settings.getByText('Scoring', { exact: true })).toBeVisible();
        await expect(settings.getByText('Format', { exact: true })).toHaveCount(shows ? 1 : 0);
    });
}
