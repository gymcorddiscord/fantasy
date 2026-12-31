import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';
import { categories, finish, next, toPage } from './wizard';

test.use({ moment: 'preseason' });

// Made-up data: gymnast 4, 8, 12... are the 75 freshmen. "Conference 1" is Cedarville, Fernhill and Ironside, 90 gymnasts.
const SHOTS = process.env.SHOTS;

test('a host limits the pool while creating a league', async ({ visit, db }, info) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    const shot = (name: string) => SHOTS && page.screenshot({ path: `${SHOTS}/${info.project.name}-${name}.png` });
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await toPage(wizard, 'Who can be drafted?');
    // Nothing is limited until something is picked.
    await expect(wizard.locator('summary', { hasText: 'Gymnasts' })).toContainText('Anyone');
    await expect(wizard.getByText(/enough for/)).toHaveCount(0);
    await shot('1-off');
    await wizard.locator('summary', { hasText: 'Gymnasts' }).click();
    await categories(wizard, { Type: ['Freshmen'] });
    await expect(wizard.getByText('75 freshmen, enough for 3 teams of 20.')).toBeVisible();
    await expect(wizard.getByRole('link', { name: 'Request it in feedback' })).toHaveAttribute('href', '#/feedback');
    await wizard.getByRole('link', { name: 'Request it in feedback' }).scrollIntoViewIfNeeded();
    await shot('2-freshmen');

    // Freshmen from one conference: too few, and it says how many are missing while the list is still open.
    await wizard.getByRole('button', { name: 'Freshmen', exact: true }).click();
    // On phones it fills the screen, over the form.
    const schools = page.locator('.pp');
    await schools.getByRole('tab', { name: 'Conference' }).click();
    await schools.getByLabel('Conference 1', { exact: true }).check();
    await expect(schools.getByRole('status').last()).toHaveText(/^Conference 1 gymnasts who are freshmen \d+ freshmen, you need 40$/);
    await shot('3-choose');
    await fitsAcross(page);
    await expect(wizard.getByRole('button', { name: /^Next/, includeHidden: true })).toBeDisabled();
    // A division has all of a conference's schools, so it says so and there's nothing to tick.
    await schools.getByRole('tab', { name: 'Division' }).click();
    await schools.getByLabel('Division II', { exact: true }).check();
    await schools.getByRole('tab', { name: 'Conference' }).click();
    await expect(schools.getByRole('checkbox', { name: 'Conference 2' })).toHaveCount(0);
    await expect(schools.getByText('In Division II', { exact: true }).first()).toBeVisible();
    await schools.getByRole('tab', { name: 'Division' }).click();
    await schools.getByLabel('Division II', { exact: true }).uncheck();
    await schools.getByRole('button', { name: 'Done' }).click();
    await expect(schools).toHaveCount(0);
    await categories(wizard, { Type: ['Freshmen'] }, false);
    await expect(wizard.getByText('90 gymnasts, enough for 4 teams of 20.')).toBeVisible();
    await shot('4-conference');
    await fitsAcross(page);

    // A team size the pool can't fill stops here.
    await toPage(wizard, 'How do teams score?');
    await wizard.getByText('Set your own numbers').click();
    await wizard.getByLabel('Gymnasts per team', { exact: true }).fill('50');
    await wizard.getByLabel('Gymnasts per team', { exact: true }).blur();
    await expect(wizard.getByText('There are only 90 Conference 1 gymnasts, and 2 teams of 50 need 100. Let more gymnasts in, or have 45 or fewer gymnasts per team.')).toBeVisible();
    await expect(wizard.getByRole('button', { name: /^Next/ })).toBeDisabled();
    await wizard.getByRole('button', { name: /^Standard/ }).click();
    await next(wizard);
    await toPage(wizard, 'Check your league');
    await expect(wizard.getByRole('button', { name: /^Draft pool/ })).toContainText('Conference 1');
    await finish(wizard, page, 'Chalk Club');
    const { rows } = await db.query('select pool_limit from leagues where commissioner_id = $1', [host.id]);
    expect(rows).toEqual([{ pool_limit: 'conference:Conference 1' }]);
});

test('a league made without it has no limit', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z' });
    const page = await visit(`/leagues/${league.host.id}/info`, league.host.player);
    await expect(page.getByText('Any active gymnast who isn\'t on a team')).toBeVisible();
    await expect(page.getByText(/draft pool is/)).toHaveCount(0);
});

test('the host turns it on in League settings, and a player’s list follows', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z' });
    const team = await addTeam(db, league, await addPlayer(db, 'Player'));
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, 1, 1), ($1, 4, 2)', [team.id]);

    const page = await visit(`/leagues/${league.host.id}/info?settings=league`, league.host.player);
    const settings = page.getByRole('dialog');
    await settings.getByRole('tab', { name: 'Draft', exact: true }).click();
    await settings.locator('summary', { hasText: 'Gymnasts' }).click();
    await categories(settings, { Type: ['Freshmen'] });
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-5-settings.png` });
    await settings.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Freshmen only. Waivers and trades follow this too.')).toBeVisible();
    if (SHOTS) {
        await page.getByText('Freshmen only. Waivers and trades').scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${SHOTS}/${info.project.name}-6-info.png` });
    }

    const theirs = await visit(`/leagues/${team.id}`, team.player);
    await expect(theirs.getByText('so 1 gymnast from your list isn’t shown')).toBeVisible();
    await theirs.getByRole('button', { name: 'Add gymnasts' }).click();
    const picker = theirs.locator('.dl-find');
    await expect(picker.getByText('This league’s draft pool is freshmen only.')).toBeVisible();
    // The best freshmen who aren't on the list yet, and no one else.
    await expect(picker.locator('.tr-g__name').first()).toHaveText('Hope Archer');
    if (SHOTS) await theirs.screenshot({ path: `${SHOTS}/${info.project.name}-7-picker.png` });
    await picker.getByPlaceholder('Search by name or school').fill('Ada Archer');
    await expect(picker.getByText('Ada Archer')).toHaveCount(0);
    await picker.getByRole('button', { name: 'Paste a list' }).click();
    const paste = theirs.getByRole('dialog', { name: 'Paste a list' });
    await paste.getByRole('textbox').fill('Ada Archer\nHope Archer');
    await paste.getByRole('button', { name: 'Add to my list' }).click();
    await paste.getByRole('button', { name: /Add 1 / }).click();
    await expect.poll(async () => (await db.query('select gymnast_id from draft_list_entries where league_member_id = $1 order by rank, gymnast_id', [team.id])).rows.map((r) => Number(r.gymnast_id))).toEqual([1, 4, 8]);
});

test('a live draft only offers the pool', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2027-01-05T01:00:00Z', pool_limit: 'conference:Conference 1' });
    await addTeam(db, league, await addPlayer(db, 'Player'));
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    await page.getByRole('button', { name: /^Start/ }).click();
    await page.getByRole('button', { name: 'Start now' }).click();
    const pool = page.locator('.tr-fa');
    await expect(pool.getByText('This league’s draft pool is Conference 1 only.')).toBeVisible();
    await expect(pool.locator('.tr-g__name').first()).toHaveText('Cleo Archer');
    expect(new Set(await pool.locator('.tr-g__school').allTextContents())).toEqual(new Set(['Cedarville', 'Fernhill', 'Ironside']));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-8-live.png` });
});

test('an invite to a league its pool can’t grow says it’s full', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 30, pool_limit: 'freshmen' });
    const page = await visit(`/join/${league.join_code}`, await addPlayer(db, 'Second'));
    await expect(page.getByText('Freshmen only')).toBeVisible();
    await expect(page.getByText('1 of 2 spots taken')).toBeVisible();
    await addTeam(db, league, await addPlayer(db, 'Quick'));
    const late = await visit(`/join/${league.join_code}`, await addPlayer(db, 'Late'));
    await expect(late.getByRole('heading', { name: `${league.name} is full` })).toBeVisible();
});

test('combined limits read well everywhere, and turning them off clears them', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2027-01-05T01:00:00Z', roster_size: 5, up_count: 3, count_score: 2 });
    await addTeam(db, league, await addPlayer(db, 'Player'));
    const page = await visit(`/leagues/${league.host.id}/info?settings=league`, league.host.player);
    const settings = page.getByRole('dialog');
    await settings.getByRole('tab', { name: 'Draft', exact: true }).click();
    await settings.locator('summary', { hasText: 'Gymnasts' }).click();
    await settings.locator('summary', { hasText: 'Limits' }).click();
    await settings.getByRole('radio', { name: /^Only certain gymnasts/ }).check();
    const schools = page.locator('.pp');
    await schools.getByRole('tab', { name: 'Conference' }).click();
    await schools.getByLabel('Conference 2', { exact: true }).check();
    await schools.getByRole('tab', { name: 'Division' }).click();
    await schools.getByLabel('Division I', { exact: true }).check();
    await schools.getByRole('button', { name: 'Done' }).click();
    await settings.getByLabel('Only one gymnast per school').check();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-9-combined.png` });
    await fitsAcross(page);
    await settings.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Division I and Conference 2 only, with one gymnast per school on each team.')).toBeVisible();
    expect((await db.query('select pool_limit from leagues where id = $1', [league.id])).rows[0].pool_limit).toBe('division:I+conference:Conference 2+one_per_school');

    await page.goto(`/fantasy/#/leagues/${league.host.id}/trades?tab=history`);
    await expect(page.getByText('from everyone to Division I and Conference 2 only, with one gymnast per school')).toBeVisible();

    await page.goto(`/fantasy/#/leagues/${league.host.id}/info?settings=league`);
    await settings.getByRole('tab', { name: 'Draft', exact: true }).click();
    const row = settings.locator('summary', { hasText: 'Gymnasts' });
    const limits = settings.locator('summary', { hasText: 'Limits' });
    await expect(row).toContainText('Division I and Conference 2');
    await expect(limits).toContainText('One per school');
    await row.click();
    await limits.click();
    await expect(settings.getByRole('button', { name: 'Division I and Conference 2' })).toBeVisible();
    await settings.getByRole('radio', { name: 'Anyone' }).check();
    await settings.getByRole('radio', { name: 'No limits' }).check();
    await expect(row).toContainText('Anyone');
    await expect(limits).toContainText('None');
    await settings.getByRole('button', { name: 'Save changes' }).click();
    await expect.poll(async () => (await db.query('select pool_limit from leagues where id = $1', [league.id])).rows[0].pool_limit).toBeNull();
});

test('a league with a list of gymnasts shows only those, and says so', async ({ visit, db }, info) => {
    const list = Array.from({ length: 30 }, (_, i) => 4 + i * 2);
    const only = `only:${list.join(',')}`;
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2026-12-30T17:00:00Z', roster_size: 10, up_count: 5, count_score: 3, pool_limit: only });
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, 4, 1), ($1, 5, 2)', [league.host.id]);
    const join = await visit(`/join/${league.join_code}`, await addPlayer(db, 'Second'));
    await expect(join.getByText('A list of 30 gymnasts')).toBeVisible();
    if (SHOTS) await join.screenshot({ path: `${SHOTS}/${info.project.name}-10-list-join.png` });

    const page = await visit(`/leagues/${league.host.id}`, league.host.player);
    await expect(page.getByText('This league’s draft pool is a list of 30 gymnasts, so 1 gymnast from your list isn’t shown.')).toBeVisible();
    await page.getByRole('button', { name: 'Add gymnasts' }).click();
    const picker = page.locator('.dl-find');
    await expect(picker.getByText('This league’s draft pool is a list of 30 gymnasts.')).toBeVisible();
    await picker.getByPlaceholder('Search by name or school').fill('Ada Archer');
    await expect(picker.getByText('Ada Archer')).toHaveCount(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-11-list-picker.png` });

    // Changing something else keeps the list, and off and on again brings it back.
    await page.goto(`/fantasy/#/leagues/${league.host.id}/info?settings=league`);
    const settings = page.getByRole('dialog');
    await settings.getByRole('tab', { name: 'Draft', exact: true }).click();
    const row = settings.locator('summary', { hasText: 'Gymnasts' });
    await expect(row).toContainText('Your list of 30');
    await row.click();
    await settings.locator('summary', { hasText: 'Limits' }).click();
    await expect(settings.getByRole('radio', { name: /^Only gymnasts on my list/ })).toBeChecked();
    await settings.getByRole('radio', { name: 'Anyone' }).check();
    await expect(row).toContainText('Anyone');
    await settings.getByRole('radio', { name: /^Only gymnasts on my list/ }).check();
    await expect(settings.getByText('30 gymnasts, enough for 3 teams of 10.')).toBeVisible();
    await settings.getByLabel('Only one gymnast per school').check();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-12-list-settings.png` });
    await settings.getByRole('radio', { name: 'No limits' }).check();
    await fitsAcross(page);
    await expect(settings.getByRole('button', { name: 'Save changes' })).toBeDisabled();
});

test('a host picks schools, and players can see which', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z', roster_size: 20 });
    await addTeam(db, league, await addPlayer(db, 'Player'));
    const page = await visit(`/leagues/${league.host.id}/info?settings=league`, league.host.player);
    const shot = (name: string) => SHOTS && page.screenshot({ path: `${SHOTS}/${info.project.name}-${name}.png` });
    const s = page.getByRole('dialog').first();
    await s.getByRole('tab', { name: 'Draft', exact: true }).click();
    await s.locator('summary', { hasText: 'Gymnasts' }).click();
    await s.getByRole('radio', { name: /^Only certain gymnasts/ }).check();
    const schools = page.locator('.pp');
    // Leaving with nothing picked is no limit.
    await schools.getByRole('button', { name: 'Done' }).click();
    await expect(s.getByRole('radio', { name: /^Only certain gymnasts/ })).not.toBeChecked();
    await s.getByRole('radio', { name: /^Only certain gymnasts/ }).check();
    const search = schools.getByRole('searchbox');
    // Types first, with nothing to search for.
    await expect(schools.getByRole('checkbox')).toHaveCount(12);
    await expect(search).toHaveCount(0);
    await schools.getByRole('tab', { name: 'School' }).click();
    await expect(search).toHaveAttribute('placeholder', 'Search 10 schools');
    await search.fill('amb');
    await schools.getByRole('checkbox', { name: 'Amberly' }).check();
    // One school can't fill two teams.
    await expect(schools.getByRole('status').last()).toHaveText('30 gymnasts, you need 40');
    await schools.getByRole('button', { name: 'Done' }).click();
    const row = s.locator('summary', { hasText: 'Gymnasts' });
    await row.click();
    // Folded, the problem is still on the page.
    await expect(s.getByText(/you need 40|2 teams of 20 need 40/)).toBeVisible();
    await row.click();
    await s.getByRole('button', { name: 'Amberly', exact: true }).click();
    // It opens on the tab with the pick.
    await expect(schools.getByRole('tab', { name: 'School' })).toHaveAttribute('aria-selected', 'true');
    await search.fill('');
    for (const x of ['Birchwood', 'Cedarville', 'Dunmore', 'Eastlake']) await schools.getByRole('checkbox', { name: x }).check();
    await shot('schools-picked');
    await fitsAcross(page);
    // Cedarville is in Conference 1, so it's counted with it.
    await schools.getByRole('tab', { name: 'Conference' }).click();
    await schools.getByLabel('Conference 1', { exact: true }).check();
    await schools.getByRole('tab', { name: 'School' }).click();
    await expect(schools.getByRole('checkbox', { name: 'Cedarville' })).toHaveCount(0);
    await expect(schools.getByText('In Conference 1')).toHaveCount(3);
    await schools.getByRole('tab', { name: 'Conference' }).click();
    await schools.getByLabel('Conference 1', { exact: true }).uncheck();
    await schools.getByRole('tab', { name: 'School' }).click();
    await schools.getByRole('checkbox', { name: 'Cedarville' }).check();
    await schools.getByRole('button', { name: 'Done' }).click();
    await expect(s.getByRole('button', { name: '5 schools' })).toBeVisible();
    await expect(s.getByText('150 gymnasts, enough for 7 teams of 20.')).toBeVisible();
    // Off and on again: the picks are still there.
    await s.getByRole('radio', { name: 'Anyone' }).check();
    await expect(s.getByRole('button', { name: '5 schools' })).toHaveCount(0);
    await s.getByRole('radio', { name: /^Only certain gymnasts/ }).check();
    await schools.getByRole('button', { name: 'Done' }).click();
    await expect(s.getByRole('button', { name: '5 schools' })).toBeVisible();
    await shot('schools-settings');
    await s.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Gymnasts from 5 schools only.')).toBeVisible();
    expect((await db.query('select pool_limit from leagues where id = $1', [league.id])).rows[0].pool_limit).toBe('school:Amberly+school:Birchwood+school:Cedarville+school:Dunmore+school:Eastlake');

    const late = await visit(`/join/${league.join_code}`, await addPlayer(db, 'Third'));
    await late.getByRole('button', { name: 'See which schools' }).click();
    const which = late.getByRole('dialog', { name: 'Draft pool' });
    await expect(which.locator('dd')).toHaveText(['Amberly', 'Birchwood', 'Cedarville', 'Dunmore', 'Eastlake']);
    await fitsAcross(late);
    if (SHOTS) await late.screenshot({ path: `${SHOTS}/${info.project.name}-schools-which.png` });
});

test('several types at once: the counts, what they can’t go with, and who can be picked', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z', roster_size: 5, up_count: 3, count_score: 2 });
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, 1, 1), ($1, 3, 2)', [league.host.id]);
    // Gymnasts 1 and 2 have transferred. On this page only: other tests share the gymnasts.
    const facts = { transfers: [1, 2], abroad: [], elite: [] };
    const page = await visit(`/leagues/${league.host.id}/info`, league.host.player);
    await page.route('**/rest/v1/rpc/theme_gymnasts', (r) => r.fulfill({ json: facts }));
    await page.goto(`/fantasy/#/leagues/${league.host.id}/info?settings=league`);
    const s = page.getByRole('dialog').first();
    await s.getByRole('tab', { name: 'Draft', exact: true }).click();
    const row = s.locator('summary', { hasText: 'Gymnasts' });
    await row.click();
    await s.locator('summary', { hasText: 'Limits' }).click();
    const [certain, list, one] = [/^Only certain gymnasts/, /^Only gymnasts on my list/, /^Only one gymnast per school/].map((name) => s.getByRole('radio', { name }));

    // Freshmen or transfers: being one is enough.
    await certain.check();
    const pp = page.locator('.pp');
    await pp.getByLabel('Freshmen', { exact: true }).check();
    await expect(pp.getByRole('status').last()).toContainText('75 freshmen, enough for');
    await pp.getByLabel('Transfers', { exact: true }).check();
    await expect(pp.getByRole('status').last()).toContainText('77 gymnasts, enough for');
    await pp.getByRole('tab', { name: 'Conference' }).click();
    await pp.getByLabel('Conference 1', { exact: true }).check();
    await expect(pp.getByText('Conference 1 gymnasts who are freshmen or transfers')).toBeVisible();
    await fitsAcross(page);
    await pp.getByRole('button', { name: 'Done' }).click();
    await expect(row).toContainText('Conference 1: freshmen and transfers');

    // Types and one per school: one or the other, and each says why.
    await expect(one).toBeDisabled();
    await categories(s, { Type: ['Freshmen', 'Transfers'] }, false);
    await one.check();
    await s.getByRole('button', { name: 'Conference 1', exact: true }).click();
    await pp.getByRole('tab', { name: 'Type' }).click();
    await expect(pp.getByText('Doesn’t work with one gymnast per school, under Limits.')).toBeVisible();
    await pp.getByRole('button', { name: 'Done' }).click();
    await s.getByRole('radio', { name: 'No limits' }).check();
    await categories(s, { Type: ['Freshmen', 'Transfers'], Conference: [] });
    await s.getByRole('button', { name: /^Conference 1/ }).click();
    await pp.getByRole('tab', { name: 'Conference' }).click();
    await pp.getByLabel('Conference 1', { exact: true }).uncheck();
    await pp.getByRole('button', { name: 'Done' }).click();

    // A list with nobody on it, folded away, is no list. The categories come back when they're chosen again.
    await list.check();
    await expect(certain).not.toBeChecked();
    await row.click();
    await expect(row).toContainText('Anyone');
    await row.click();
    await certain.check();
    await pp.getByRole('button', { name: 'Done' }).click();
    await expect(row).toContainText('Freshmen and transfers');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-types.png` });
    await s.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Freshmen and transfers only. Waivers and trades follow this too.')).toBeVisible();
    expect((await db.query('select pool_limit from leagues where id = $1', [league.id])).rows[0].pool_limit).toBe('any:freshmen,transfers');

    // The Draft tab opened by itself: transfers are there from the start, and nobody else is. 1 stays on the list and 3 is hidden.
    await page.goto(`/fantasy/#/leagues/${league.host.id}`);
    await page.reload();
    await expect(page.getByText('so 1 gymnast from your list isn’t shown')).toBeVisible();
    await page.getByRole('button', { name: 'Add gymnasts' }).click();
    const picker = page.locator('.dl-find');
    await expect(picker.getByText('This league’s draft pool is freshmen and transfers only.')).toBeVisible();
    const find = picker.getByPlaceholder('Search by name or school');
    const names = (await db.query("select first_name || ' ' || last_name as n from gymnasts where id in (2, 3, 4) order by id")).rows.map((r) => r.n);
    for (const [name, there] of [[names[0], 1], [names[1], 0], [names[2], 1]] as const) {
        await find.fill(name);
        await expect(picker.locator('.tr-g__name').filter({ hasText: name })).toHaveCount(there);
    }
    await fitsAcross(page);
});

test('a new league for sophomores and transfers says so, and goes by it', async ({ visit, db }) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    await page.route('**/rest/v1/rpc/theme_gymnasts', (r) => r.fulfill({ json: { transfers: [], abroad: [], elite: [] } }));
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await toPage(wizard, 'Who can be drafted?');
    await wizard.locator('summary', { hasText: 'Gymnasts' }).click();
    await categories(wizard, { Type: ['Sophomores', 'Transfers'] });
    await expect(wizard.locator('summary', { hasText: 'Gymnasts' })).toContainText('Sophomores and transfers');
    await toPage(wizard, 'Name your league');
    await expect(wizard.getByLabel('League name')).toHaveValue(/^Sophomores \+ Transfers/);
    await toPage(wizard, 'Check your league');
    await expect(wizard.getByRole('button', { name: /^Draft pool/ })).toContainText('Sophomores and transfers only');
    await finish(wizard, page, 'Chalk Club');
    expect((await db.query('select pool_limit from leagues where commissioner_id = $1', [host.id])).rows).toEqual([{ pool_limit: 'any:class:SO,transfers' }]);
});
