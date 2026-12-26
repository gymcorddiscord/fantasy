import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'preseason' });

// Made-up data: gymnast 4, 8, 12... are the 75 freshmen. "Conference 1" is Cedarville, Fernhill and Ironside, 90 gymnasts.
const SHOTS = process.env.SHOTS;

test('a host limits the pool while creating a league', async ({ visit, db }, info) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    const shot = (name: string) => SHOTS && page.screenshot({ path: `${SHOTS}/${info.project.name}-${name}.png` });
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await wizard.getByLabel('League name').fill('Rookie Club');
    await wizard.getByLabel('Team name').fill('Host Hawks');
    await wizard.getByRole('button', { name: 'Blue' }).click();
    await wizard.getByRole('button', { name: 'White' }).click();
    const next = wizard.getByRole('button', { name: /^Next/ });
    await next.click();
    await next.click();
    await wizard.getByText('Set your own numbers').click();
    await wizard.getByRole('textbox', { name: 'Gymnasts per team' }).fill('30');
    await wizard.getByRole('textbox', { name: 'Gymnasts per team' }).blur();
    await next.click();
    await wizard.getByRole('button', { name: /^Autodraft/ }).click();

    // One line, with nothing else to read, until it's opened.
    const box = wizard.locator('summary', { hasText: 'Who can be drafted' });
    await expect(box).toHaveText('Who can be draftedAnyone');
    await expect(wizard.getByText('Freshmen only')).toBeHidden();
    await box.scrollIntoViewIfNeeded();
    await shot('1-off');
    await box.click();
    // Nothing is limited until something is picked.
    await expect(wizard.getByText(/enough for/)).toHaveCount(0);
    await wizard.getByRole('checkbox', { name: 'Freshmen only' }).check();
    await expect(wizard.getByText('75 freshmen, enough for 2 teams of 30.')).toBeVisible();
    await expect(wizard.getByRole('link', { name: 'Request it in feedback' })).toHaveAttribute('href', '#/feedback');
    await wizard.getByRole('link', { name: 'Request it in feedback' }).scrollIntoViewIfNeeded();
    await shot('2-freshmen');

    // Freshmen from one conference: too few, and it says how many are missing while the list is still open.
    await wizard.getByRole('checkbox', { name: /^Only some schools/ }).check();
    // On phones it fills the screen, over the form.
    const schools = page.locator('.pp');
    await schools.getByRole('tab', { name: 'Conference' }).click();
    await schools.getByLabel('Conference 1', { exact: true }).check();
    await expect(schools.getByRole('status').last()).toHaveText(/^\d+ freshmen, you need 60$/);
    await shot('3-choose');
    await fitsAcross(page);
    await expect(next).toBeDisabled();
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
    await wizard.getByRole('checkbox', { name: 'Freshmen only' }).uncheck();
    await expect(wizard.getByText('90 gymnasts, enough for 3 teams of 30.')).toBeVisible();
    await box.click();
    await expect(box).toHaveText('Who can be draftedConference 1');
    await box.click();
    await shot('4-conference');
    await fitsAcross(page);

    // A team size the pool can't fill stops here.
    await wizard.getByRole('button', { name: /Back/ }).click();
    await wizard.getByText('Set your own numbers').click();
    await wizard.getByLabel('Gymnasts per team', { exact: true }).fill('50');
    await next.click();
    await expect(wizard.getByText('There are only 90 Conference 1 gymnasts, and 2 teams of 50 need 100. Let more gymnasts in, or have 45 or fewer gymnasts per team.')).toBeVisible();
    await expect(next).toBeDisabled();
    await wizard.getByRole('button', { name: /Back/ }).click();
    await wizard.getByRole('button', { name: /^Standard/ }).click();
    await next.click();
    await next.click();
    await wizard.getByRole('button', { name: /^Create/ }).click();
    await expect(page.getByRole('heading', { name: 'Rookie Club is ready' })).toBeVisible();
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
    await settings.getByText('Who can be drafted').click();
    await settings.getByRole('checkbox', { name: 'Freshmen only' }).check();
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
    await page.getByText('Scoring and rules').click();
    await expect(page.getByText('Freshmen only')).toBeVisible();
    await expect(page.getByText('1 of 2', { exact: true })).toBeVisible();
    await addTeam(db, league, await addPlayer(db, 'Quick'));
    const late = await visit(`/join/${league.join_code}`, await addPlayer(db, 'Late'));
    await expect(late.getByText(`${league.name} is full.`)).toBeVisible();
});

test('combined limits read well everywhere, and turning them off clears them', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2027-01-05T01:00:00Z', roster_size: 5, up_count: 3, count_score: 2 });
    await addTeam(db, league, await addPlayer(db, 'Player'));
    const page = await visit(`/leagues/${league.host.id}/info?settings=league`, league.host.player);
    const settings = page.getByRole('dialog');
    await settings.getByRole('tab', { name: 'Draft', exact: true }).click();
    await settings.getByText('Who can be drafted').click();
    await settings.getByRole('checkbox', { name: /^Only some schools/ }).check();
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
    const row = settings.locator('summary', { hasText: 'Who can be drafted' });
    await expect(row).toContainText('Division I +1, 1 per school');
    await row.click();
    await expect(settings.getByRole('button', { name: 'Division I and Conference 2' })).toBeVisible();
    await settings.getByRole('checkbox', { name: /^Only some schools/ }).uncheck();
    await settings.getByLabel('Only one gymnast per school').uncheck();
    await expect(row).toContainText('Anyone');
    await settings.getByRole('button', { name: 'Save changes' }).click();
    await expect.poll(async () => (await db.query('select pool_limit from leagues where id = $1', [league.id])).rows[0].pool_limit).toBeNull();
});

test('a league with a list of gymnasts shows only those, and says so', async ({ visit, db }, info) => {
    const list = Array.from({ length: 30 }, (_, i) => 4 + i * 2);
    const only = `only:${list.join(',')}`;
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2026-12-30T17:00:00Z', roster_size: 10, up_count: 5, count_score: 3, pool_limit: only });
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, 4, 1), ($1, 5, 2)', [league.host.id]);
    const join = await visit(`/join/${league.join_code}`, await addPlayer(db, 'Second'));
    await join.getByText('Scoring and rules').click();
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
    const row = settings.locator('summary', { hasText: 'Who can be drafted' });
    await expect(row).toContainText('List of 30');
    await row.click();
    await expect(settings.getByRole('checkbox', { name: /^Only gymnasts on my list/ })).toBeChecked();
    await settings.getByRole('checkbox', { name: /^Only gymnasts on my list/ }).uncheck();
    await expect(row).toContainText('Anyone');
    await settings.getByRole('checkbox', { name: /^Only gymnasts on my list/ }).check();
    await expect(settings.getByText('30 gymnasts, enough for 3 teams of 10.')).toBeVisible();
    await settings.getByLabel('Only one gymnast per school').check();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-12-list-settings.png` });
    await settings.getByLabel('Only one gymnast per school').uncheck();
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
    await s.getByText('Who can be drafted').click();
    await s.getByRole('checkbox', { name: /^Only some schools/ }).check();
    const schools = page.locator('.pp');
    // Leaving with nothing picked is no limit.
    await schools.getByRole('button', { name: 'Done' }).click();
    await expect(s.getByRole('checkbox', { name: /^Only some schools/ })).not.toBeChecked();
    await s.getByRole('checkbox', { name: /^Only some schools/ }).check();
    const search = schools.getByRole('searchbox');
    // Divisions first, with nothing to search for.
    await expect(schools.getByRole('checkbox')).toHaveCount(3);
    await expect(search).toHaveCount(0);
    await schools.getByRole('tab', { name: 'School' }).click();
    await expect(search).toHaveAttribute('placeholder', 'Search 10 schools');
    await search.fill('amb');
    await schools.getByRole('checkbox', { name: 'Amberly' }).check();
    // One school can't fill two teams.
    await expect(schools.getByRole('status').last()).toHaveText('30 gymnasts, you need 40');
    await schools.getByRole('button', { name: 'Done' }).click();
    const row = s.locator('summary', { hasText: 'Who can be drafted' });
    await row.click();
    await expect(row).toContainText('Too few gymnasts');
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
    await s.getByRole('checkbox', { name: /^Only some schools/ }).uncheck();
    await expect(s.getByRole('button', { name: '5 schools' })).toHaveCount(0);
    await s.getByRole('checkbox', { name: /^Only some schools/ }).check();
    await schools.getByRole('button', { name: 'Done' }).click();
    await expect(s.getByRole('button', { name: '5 schools' })).toBeVisible();
    await shot('schools-settings');
    await s.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Gymnasts from 5 schools only.')).toBeVisible();
    expect((await db.query('select pool_limit from leagues where id = $1', [league.id])).rows[0].pool_limit).toBe('school:Amberly+school:Birchwood+school:Cedarville+school:Dunmore+school:Eastlake');

    const late = await visit(`/join/${league.join_code}`, await addPlayer(db, 'Third'));
    await late.getByText('Scoring and rules').click();
    await late.getByRole('button', { name: 'See which schools' }).click();
    const which = late.getByRole('dialog', { name: 'Draft pool' });
    await expect(which.locator('dd')).toHaveText(['Amberly', 'Birchwood', 'Cedarville', 'Dunmore', 'Eastlake']);
    await fitsAcross(late);
    if (SHOTS) await late.screenshot({ path: `${SHOTS}/${info.project.name}-schools-which.png` });
});

test('one of each pair: some schools or a list, freshmen or one per school', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z', roster_size: 5, up_count: 3, count_score: 2 });
    const page = await visit(`/leagues/${league.host.id}/info?settings=league`, league.host.player);
    const s = page.getByRole('dialog').first();
    await s.getByRole('tab', { name: 'Draft', exact: true }).click();
    const row = s.locator('summary', { hasText: 'Who can be drafted' });
    await row.click();
    const [some, list, freshmen, one] = [/^Only some schools/, /^Only gymnasts on my list/, 'Freshmen only', /^Only one gymnast per school/].map((name) => s.getByRole('checkbox', { name }));
    await some.check();
    const schools = page.locator('.pp');
    await schools.getByRole('tab', { name: 'Conference' }).click();
    await schools.getByLabel('Conference 1', { exact: true }).check();
    await schools.getByRole('button', { name: 'Done' }).click();
    await freshmen.check();
    await one.check();
    await expect(freshmen).not.toBeChecked();
    await freshmen.check();
    await expect(one).not.toBeChecked();
    // The other pair leaves this one as it is.
    await expect(some).toBeChecked();
    await list.check();
    await expect(some).not.toBeChecked();
    await expect(freshmen).toBeChecked();
    // Nobody on the list: folding it away takes the list off and nothing else.
    await row.click();
    await expect(row).toHaveText('Who can be draftedFreshmen');
    await row.click();
    await expect(list).not.toBeChecked();
    await some.check();
    await schools.getByRole('button', { name: 'Done' }).click();
    await expect(s.getByRole('button', { name: 'Conference 1' })).toBeVisible();
    await s.getByRole('button', { name: 'Save changes' }).click();
    await expect.poll(async () => (await db.query('select pool_limit from leagues where id = $1', [league.id])).rows[0].pool_limit).toBe('freshmen+conference:Conference 1');
});
