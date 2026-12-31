import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, test } from './fixtures';
import { categories, finish, heading, next, pickDraft, toPage } from './wizard';

test.use({ moment: 'preseason' });

const LIVE = { draft_style: 'live', draft_order: 'snake', random_draft_order: false, roster_size: 5, up_count: 2, count_score: 1, autodraft_start_at: '2026-12-28T17:00:00Z' };
const KINDS = ['class:SR', 'class:JR', 'events:4'];
const needs = (page: Page) => page.getByRole('group', { name: 'Your team still needs' });
const shots = (info: any) => (page: Page, name: string) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-every-${name}.png` });

test('a host asks every team for one of each', async ({ visit, db }, info) => {
    const shot = shots(info);
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    await page.route('**/functions/v1/discord-league', (r) => r.fulfill({ json: { ok: true } }));
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await pickDraft(wizard, 'We already drafted');
    await toPage(wizard, 'Did your draft have any rules?');
    await expect(wizard.locator('summary', { hasText: 'A theme for each round' })).toHaveCount(0);
    for (let i = 0; i < 2; i++) await wizard.getByRole('button', { name: /Back/ }).click();
    await pickDraft(wizard, 'Autodraft');
    await toPage(wizard, 'Who can be drafted?');
    await wizard.locator('summary', { hasText: 'Limits' }).click();
    await expect(wizard.getByText('You can change it until')).toHaveCount(0);
    await wizard.getByRole('radio', { name: /Every team has one of each/ }).check();
    expect(await problems(page, 'Limits')).toEqual([]);
    await shot(page, 'pool');
    // It can't go with types of gymnasts, and says so.
    await wizard.locator('summary', { hasText: 'Gymnasts' }).click();
    await wizard.getByRole('radio', { name: /^Only certain gymnasts/ }).check();
    await expect(page.locator('.pp').getByText('Doesn’t work with one of each on every team, under Limits.')).toBeVisible();
    await expect(page.locator('.pp').getByRole('checkbox', { name: 'Freshmen' })).toHaveCount(0);
    await page.locator('.pp').getByRole('button', { name: 'Done' }).click();
    await wizard.getByRole('radio', { name: 'No limits' }).check();
    await categories(wizard, { Type: ['Freshmen'] });
    await expect(wizard.getByText('Doesn’t work with freshmen only').first()).toBeVisible();
    await wizard.getByRole('radio', { name: 'Anyone' }).check();
    // Nor with one per school or a theme for each round.
    await wizard.getByRole('radio', { name: /one gymnast per school/ }).check();
    await wizard.locator('summary', { hasText: 'A theme for each round' }).click();
    await wizard.getByRole('radio', { name: /^You pick a theme/ }).check();
    await expect(wizard.getByRole('radio', { name: /Every team has one of each/ })).toBeDisabled();
    await wizard.getByRole('radio', { name: 'No themes' }).check();
    await wizard.getByRole('radio', { name: /Every team has one of each/ }).check();
    await expect(wizard.getByRole('radio', { name: /one gymnast per school/ })).not.toBeChecked();
    await expect(wizard.getByRole('radio', { name: /^You pick a theme/ })).toBeDisabled();
    await toPage(wizard, 'What does every team need?');
    await expect(wizard.getByRole('button', { name: /^Next/ })).toBeDisabled();
    for (const kind of ['All-arounder', 'Senior', 'Junior']) await wizard.getByRole('checkbox', { name: kind }).check();
    await expect(wizard.getByText(/^3 of \d+ spots set/)).toBeVisible();
    await fitsAcross(page);
    expect(await problems(page, 'What every team needs')).toEqual([]);
    await shot(page, 'needs');
    await next(wizard);
    await heading(wizard, 'How do teams compete?');
    const name = `Shopping Club ${info.project.name}`;
    await toPage(wizard, 'Check your league', { league: name });
    await expect(wizard.getByRole('button', { name: /^Every team has/ })).toContainText('Junior, Senior, All-arounder');
    await shot(page, 'check');
    await finish(wizard, page, name);
    const { rows } = await db.query('select every_team from leagues where name = $1', [name]);
    expect(rows[0].every_team).toEqual(['class:JR', 'class:SR', 'events:4']);
});

test('the live draft shows what you need and who fills it', async ({ visit, db }, info) => {
    test.setTimeout(120_000);
    const shot = shots(info);
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, every_team: KINDS });
    const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    const jo = await visit(`/leagues/${other.id}/draft`, other.player);
    await expect(page.getByRole('region', { name: 'Live draft' }).getByText('2 of 2')).toBeVisible();
    // A wheel can't go with it, so the host isn't offered one.
    await expect(page.getByText('Picking', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Start draft' }).click();
    await expect(needs(page)).toContainText('You still need:');
    await fitsAcross(page);
    expect(await problems(page, 'Live draft with one of each')).toEqual([]);
    await shot(page, 'draft');

    const pick = async (at: Page) => {
        await at.getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).first().click();
        await at.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
    };
    // A chip leaves only gymnasts who fit it, and goes away once she's on the team.
    await needs(page).getByRole('button', { name: 'Senior' }).click();
    await pick(page);
    await expect(needs(jo)).toBeVisible();
    await expect.poll(async () => (await roster(db, league.host)).length).toBe(1);
    const { rows } = await db.query('select g.class_year from roster_gymnasts r join gymnasts g on g.id = r.gymnast_id where r.league_member_id = $1', [league.host.id]);
    expect(rows[0].class_year).toMatch(/SR/);
    await expect(needs(page).getByRole('button', { name: 'Senior' })).toHaveCount(0);

    // The team list says who fills what.
    await page.getByRole('tab', { name: /team/i }).first().click();
    const list = page.getByRole('region', { name: 'One of each' });
    await expect(list).toContainText('1/3');
    await fitsAcross(page);
    await shot(page, 'team');
});

test('league info, the invite page and the draft list know the rule', async ({ visit, db }, info) => {
    const shot = shots(info);
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, every_team: KINDS });
    const page = await visit(`/leagues/${league.host.id}/info`, league.host.player);
    await expect(page.getByText(/One of each: a senior, a junior and an all-arounder/)).toBeVisible();
    await fitsAcross(page);
    const joining = await visit(`/join/${league.join_code}`, await addPlayer(db, 'New'));
    await expect(joining.getByText(/One of each: a senior, a junior and an all-arounder/)).toBeVisible();

    const list = await visit(`/leagues/${league.host.id}/draft-list`, league.host.player);
    await expect(list.getByText(/^Every team needs a senior, a junior and an all-arounder\. When the site picks/)).toBeVisible();
    await shot(list, 'list');
});

test('a host changes the list in League settings, until the draft starts', async ({ visit, db }, info) => {
    const shot = shots(info);
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, every_team: KINDS });
    const page = await visit(`/leagues/${league.host.id}/info`, league.host.player);
    await page.getByRole('button', { name: /settings/i }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText('Draft', { exact: true }).click();
    await expect(dialog.locator('summary', { hasText: 'Limits' })).toBeVisible();
    if (await dialog.getByRole('checkbox', { name: 'Junior' }).isHidden()) await dialog.locator('summary', { hasText: 'Limits' }).click(); // it may be open already
    await dialog.getByRole('checkbox', { name: 'Junior' }).uncheck();
    await shot(page, 'settings');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect.poll(async () => (await db.query('select every_team from leagues where id = $1', [league.id])).rows[0].every_team).toEqual(['class:SR', 'events:4']);
});

test('practice drafts follow the rule too', async ({ visit, db }) => {
    test.setTimeout(120_000);
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, every_team: KINDS, autodraft_start_at: '2026-12-29T17:00:00Z' });
    await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    const page = await visit(`/leagues/${league.host.id}/draft/practice`, league.host.player);
    await page.getByRole('button', { name: /^Start/ }).click();
    await expect(needs(page)).toContainText('You still need:', { timeout: 30_000 });
});

test('when every pick left has to fill a spot, only those gymnasts show', async ({ visit, db }, info) => {
    const shot = shots(info);
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, every_team: ['class:SO', 'class:JR', 'class:SR'] });
    const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    // Two freshmen each, so the last three picks have to be the other years.
    const fr = (await db.query("select id from gymnasts where active and injury_status = 'healthy' and class_year = 'FR' order by id limit 4")).rows.map((r: any) => r.id);
    for (const [n, team] of [league.host, other].entries())
        await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) select $1, x, i from unnest($2::bigint[]) with ordinality u(x, i)', [team.id, fr.filter((_: number, i: number) => i % 2 === n)]);
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    await page.getByRole('button', { name: 'Start draft' }).click();
    await page.getByRole('button', { name: 'Start now' }).click();
    await expect(needs(page)).toContainText('You still need:');
    for (let i = 0; i < 4; i++) await db.query('select live_draft_autopick($1)', [league.id]);
    await expect(needs(page)).toContainText('Your last 3 picks have to fill these spots:');
    // The site took over while the test picked.
    await page.getByRole('button', { name: 'Turn off autopick' }).click();
    await expect(page.getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).first()).toBeVisible();
    const { rows } = await db.query("select first_name || ' ' || last_name as name from gymnasts where active and class_year = 'FR'");
    const names = new Set(rows.map((r: any) => r.name));
    for (const b of await page.getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).all()) expect(names.has((await b.getAttribute('aria-label') ?? '').replace('Draft ', ''))).toBe(false);
    await fitsAcross(page);
    await shot(page, 'last');
});

test('gymnasts who are held for other teams say so', async ({ visit, db }, info) => {
    const shot = shots(info);
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, every_team: ['transfers'] });
    await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    await page.getByRole('button', { name: 'Start draft' }).click();
    await page.getByRole('button', { name: 'Start now' }).click();
    await expect(needs(page)).toBeVisible();
    // Only two transfers in this league: the host takes one, so the other is Jo's.
    const ids = (await db.query("select id, first_name || ' ' || last_name as name from gymnasts where active and injury_status = 'healthy' order by vault_avg desc nulls last, id limit 2")).rows;
    await db.query('update every_team_lists set ids = $2, masks = $3 where league_id = $1', [league.id, ids.map((r: any) => r.id), [1, 1]]);
    await page.reload();
    await page.getByPlaceholder(/search/i).first().fill(ids[0].name);
    await page.getByRole('button', { name: `Draft ${ids[0].name}` }).click();
    await page.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
    await expect.poll(async () => (await roster(db, league.host)).length).toBe(1);
    // Jo's two turns: neither takes the last one.
    const plain = (await db.query('select id from gymnasts where active and id <> all ($1) order by id desc limit 2', [ids.map((r: any) => r.id)])).rows;
    const jo = (await db.query('select id from league_members where league_id = $1 and id <> $2', [league.id, league.host.id])).rows[0].id;
    for (const [i, g] of plain.entries()) await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, $2, $3)', [jo, g.id, i + 1]);
    for (let i = 0; i < 2; i++) await db.query('select live_draft_autopick($1)', [league.id]);
    await page.getByPlaceholder(/search/i).first().fill('Archer');
    const held = page.getByRole('button', { name: `${ids[1].name} is held for other teams` });
    await expect(held).toBeVisible();
    await shot(page, 'held');
    await held.click();
    await expect(page.getByText('The transfers left are being held for teams that still need one.')).toBeVisible();
});

test.describe('in the season', () => {
test.use({ moment: 'season' });
test('a trade request says when it would leave you without one', async ({ visit, db }, info) => {
    const shot = shots(info);
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { up_count: 1, count_score: 1, trade_mode: 'no_trades', draft_style: 'previously_drafted' });
    const ids = (await db.query(`(select id from gymnasts where active and injury_status = 'healthy' and class_year = 'SR' order by id limit 2) union all
        (select distinct on (class_year) id from gymnasts where active and injury_status = 'healthy' and class_year in ('FR', 'SO', 'JR') order by class_year, id)`)).rows.map((r: any) => r.id);
    await addGymnasts(db, league.host, ids);
    // The league drafted before the season, which this test skips.
    await db.query(`set session_replication_role = replica; update leagues set draft_style = 'autodraft', autodraft_completed_at = '2026-12-28T17:00:00Z', every_team = '{freshmen,class:SO,class:JR,class:SR}' where id = ${league.id}; set session_replication_role = origin`);
    const team = (await db.query(`select g.first_name || ' ' || g.last_name as name, g.class_year as year, count(*) over (partition by g.class_year)::int as n
        from roster_gymnasts r join gymnasts g on g.id = r.gymnast_id where r.league_member_id = $1`, [league.host.id])).rows;
    const [drop, twice] = [team.find((g: any) => g.n === 1), team.find((g: any) => g.n === 2)];
    const free = (await db.query(`select first_name || ' ' || last_name as name from gymnasts g where active and class_year = $2 and injury_status = 'healthy'
        and not exists (select 1 from roster_gymnasts r where r.league_id = $1 and r.gymnast_id = g.id) order by id limit 1`, [league.id, twice.year])).rows[0];
    const trades = await visit(`/leagues/${league.host.id}/trades`, league.host.player);
    await trades.getByRole('button', { name: 'Request a trade' }).first().click();
    const dialog = trades.getByRole('dialog');
    await dialog.getByPlaceholder(/search/i).fill(free.name);
    await dialog.locator('.tr-pick', { hasText: free.name }).click();
    await dialog.getByRole('button', { name: 'Next', exact: true }).click();
    await dialog.getByRole('group', { name: 'Gymnasts to drop' }).getByRole('button', { name: `Drop ${drop.name}` }).click();
    await expect(dialog.getByText(/^This would leave your team without a /)).toBeVisible();
    await fitsAcross(trades);
    await shot(trades, 'trade');
});
});
