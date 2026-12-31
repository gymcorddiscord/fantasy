import type { Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, seeTips, seeTipsAgain, test, minutesAhead } from './fixtures';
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
    // Everyone in the room watches the wheel, with nothing to press.
    await expect(wheel(jo)).toBeVisible();
    await expect(spin(jo)).toHaveCount(0);
    await fitsAcross(jo);
    await shot(jo, 'watching');
    await shot(hana, 'turning');
    await expect(top(hana).getByText(/^You spun /)).toBeVisible({ timeout: 15_000 });
    await shot(hana, 'landed');
    const { rows } = await db.query('select t.short_name from live_draft_spins s join ncaa_teams t on t.id = s.ncaa_team_id where league_id = $1', [league.id]);
    await expect(top(hana).getByText(`You spun ${rows[0].short_name}`)).toBeVisible();
    await expect(jo.locator('.ld-news')).toContainText(`spun`);
    await shot(jo, 'other');
    await expect(wheel(jo)).toHaveCount(0);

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
    test.setTimeout(240_000);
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
        // The page has two turns in a row, and a second tap on a slow computer would be on the spin before this one.
        await expect.poll(async () => (await db.query('select count(*)::int as n from live_draft_picks where league_id = $1', [league.id])).rows[0].n, { timeout: 15_000 }).toBe(n);
        // The spin before this one is still being shown.
        await spin(page).click({ timeout: 20_000 });
        if (n === 0) {
            await expect(watching.locator('.ld-news')).toContainText('is spinning');
            await shot(watching, 'other');
            // Nobody hears who it is before the wheel has stopped.
            expect(await page.getByRole('status').filter({ hasText: 'The wheel landed on' }).count()).toBe(0);
            await expect(page.getByRole('status').filter({ hasText: 'The wheel landed on' })).toHaveCount(1, { timeout: 15_000 });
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
    const leaves = wizard.getByRole('checkbox', { name: /^Leave out injured gymnasts and anyone who sat out/ });
    await wizard.getByRole('radio', { name: 'Spin for a gymnast' }).click();
    await expect(leaves).toBeChecked();
    expect(await problems(page, 'Choosing a gymnast wheel')).toEqual([]);
    await shot(page, 'wheel-gymnast');
    await wizard.getByRole('radio', { name: 'Spin for a school, then pick a gymnast' }).click();
    await expect(leaves).toHaveCount(0);
    await expect(wizard.getByText('It starts with only Division I in the draft pool')).toBeVisible();
    expect(await problems(page, 'Choosing a wheel')).toEqual([]);
    await shot(page, 'wheel');
    await next(wizard);
    const name = `Wheel Club ${info.project.name}`;
    await toPage(wizard, 'Check your league', { league: name });
    await expect(wizard.getByRole('button', { name: /^Picking/ })).toContainText('Spin a wheel for a school');
    await finish(wizard, page, name);
    const saved = async () => (await db.query('select id, draft_wheel, wheel_ready_only, pool_limit from leagues where name = $1', [name])).rows[0];
    const { id, ...made } = await saved();
    expect(made).toEqual({ draft_wheel: 'school', wheel_ready_only: true, pool_limit: 'division:I' });

    const { rows } = await db.query('select id from league_members where league_id = $1', [id]);
    await addTeam(db, { id }, await addPlayer(db, 'Jo'), 'Jo Team');
    const draft = await visit(`/leagues/${rows[0].id}/draft-list`, host);
    await draft.route('**/functions/v1/discord-league', (r) => r.fulfill({ json: { ok: true } }));
    await draft.getByRole('button', { name: /Spin a wheel for a school/ }).click();
    await draft.getByRole('option', { name: /gymnast/ }).last().click();
    await expect.poll(async () => (await saved()).draft_wheel).toBe('gymnast');
    await expect(draft.getByText('The wheel picks for everyone')).toBeVisible();
    await expect(draft.getByText('Draft pool: Division I only. You can change it in League settings.')).toBeVisible();
    const leaveOut = draft.getByRole('switch', { name: /^Leave out injured gymnasts/ });
    await expect(leaveOut).toBeChecked();
    await leaveOut.click();
    await expect.poll(async () => (await saved()).wheel_ready_only).toBe(false);
    await expect(leaveOut).not.toBeChecked();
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
    await expect(top(page).getByText('Added to your team')).toBeVisible({ timeout: 20_000 });

    await seeTips(db, league.host.player, ['draft-deadline:2027', 'host-news:2026-12', 'switcher-tour']);
    const again = await visit(`/leagues/${league.host.id}/draft-list`, league.host.player);
    await seeTipsAgain(again, db, league.host.player, ['draft-deadline:2027', 'host-news:2026-12', 'switcher-tour']);
    const guide = again.getByRole('dialog');
    await expect(guide.getByText('It’s a wheelie draft')).toBeVisible();
    await expect(guide.getByText('Make your draft list')).toHaveCount(0);
    if (process.env.SHOTS) await again.waitForTimeout(600);
    await shot(again, 'guide');
    await guide.getByRole('button', { name: 'Got it' }).click();
    await expect(guide).toHaveCount(0);
});

test('at the school the wheel lands on, you can pick someone who’s injured or sat out last season', async ({ visit, db }, info) => {
    const shot = (page: Page, name: string) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-out-${name}.png` });
    // The last ones at their school, so other tests don't meet them.
    const { rows } = await db.query(`select g.*, g.first_name || ' ' || g.last_name as name, t.short_name from gymnasts g join ncaa_teams t on t.id = g.ncaa_team_id where g.id in (299, 289, 9) order by g.id desc`);
    const [hurt, idle, well] = rows;
    try {
        await db.query(`update gymnasts set injury_status = 'short_term' where id = $1`, [hurt.id]);
        await db.query(`update gymnasts set class_year = 'JR', vault_avg = null, bars_avg = null, beam_avg = null, floor_avg = null where id = $1`, [idle.id]);
        const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, draft_wheel: 'school', wheel_ready_only: true, pool_limit: `school:${well.short_name}` });
        await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
        for (const [i, g] of rows.entries()) await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, $2, $3)', [league.host.id, g.id, i + 1]);
        const page = await visit(`/leagues/${league.host.id}/draft-list`, league.host.player);
        for (const g of rows) await expect(page.getByText(g.name).first()).toBeVisible();
        await expect(page.getByRole('switch', { name: /^Leave out injured gymnasts/ })).toHaveCount(0);
        await fitsAcross(page);
        await shot(page, 'list');
        await page.getByRole('button', { name: 'Start draft' }).click();
        await page.getByRole('button', { name: 'Start now' }).click();
        await spin(page).click();
        await expect(wheel(page)).toHaveCount(0, { timeout: 20_000 });
        const search = page.getByRole('searchbox').or(page.getByPlaceholder(/Search/)).first();
        for (const g of rows) {
            await search.fill(g.name);
            await expect(page.getByRole('button', { name: new RegExp(`^Draft ${g.name}`) }).first()).toBeVisible();
        }
        await search.fill(hurt.name);
        await fitsAcross(page);
        await shot(page, 'pick');
        await page.getByRole('button', { name: new RegExp(`^Draft ${hurt.name}`) }).first().click();
        await page.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
        await expect.poll(async () => (await db.query('select gymnast_id from live_draft_picks where league_id = $1 and n = 0', [league.id])).rows[0]?.gymnast_id).toBe(hurt.id);
    } finally {
        for (const g of [hurt, idle])
            await db.query('update gymnasts set injury_status = $2, class_year = $3, vault_avg = $4, bars_avg = $5, beam_avg = $6, floor_avg = $7 where id = $1', [g.id, g.injury_status, g.class_year, g.vault_avg, g.bars_avg, g.beam_avg, g.floor_avg]);
    }
});

test('someone in spec mode sees the spin', async ({ visit, db }, info) => {
    // The database's clock keeps running, so a fixed time is long past late in a full run, and the page then asks once a minute.
    const soon = (await db.query(`select clock_timestamp() + interval '5 minutes' as at`)).rows[0].at;
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, draft_wheel: 'school', autodraft_start_at: soon });
    await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    const code = league.id.toString(16).padStart(16, 'b');
    await db.query('insert into draft_watch_links (league_id, code) values ($1, $2)', [league.id, code]);
    const hana = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    const fan = await visit(`/watch/${code}`, await addPlayer(db, 'Fan'));
    await expect(fan.getByText('Spin a wheel for a school')).toBeVisible();
    await hana.getByRole('button', { name: 'Start draft' }).click();
    await hana.getByRole('button', { name: 'Start now' }).click();
    await expect(spin(hana)).toBeVisible();
    await fan.reload(); // more than 15 minutes after the draft's start time, this page only looks once a minute until it starts
    await expect(fan.getByRole('region', { name: 'On the clock' })).toContainText('is up', { timeout: 20_000 });
    await spin(hana).click();
    await expect(wheel(fan)).toBeVisible({ timeout: 20_000 });
    await expect(spin(fan)).toHaveCount(0);
    await expect(fan.locator('.sw-mini')).toBeHidden(); // one wheel at a time
    // Where it lands isn't on the page before it stops.
    await expect(fan.locator('.ld-news')).toContainText('is spinning');
    if (process.env.SHOTS) await fan.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-spec-watching.png` });
    await expect(fan.locator('.ld-news')).toContainText('spun', { timeout: 15_000 });
    await expect(wheel(fan)).toHaveCount(0);
    await fitsAcross(fan);
    if (process.env.SHOTS) await fan.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-spec.png` });
});

test('in a slow draft, everyone sees the wheel turn, also when the pick is in before their page hears about it', async ({ visit, db }) => {
    test.setTimeout(120_000);
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, slow_draft: true, draft_wheel: 'school', autodraft_start_at: await minutesAhead(db, 30) });
    const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    await db.query(`insert into league_discord (league_id, status, channel_id, guild_id) values ($1, 'closed', '9', '1')`, [league.id]);
    const picks = async () => Number((await db.query('select n from live_drafts where league_id = $1', [league.id])).rows[0].n);
    const hana = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    await hana.getByRole('button', { name: 'Start early' }).click();
    await hana.getByRole('button', { name: 'Start now' }).click();
    await expect(spin(hana)).toBeVisible();

    // From here Jo's page only asks again in 30 seconds.
    const jo = await visit(`/leagues/${other.id}/draft`, other.player);
    await expect(jo.getByRole('region', { name: 'On the clock' })).toContainText('hasn’t spun yet');
    await spin(hana).click();
    await expect(wheel(hana)).toHaveCount(0, { timeout: 20_000 });
    await hana.getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).first().click();
    await hana.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
    await expect.poll(picks).toBe(1);

    await expect(wheel(jo)).toBeVisible({ timeout: 40_000 });
    await expect(spin(jo)).toHaveCount(0);
    // Her pick waits until the wheel has stopped, and so does Jo's turn.
    await expect(jo.locator('.ld-news')).toContainText('is spinning');
    await expect(spin(jo)).toBeVisible({ timeout: 15_000 });
    await fitsAcross(jo);
});
