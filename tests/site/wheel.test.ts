import type { Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, seeTips, test } from './fixtures';
import { finish, next, pickDraft, toPage } from './wizard';

test.use({ moment: 'preseason' });

const LIVE = { draft_style: 'live', draft_order: 'snake', random_draft_order: false, roster_size: 5, up_count: 2, count_score: 1, autodraft_start_at: '2026-12-28T17:00:00Z' };
const top = (page: Page) => page.getByRole('region', { name: 'On the clock' });
const wheel = (page: Page) => page.getByRole('region', { name: 'Wheel' });
const spin = (page: Page) => wheel(page).getByRole('button', { name: 'Spin' });

test('a school wheel: spin, see it land, then pick someone from that school', async ({ visit, db }, info) => {
    const shot = (page: Page, name: string) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-school-${name}.png` });
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, draft_wheel: 'school' });
    const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    const hana = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    const jo = await visit(`/leagues/${other.id}/draft`, other.player);
    await expect(jo.getByText('Spin a wheel for a school')).toBeVisible();
    await fitsAcross(hana);
    await expect(hana.getByRole('region', { name: 'Live draft' }).getByText('2 of 2')).toBeVisible();
    await shot(hana, 'lobby');
    await hana.getByRole('button', { name: 'Start draft' }).click();

    await expect(top(hana).getByText('Your spin')).toBeVisible();
    // Nobody can be picked before the spin, and the others can look around meanwhile.
    await expect(hana.getByRole('button', { name: /^Draft [A-Z]/ })).toHaveCount(0);
    await expect(wheel(jo)).toHaveCount(0);
    await fitsAcross(hana);
    expect(await problems(hana, 'School wheel')).toEqual([]);
    await shot(hana, 'before');
    await spin(hana).click();
    await expect(jo.locator('.ld-news')).toContainText('is spinning');
    await shot(hana, 'turning');
    await expect(top(hana).getByText(/^You spun /)).toBeVisible({ timeout: 10_000 });
    await shot(hana, 'landed');
    const { rows } = await db.query('select t.short_name from live_draft_spins s join ncaa_teams t on t.id = s.ncaa_team_id where league_id = $1', [league.id]);
    await expect(top(hana).getByText(`You spun ${rows[0].short_name}`)).toBeVisible();
    await expect(jo.locator('.ld-news')).toContainText(`spun`);
    await shot(jo, 'other');

    // Only that school is left to pick from, and it stays that way after a refresh.
    await expect(wheel(hana)).toHaveCount(0);
    await hana.reload();
    await expect(wheel(hana)).toHaveCount(0, { timeout: 10_000 });
    await expect(top(hana).getByText(`You spun ${rows[0].short_name}`)).toBeVisible();
    await fitsAcross(hana);
    await shot(hana, 'pick');
    // The list they see is only from that school.
    expect(await hana.locator('.tr-fa .tr-pick').count()).toBeGreaterThan(0);
    await hana.getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).first().click();
    await hana.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
    await expect(top(jo).getByText('Your spin')).toBeVisible({ timeout: 20_000 });
    const { rows: got } = await db.query('select t.short_name from live_draft_picks p join gymnasts g on g.id = p.gymnast_id join ncaa_teams t on t.id = g.ncaa_team_id where league_id = $1', [league.id]);
    expect(got).toEqual(rows);
});

test('a gymnast wheel: every spin puts someone on a team', async ({ visit, db }, info) => {
    test.setTimeout(150_000);
    const shot = (page: Page, name: string) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-gymnast-${name}.png` });
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, roster_size: 5, draft_wheel: 'gymnast' });
    const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    const hana = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    const jo = await visit(`/leagues/${other.id}/draft`, other.player);
    // There's nobody to choose, so nobody is asked for a draft list.
    await expect(jo.getByText('The wheel picks for everyone')).toBeVisible();
    await fitsAcross(jo);
    expect(await problems(jo, 'Waiting for a gymnast wheel')).toEqual([]);
    await shot(jo, 'lobby');
    await expect(hana.getByRole('region', { name: 'Live draft' }).getByText('2 of 2')).toBeVisible();
    await hana.getByRole('button', { name: 'Start draft' }).click();
    for (const [n, seat] of [0, 1, 1, 0, 0, 1, 1, 0, 0, 1].entries()) {
        const [page, watching] = seat ? [jo, hana] : [hana, jo];
        await expect(top(page).getByText('Your spin')).toBeVisible({ timeout: 15_000 });
        if (n === 0) {
            await expect(page.getByRole('tab', { name: /draft list/i })).toHaveCount(0);
            await fitsAcross(page);
            expect(await problems(page, 'Gymnast wheel')).toEqual([]);
            await shot(page, 'before');
        }
        await spin(page).click();
        if (n === 0) {
            await expect(watching.locator('.ld-news')).toContainText('is spinning');
            await shot(watching, 'other');
            // Nobody hears who it is before the wheel has stopped.
            expect(await page.getByRole('status').filter({ hasText: 'The wheel landed on' }).count()).toBe(0);
            await expect(page.getByRole('status').filter({ hasText: 'The wheel landed on' })).toHaveCount(1, { timeout: 10_000 });
            await shot(page, 'landed');
            const { rows } = await db.query('select g.first_name, g.last_name from live_draft_picks p join gymnasts g on g.id = p.gymnast_id where league_id = $1', [league.id]);
            await expect(top(page).getByText(`${rows[0].first_name} ${rows[0].last_name}`)).toBeVisible();
        }
    }
    for (const page of [hana, jo]) await expect(page.getByText(/draft (is )?(done|complete|over)|your team/i).first()).toBeVisible({ timeout: 15_000 });
    expect(await roster(db, league.host)).toHaveLength(5);
    expect(await roster(db, other)).toHaveLength(5);
});

test('a host picks a wheel when creating the league, and can change it until the start', async ({ visit, db }, info) => {
    const shot = (page: Page, name: string) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-create-${name}.png` });
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    await page.route('**/functions/v1/discord-league', (r) => r.fulfill({ json: { ok: true } }));
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await pickDraft(wizard, 'Autodraft');
    await toPage(wizard, 'Who can be drafted?');
    await wizard.getByRole('button', { name: /Back/ }).click();
    await pickDraft(wizard, 'Slow draft');
    await toPage(wizard, 'How do players pick?');
    await wizard.getByRole('radio', { name: 'Spin for a school, then pick a gymnast' }).click();
    expect(await problems(page, 'Choosing a wheel')).toEqual([]);
    await shot(page, 'wheel');
    await next(wizard);
    const name = `Wheel Club ${info.project.name}`;
    await toPage(wizard, 'Check your league', { league: name });
    await expect(wizard.getByRole('button', { name: /^Picking/ })).toContainText('Spin a wheel for a school');
    await finish(wizard, page, name);
    const saved = async () => (await db.query('select id, draft_wheel from leagues where name = $1', [name])).rows[0];
    const { id, draft_wheel } = await saved();
    expect(draft_wheel).toBe('school');

    const { rows } = await db.query('select id from league_members where league_id = $1', [id]);
    await addTeam(db, { id }, await addPlayer(db, 'Jo'), 'Jo Team');
    const draft = await visit(`/leagues/${rows[0].id}/draft-list`, host);
    await draft.route('**/functions/v1/discord-league', (r) => r.fulfill({ json: { ok: true } }));
    await draft.getByRole('button', { name: /Spin a wheel for a school/ }).click();
    await draft.getByRole('option', { name: /gymnast/ }).last().click();
    await expect.poll(async () => (await saved()).draft_wheel).toBe('gymnast');
    await expect(draft.getByText('The wheel picks for everyone')).toBeVisible();
    await fitsAcross(draft);
    await shot(draft, 'slow-lobby');
});

test('practice and the first-time guide have the wheel too', async ({ visit, db }, info) => {
    const shot = (page: Page, name: string) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-practice-${name}.png` });
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, draft_wheel: 'gymnast', autodraft_start_at: '2026-12-29T17:00:00Z' });
    await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    const page = await visit(`/leagues/${league.host.id}/draft/practice`, league.host.player);
    await expect(page.getByRole('button', { name: /^Start/ })).toBeVisible();
    await expect(page.getByText('Your draft list', { exact: true })).toHaveCount(0);
    await shot(page, 'lobby');
    await page.getByRole('button', { name: /^Start/ }).click();
    // The order is random, and every team before you spins too.
    const skip = page.getByRole('button', { name: 'Skip to my pick' });
    await expect(spin(page).or(skip)).toBeVisible();
    if (await skip.isVisible()) await skip.click();
    await expect(spin(page)).toBeEnabled({ timeout: 30_000 });
    await spin(page).click();
    await expect(top(page).getByText('Added to your team')).toBeVisible({ timeout: 15_000 });

    await seeTips(db, league.host.player, ['switcher-tour']);
    const again = await visit(`/leagues/${league.host.id}/draft-list`, league.host.player);
    await seeTips(db, league.host.player, ['switcher-tour']);
    await again.reload();
    const guide = again.getByRole('dialog');
    await expect(guide.getByText('It’s a wheelie draft')).toBeVisible();
    await expect(guide.getByText('Make your draft list')).toHaveCount(0);
    if (process.env.SHOTS) await again.waitForTimeout(600);
    await shot(again, 'guide');
    await guide.getByRole('button', { name: 'Got it' }).click();
    await expect(guide).toHaveCount(0);
});

test('someone in spec mode sees the spin', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, draft_wheel: 'school' });
    await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    const code = league.id.toString(16).padStart(16, 'b');
    await db.query('insert into draft_watch_links (league_id, code) values ($1, $2)', [league.id, code]);
    const hana = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    const fan = await visit(`/watch/${code}`, await addPlayer(db, 'Fan'));
    await expect(fan.getByText('Spin a wheel for a school')).toBeVisible();
    await hana.getByRole('button', { name: 'Start draft' }).click();
    await hana.getByRole('button', { name: 'Start now' }).click();
    await spin(hana).click();
    await fan.reload(); // more than 15 minutes after the draft's start time, this page only looks once a minute until it starts
    await expect(fan.locator('.ld-news')).toContainText(/spun|spinning/, { timeout: 20_000 });
    await expect(fan.locator('.ld-news')).toContainText('spun', { timeout: 10_000 });
    await fitsAcross(fan);
    if (process.env.SHOTS) await fan.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-spec.png` });
});
