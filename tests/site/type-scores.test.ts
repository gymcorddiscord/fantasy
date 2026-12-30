import { addPlayer } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

// Tests side by side share the database, so each project adds a meet of its own (Sunday, Jan 10) and takes it away again.
const host = (project: string) => (project === 'phone' ? 3 : 5);

test('typing a meet’s scores in: just the digits, and they save by themselves', async ({ visit, db, isMobile }, info) => {
    const school = host(info.project.name);
    const names = (await db.query('select short_name from ncaa_teams where id in ($1, $2) order by id', [school, school + 1])).rows.map((r) => r.short_name);
    const clean = async () => {
        await db.query(`delete from scores where meet_date = '2027-01-10' and gymnast_id in (select id from gymnasts where ncaa_team_id in ($1, $2))`, [school, school + 1]);
        await db.query(`delete from ncaa_meet_teams where meet_id in (select id from ncaa_meets where meet_date = '2027-01-10' and host_team_id = $1)`, [school]);
        await db.query(`delete from ncaa_meets where meet_date = '2027-01-10' and host_team_id = $1`, [school]);
    };
    await clean();
    await db.query(`with m as (insert into ncaa_meets (season_year, meet_date, week_number, host_team_id) values (2027, '2027-01-10', 1, $1::bigint) returning id)
        insert into ncaa_meet_teams (meet_id, ncaa_team_id) select id, t from m, unnest(array[$1::bigint, $1::bigint + 1]) t`, [school]);
    const score = async (id: number, event = 'vault') =>
        (await db.query(`select score::float as s from scores where gymnast_id = $1 and event = $2 and meet_date = '2027-01-10'`, [id, event])).rows[0]?.s ?? null;
    const guests = (await db.query(`select id, first_name || ' ' || last_name as name, last_name from gymnasts where ncaa_team_id = $1 order by last_name, first_name`, [school + 1])).rows.map((g) => ({ ...g, id: Number(g.id) }));

    const page = await visit('/admin?week=1', await addPlayer(db, 'Admin', { admin: true }));
    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: info.outputPath('meets.png'), fullPage: true });
    await page.getByRole('button', { name: `${names[1]} at ${names[0]} No scores yet` }).click();
    const box = (n: number, event = 'vault') => page.getByLabel(`${guests[n].name}, ${event}`, { exact: true });
    await page.screenshot({ path: info.outputPath('empty.png'), fullPage: true });
    await box(0).click();
    await page.keyboard.type('9875');
    await page.keyboard.press('Enter');
    await expect(box(0)).toHaveValue('9.875');
    await expect(box(1)).toBeFocused();
    await page.keyboard.type('10');
    await page.keyboard.press('Enter');
    await expect(page.locator('.ss-status')).toHaveText('Saved');
    await expect.poll(() => score(guests[0].id)).toBe(9.875);
    await expect.poll(() => score(guests[1].id)).toBe(10);
    await expect(page.locator('tfoot').first()).toContainText('19.875');

    // A slip is caught, and a low score is pointed out.
    await box(2).fill('98.75');
    await box(2).press('Enter');
    await expect(page.locator('.ss-note')).toContainText('“98.75” isn’t a score');
    await box(2).fill('4.2');
    await box(2).press('Enter');
    await expect(page.locator('.ss-note')).toContainText('4.200 is low. Is it right?');
    await box(2).fill('');
    await box(2).press('Enter');
    await expect(page.locator('.ss-note')).toHaveCount(0);
    await expect.poll(() => score(guests[2].id)).toBe(null);

    // Letters look her up. Phones have a number pad, so there it's for the keyboard only.
    if (!isMobile) {
        const target = guests.find((g) => g.last_name !== guests[0].last_name && guests.filter((x) => x.last_name.startsWith(g.last_name)).length === 1) ?? guests[5];
        await box(0, 'beam').click();
        await page.keyboard.type(target.last_name.toLowerCase());
        await expect(page.getByLabel(new RegExp(`${target.last_name}, beam$`)).and(page.locator(':focus'))).toHaveCount(1);
        await expect(box(0, 'beam')).toHaveValue('');
    }

    // Road to Nationals comes in with another score, which is said out loud, and can be answered.
    await db.query(`insert into scores (gymnast_id, event, season_year, week_number, score, meet_date) values ($1, 'vault', 2027, 1, 9.85, '2027-01-10')
        on conflict (gymnast_id, event, meet_date) where meet_date is not null do update set score = excluded.score`, [guests[0].id]);
    await page.reload();
    await expect(page.locator('.ss-note')).toContainText('9.875 was typed, but Road to Nationals has 9.850, so that counts.');
    await fitsAcross(page);
    await page.screenshot({ path: info.outputPath('sheet.png'), fullPage: true });
    await page.getByRole('button', { name: 'Use 9.875' }).click();
    await expect(box(0)).toHaveValue('9.875');
    await expect(page.locator('.ss-note')).toContainText('9.875 was typed and counts. Road to Nationals has 9.850.');
    await page.getByRole('button', { name: 'Use 9.850' }).click();
    await expect(box(0)).toHaveValue('9.850');
    await expect(page.locator('.ss-note')).toHaveCount(0);

    // After the last gymnast comes the next event.
    await box(guests.length - 1).focus();
    await page.keyboard.press('Enter');
    await expect(box(0, 'bars')).toBeFocused();
    if (isMobile) await page.getByRole('tab', { name: 'Vault' }).click();

    // Leaving in the middle of a score still saves it, and Back returns to the meets.
    await box(3).fill('97');
    await page.goBack();
    await expect.poll(() => score(guests[3].id)).toBe(9.7);
    await expect(page.getByRole('button', { name: `${names[1]} at ${names[0]}` }).first()).toBeVisible();
    await clean();
});

test('a score that didn’t save says so and can be tried again', async ({ visit, db, isMobile }) => {
    test.skip(isMobile, 'the same on phones');
    const page = await visit('/admin?week=2', await addPlayer(db, 'Admin', { admin: true }));
    await page.locator('.ss-meet').last().click();
    const box = page.locator('.ss-box').first();
    const before = await box.inputValue();
    await page.route('**/rpc/admin_type_score', (r) => r.abort());
    await box.fill('9.7');
    await box.press('Enter');
    await expect(page.locator('.ss-note')).toContainText('didn’t save');
    await expect(box).toHaveValue('9.7');
    await page.unroute('**/rpc/admin_type_score');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText('didn’t save')).toHaveCount(0);
    await expect(box).toHaveValue('9.700');
    // Leaving before it's known that a save failed still says so.
    await page.route('**/rpc/admin_type_score', (r) => setTimeout(() => r.abort(), 500));
    await box.fill('9.6');
    await page.goBack();
    await expect(page.getByText(/^Not saved: .*, vault 9\.6$/)).toBeVisible();
    expect(before).not.toBe('');
    await db.query(`update scores set score = source_score, typed_score = null, source_score = null, typed_at = null where typed_at is not null and meet_date = '2027-01-16'`);
});

test('a sheet stays closed until 5 minutes before the meet, then opens by itself', async ({ visit, db }, info) => {
    const week = info.project.name === 'phone' ? 8 : 9; // weeks no other test looks at
    const admin = await addPlayer(db, 'Admin', { admin: true });
    const page = await visit(`/admin?week=${week}`, admin);
    const closed = page.locator('.ss-meet--closed');
    await expect(closed).toHaveCount(5);
    await expect(closed.first()).toContainText('Opens 6:55 PM ET');
    await expect(page.locator('button.ss-meet')).toHaveCount(0);
    const meet = (await db.query('select id from ncaa_meets where week_number = $1 order by id limit 1', [week])).rows[0].id;
    await page.goto(`/fantasy/#/admin?week=${week}&meet=${meet}`);
    await expect(page.getByText('This sheet opens at 6:55 PM ET, 5 minutes before the meet.')).toBeVisible();
    await expect(page.locator('.ss-box')).toHaveCount(0);

    // The meet turns out to be starting now, and the page heard it a moment too early.
    const was = (await db.query('select meet_date::text as d, meet_time as t from ncaa_meets where id = $1', [meet])).rows[0];
    await db.query(`update ncaa_meets set meet_date = (now() at time zone 'America/New_York')::date, meet_time = to_char(now() at time zone 'America/New_York' + interval '5 minutes', 'HH12:MI AM') where id = $1`, [meet]);
    await page.route('**/rpc/admin_score_meets', async (route) => {
        const response = await route.fetch();
        const list = await response.json();
        for (const m of list) if (m.id === Number(meet)) Object.assign(m, { open: false, opens: new Date(Date.now() + 2000).toISOString() });
        await route.fulfill({ response, json: list });
    }, { times: 1 });
    await page.reload();
    await expect(page.getByText('You can leave this page open.')).toBeVisible();
    await expect(page.locator('.ss-box').first()).toBeVisible();
    await db.query('update ncaa_meets set meet_date = $2, meet_time = $3 where id = $1', [meet, was.d, was.t]);
});

test('the site’s owner gives someone access, who gets the sheets and nothing else', async ({ visit, db }, info) => {
    await db.query('insert into site_owner (user_id) values ($1) on conflict (id) do nothing', [(await addPlayer(db, 'Owner', { admin: true })).id]);
    const owner = (await db.query('select p.id, p.display_name as name from site_owner o join profiles p on p.id = o.user_id')).rows[0];
    const helper = await addPlayer(db, `Helper ${info.project.name}`);

    // Before that, the address goes nowhere.
    const before = await visit('/scores', helper);
    await expect(before).not.toHaveURL(/#\/scores/);

    const page = await visit('/admin?week=2', owner);
    const card = page.locator('.ad-card', { hasText: 'Who can type in scores' });
    await card.getByPlaceholder('Name or Discord username').fill(helper.name.toUpperCase());
    await card.getByRole('button', { name: `Give access to ${helper.name}` }).click();
    await expect(card.getByRole('button', { name: `Remove ${helper.name}` })).toBeVisible();
    await fitsAcross(page);
    await page.screenshot({ path: info.outputPath('access.png'), fullPage: true });

    const theirs = await visit('/home', helper);
    await theirs.getByRole('button', { name: 'Account' }).click();
    await theirs.getByRole('menuitem', { name: 'Type in scores' }).click();
    await expect(theirs.getByRole('heading', { name: 'Type in scores' })).toBeVisible();
    await expect(theirs.getByText('Who can type in scores')).toHaveCount(0);
    await expect(theirs.getByText('upload a file')).toHaveCount(0);
    await theirs.goto('/fantasy/#/scores?week=2'); // more than 3 days ago
    await expect(theirs.locator('.ss-meet--closed').first()).toContainText('Closed');
    await expect(theirs.locator('button.ss-meet')).toHaveCount(0);
    await theirs.goto('/fantasy/#/scores?week=3');
    await theirs.locator('button.ss-meet').first().click();
    // Every sample score came from a file, so none of them can be changed here.
    await expect(theirs.locator('.ss-box').first()).toBeDisabled();
    await expect(theirs.getByText('Gray scores are locked')).toBeVisible();
    await fitsAcross(theirs);
    await theirs.goto('/fantasy/#/admin');
    await expect(theirs).not.toHaveURL(/#\/admin/);

    await card.getByRole('button', { name: `Remove ${helper.name}` }).click();
    await expect(card.getByRole('button', { name: `Remove ${helper.name}` })).toHaveCount(0);
    await theirs.goto('/fantasy/#/updates');
    await theirs.reload();
    await theirs.waitForLoadState('networkidle');
    await theirs.goto('/fantasy/#/scores');
    await expect(theirs).not.toHaveURL(/#\/scores/);
});

test('on a phone, the gymnasts who usually do an event come first', async ({ visit, db, isMobile }) => {
    test.skip(!isMobile, 'computers show all four events at once');
    const school = 9;
    const id = (await db.query(`insert into gymnasts (ncaa_team_id, first_name, last_name, roster_season) values ($1, 'New', 'Aardvark', 2027) returning id`, [school])).rows[0].id;
    const page = await visit('/admin?week=3', await addPlayer(db, 'Admin', { admin: true }));
    await page.locator('.ss-meet').last().click();
    await page.getByRole('tab', { name: 'Ironside' }).click();
    await expect(page.locator('.ss-group')).toHaveText(['Usually on vault', 'Everyone else']);
    // She has no scores yet, so A for Aardvark doesn't put her at the top.
    const rows = await page.locator('.ss-table tbody tr').allInnerTexts();
    const at = (text: string) => rows.findIndex((r) => r.includes(text));
    expect(at('Aardvark')).toBeGreaterThan(at('Everyone else'));
    await db.query('delete from gymnasts where id = $1', [id]);
});
