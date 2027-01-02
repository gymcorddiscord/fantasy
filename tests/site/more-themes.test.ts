import type { Page } from '@playwright/test';
import { addLeague, addPlayer } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, test } from './fixtures';
import { finish, pickDraft, toPage } from './wizard';

test.use({ moment: 'preseason' });
/** Made-up gymnasts have no hometown and made-up schools no mascot. These only count for the themes. */
test.beforeEach(async ({ db }) => {
    await db.query("insert into gymnast_facts (gymnast_id, home_state, elite) select id, case when id % 2 = 0 then 'Texas' else 'California' end, false from gymnasts where active and id between 200 and 280 on conflict (gymnast_id) do nothing");
    await db.query("update ncaa_teams set mascot = case id % 4 when 0 then 'cat' when 1 then 'bird' when 2 then 'bear' else 'dog' end, state = 'Texas' where mascot is null");
});
const camera = (info: any) => async (page: Page, name: string) => {
    if (!process.env.SHOTS) return;
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-mt-${name}.png` });
};

test('a wheelie league starts with Division I, and the host turns on the others and picks new themes', async ({ visit, db }, info) => {
    test.setTimeout(120_000);
    const shot = camera(info);
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    await page.route('**/functions/v1/discord-league', (r) => r.fulfill({ json: { ok: true } }));
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await pickDraft(wizard, 'Live draft');
    await toPage(wizard, 'How do players pick?');
    await wizard.getByRole('radio', { name: 'Spin for a theme, then pick a gymnast' }).click();
    await shot(page, '1-wheel');
    await toPage(wizard, 'Who can be drafted?');
    const line = wizard.locator('summary', { hasText: 'Gymnasts' });
    await expect(line).toContainText('Division I');
    await expect(line).toContainText('You can add Divisions II and III');
    await shot(page, '2-pool');
    await line.click();
    const box = (d: string) => wizard.getByRole('checkbox', { name: new RegExp(`^Division ${d}\\b`) });
    await expect(wizard.getByRole('radio', { name: /^Anyone in these divisions/ })).toBeChecked();
    // One always stays on.
    await expect(box('I')).toBeChecked();
    await expect(box('I')).toBeDisabled();
    await expect(box('II')).not.toBeChecked();
    await expect(box('III')).not.toBeChecked();
    await shot(page, '3-divisions');
    await box('II').check();
    await expect(line).toContainText('Divisions I and II');
    await expect(box('I')).toBeEnabled();
    await box('I').uncheck();
    await expect(box('II')).toBeDisabled();
    await box('I').check();
    await box('III').check();
    await expect(line).toContainText('Anyone');
    await box('III').uncheck();
    await shot(page, '4-division-2');
    await fitsAcross(page);
    expect(await problems(page, 'Divisions')).toEqual([]);

    await toPage(wizard, 'Which themes are on the wheel?');
    await wizard.locator('.rt__row').first().click();
    const pick = page.locator('.pp');
    await pick.getByRole('tab', { name: 'Conference' }).click();
    await expect(pick.getByLabel('Division II', { exact: true })).toBeVisible();
    await pick.getByRole('tab', { name: 'Type' }).click();
    await shot(page, '5-types');
    for (const title of ['Where she’s from', 'School mascot']) await expect(pick.getByRole('group', { name: title, exact: true })).toBeVisible();
    await pick.getByLabel('From Texas', { exact: true }).scrollIntoViewIfNeeded();
    await pick.getByLabel('From Texas', { exact: true }).check();
    await expect(pick.getByLabel('Same first and last initial', { exact: true })).toBeVisible();
    await pick.getByLabel('Dog mascots', { exact: true }).scrollIntoViewIfNeeded();
    await shot(page, '6-home');
    await pick.getByRole('button', { name: 'Done' }).click();
    await expect(wizard.locator('.rt__row').first()).toContainText('From Texas');
    await wizard.getByRole('button', { name: 'Fill them in for me' }).click();
    await shot(page, '7-themes');
    const name = `Texas Club ${info.project.name}`;
    await toPage(wizard, 'Check your league', { league: name });
    await finish(wizard, page, name);
    const { rows } = await db.query('select pool_limit, round_themes from leagues where name = $1', [name]);
    expect(rows[0].pool_limit).toBe('division:I+division:II');
    expect(rows[0].round_themes[0]).toEqual({ t: 'home:Texas', n: 'From Texas' });
});

test('a host makes a draft pool out of the new types', async ({ visit, db }, info) => {
    const shot = camera(info);
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z' });
    const page = await visit(`/leagues/${league.host.id}/info?settings=league`, league.host.player);
    const settings = page.getByRole('dialog');
    await settings.getByRole('tab', { name: 'Draft', exact: true }).click();
    await settings.locator('summary', { hasText: 'Gymnasts' }).click();
    // Only wheelie leagues have the divisions here.
    await expect(settings.getByRole('group', { name: 'Divisions', exact: true })).toHaveCount(0);
    await settings.getByRole('radio', { name: /^Only certain gymnasts/ }).check();
    const pick = page.locator('.pp');
    for (const name of ['From Texas', 'From California', 'Cat mascots']) await pick.getByLabel(name, { exact: true }).check();
    await shot(page, '8-pool-types');
    await pick.getByRole('button', { name: 'Done' }).click();
    await shot(page, '9-pool-says');
    await fitsAcross(page);
    await settings.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Gymnasts from California or Texas and gymnasts from schools with cat mascots only.').first()).toBeVisible();
    await shot(page, '10-info');
    expect((await db.query('select pool_limit from leagues where id = $1', [league.id])).rows[0].pool_limit).toBe('any:home:California,home:Texas,mascot:cat');
});
