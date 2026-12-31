import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';
import { finish, pickDraft, toPage } from './wizard';

test.use({ moment: 'preseason', ...(process.env.PICTURES ? { contextOptions: { deviceScaleFactor: 2 } } : {}) });

const slow = { draft_style: 'live', slow_draft: true, draft_order: 'fixed', random_draft_order: false, roster_size: 20, up_count: 10, count_score: 5, max_teams: 6 };
const waiting = { ...slow, start_when_full: true, autodraft_start_at: null };
/** For looking at: PICTURES=/some/folder npx playwright test slow-draft-full */
const picture = async (page: any, name: string, what: any = page) => process.env.PICTURES && what.screenshot({ path: `${process.env.PICTURES}/${name}-${test.info().project.name}.png` });

test('a host makes a league that drafts once it is full', async ({ visit, db }) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    await page.route('**/functions/v1/discord-league', (route: any) => route.fulfill({ json: { ok: true } }));
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await pickDraft(wizard, 'Slow draft');
    await toPage(wizard, 'When does the slow draft start?');
    await expect(wizard.getByRole('radio', { name: /At a set time/ })).toBeChecked();
    await picture(page, 'create-time');
    if (process.env.PICTURES) {
        await wizard.getByRole('button', { name: '12 hours', exact: true }).click();
        await page.waitForTimeout(300);
        await picture(page, 'create-menu');
        await page.keyboard.press('Escape');
    }
    await wizard.getByText('When the league is full', { exact: true }).click();
    await expect(wizard.locator('.gds-datetimepicker__trigger')).toHaveCount(0);
    await expect(wizard.locator('.sd-note')).toContainText(/Pick as fast as you can/);
    await expect(wizard.getByText('The longer the league takes to fill, the less time there is.')).toBeVisible();
    await fitsAcross(page);
    if (process.env.PICTURES) await page.waitForTimeout(500);
    await picture(page, 'create-full');
    await finish(wizard, page, 'Tuesday Tumblers');
    const { rows } = await db.query('select start_when_full, autodraft_start_at from leagues where commissioner_id = $1', [host.id]);
    expect(rows[0]).toEqual({ start_when_full: true, autodraft_start_at: null });
});

test('the Draft tab says how many players it waits for, and the host can start anyway', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), waiting);
    const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    for (const n of ['Bo', 'Cy']) await addTeam(db, league, await addPlayer(db, n), `${n} Team`);
    await db.query(`insert into league_discord (league_id, status, channel_id, guild_id) values ($1, 'closed', '9', '1')`, [league.id]);
    const jo = await visit(`/leagues/${other.id}/draft`, other.player);
    await expect(jo.getByRole('timer')).toHaveText('When full');
    await expect(jo.getByText('The draft starts 30 minutes after the last spot is taken.')).toBeVisible();
    await expect(jo.getByRole('button', { name: /^Start/ })).toHaveCount(0);
    await fitsAcross(jo);
    await picture(jo, 'wait-player');
    const hana = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    await expect(hana.getByRole('timer')).toHaveText('When full');
    await fitsAcross(hana);
    await picture(hana, 'wait-host');
    await hana.getByRole('button', { name: 'Start with 4 teams' }).click();
    await expect(hana.getByText('4 teams are in. No one can join the league once you start.')).toBeVisible();
    await hana.getByRole('button', { name: 'Start now' }).click();
    await expect(hana.getByRole('region', { name: 'On the clock' })).toBeVisible();
});

test('a host switches to a full league in League settings', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...slow, autodraft_start_at: '2026-12-30T17:30:00Z' });
    const page = await visit(`/leagues/${league.host.id}/info`, league.host.player);
    await page.getByRole('button', { name: 'Edit league settings' }).click();
    const dialog = page.getByRole('dialog');
    const choice = dialog.getByRole('radio', { name: /When the league is full/ });
    await dialog.getByText('Draft', { exact: true }).click();
    await dialog.getByText('When the league is full', { exact: true }).click();
    await expect(choice).toBeChecked();
    await fitsAcross(page);
    await picture(page, 'settings');
    await dialog.getByRole('button', { name: /^Save/ }).click();
    await expect.poll(async () => (await db.query('select start_when_full w, autodraft_start_at a from leagues where id = $1', [league.id])).rows[0]).toEqual({ w: true, a: null });
});
