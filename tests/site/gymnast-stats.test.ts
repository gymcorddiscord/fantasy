import { addPlayer } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, popupsClosed, test } from './fixtures';

const row = (page: any, name: string) => page.getByRole('row').filter({ has: page.getByRole('button', { name: `View performance detail for ${name}`, exact: true }) });

/** Shows one stat for every event: in the stat menu on phones, and in place of NQS under Change view on computers. */
const pick = async (page: any, stat: string, isMobile: boolean) => {
    if (isMobile) {
        const menu = page.getByRole('group', { name: 'Stat', exact: true });
        await menu.getByRole('button').first().click();
        await menu.getByRole('option', { name: stat, exact: true }).click();
        return;
    }
    const view = await changeView(page);
    for (const [name, on] of [[stat, true], ['Average', false], ['NQS', false]] as const) await view.getByRole('checkbox', { name, exact: true }).setChecked(on);
    await page.getByRole('button', { name: 'Change view' }).click();
};
const changeView = async (page: any) => {
    await page.getByRole('button', { name: 'Change view' }).click();
    return page.getByRole('dialog', { name: 'Change view' }).or(page.getByRole('region', { name: 'Change view' }));
};
const openEvent = (page: any, event: string) => {
    const tabs = page.locator('.gt-bar .gds-segmented');
    return tabs.getByRole('tab', { name: event }).or(tabs.getByRole('button', { name: event })).or(tabs.getByRole('radio', { name: event })).first().click();
};
const nameOf = async (db: any, id: number) => (await db.query(`select first_name || ' ' || last_name as name from gymnasts where id = $1`, [id])).rows[0].name;
const heading = (page: any, name: string) => page.getByRole('columnheader', { name });

test('picking a stat shows it on every event, sorts by it, and is remembered', async ({ visit, db, isMobile }) => {
    const { rows: [best] } = await db.query(`select m.high_score::float as high
        from gymnast_event_season_metrics m join gymnasts g on g.id = m.gymnast_id
        where m.season_year = 2026 and m.event = 'beam' and g.active and g.injury_status is distinct from 'long_term' order by m.high_score desc limit 1`);
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    await pick(page, 'Season high', isMobile);
    await heading(page, 'Beam').first().getByRole('button').click();
    const beam = page.locator('tbody tr').first().locator('td').nth(isMobile ? 4 : 5);
    await expect(beam).toHaveText(best.high.toFixed(isMobile ? 2 : 3));
    await expect(heading(page, 'Beam').first()).toHaveAttribute('aria-sort', 'descending');
    await expect(page.locator('tbody tr').first().locator('td').first()).toHaveText('1');
    await fitsAcross(page);
    // The same heading again turns the order around.
    await heading(page, 'Beam').first().getByRole('button').click();
    await expect(heading(page, 'Beam').first()).toHaveAttribute('aria-sort', 'ascending');
    await expect(page.locator('tbody tr').first().locator('td').first()).not.toHaveText('1');
    await page.reload();
    await expect(isMobile ? page.getByRole('group', { name: 'Stat', exact: true }) : page.locator('.st-blocks')).toContainText('Season high');
});

test('one event shows its stats side by side, and only gymnasts who do it', async ({ visit, db, isMobile }) => {
    const { rows: [n] } = await db.query(`select count(*)::int as all from gymnasts where active and injury_status is distinct from 'long_term'`);
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    await openEvent(page, 'BB');
    for (const name of ['Average', 'NQS', 'Season high']) await expect(heading(page, name).first()).toBeVisible();
    await expect.poll(async () => Number((await page.locator('.results-count').innerText()).replace(',', '').match(/^\d+/)![0])).toBeLessThanOrEqual(n.all);
    const { rows: [top] } = await db.query(`select m.average_score::float as average, (select count(*) from gymnast_event_scores_all s where s.gymnast_id = m.gymnast_id and s.event = 'beam' and s.season_year = 2026 and s.score >= 9.9)::int as best
        from gymnast_event_season_metrics m join gymnasts g on g.id = m.gymnast_id
        where m.season_year = 2026 and m.event = 'beam' and g.active and g.injury_status is distinct from 'long_term' order by 1 desc limit 1`);
    const first = page.locator('tbody tr').first();
    await expect(first).toContainText(top.average.toFixed(3));
    if (isMobile) await expect(first.locator('td').last()).toHaveText(String(top.best));
    else {
        await expect(first.getByRole('img', { name: /scores, / })).toBeVisible();
        // The word beside the line, or nothing at all.
        for (const word of await page.locator('.st-trend__word').allInnerTexts()) expect(['Improving', 'Steady', '']).toContain(word);
        await expect(page.locator('.st-trend__word').filter({ hasText: /Improving|Steady/ }).first()).toBeVisible();
    }
    await fitsAcross(page);
});

test('the i says where the data comes from, and training stays out until there is some', async ({ visit, db, isMobile }) => {
    const me = await addPlayer(db, 'Member');
    let page = await visit('/gymnasts', me);
    const sources = async () => {
        await page.getByRole('button', { name: 'About these stats' }).click();
        await expect(page.getByRole('dialog')).toContainText('Road to Nationals');
    };
    await sources();
    await expect(page.getByRole('dialog')).not.toContainText('Fall training');
    await fitsAcross(page);
    await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
    if (isMobile) await page.getByRole('group', { name: 'Stat', exact: true }).getByRole('button').first().click();
    else await changeView(page);
    const choice = (name: string) => page.getByRole(isMobile ? 'option' : 'checkbox', { name });
    await expect(choice('Median')).toBeVisible();
    await expect(choice('Spotted training')).toHaveCount(0);

    await db.query('insert into gymnast_training (gymnast_id, season_year, vault, beam) values (7, 2027, 10, 12)');
    try {
        page = await visit('/gymnasts', me);
        await pick(page, 'Spotted training', isMobile);
        await page.getByRole('searchbox', { name: 'Search gymnasts or schools' }).fill(await nameOf(db, 7));
        await expect(row(page, await nameOf(db, 7)).locator('.st-n').first()).toHaveText('Oct');
        await expect(row(page, await nameOf(db, 7)).locator('.st-n').nth(4)).toHaveText('2');
        await expect(page.getByText(/A dash means not spotted yet/)).toBeVisible();
        await fitsAcross(page);
        await sources();
        await expect(page.getByRole('dialog')).toContainText('Fall training');
    } finally {
        await db.query('delete from gymnast_training');
    }
});

const seasonRow = async (page: any) => {
    await page.getByRole('button', { name: /^More filters/ }).click();
    return page.getByRole('group', { name: 'Season' });
};

test('once 2027 has scores, the filters switch to them', async ({ visit, db }) => {
    const { rows: [her] } = await db.query(`select average_score::float as average from gymnast_event_season_metrics where gymnast_id = 7 and event = 'beam' and season_year = 2027`);
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    await page.getByRole('searchbox', { name: 'Search gymnasts or schools' }).fill(await nameOf(db, 7));
    const season = await seasonRow(page);
    await season.getByRole('button', { name: '2027' }).click();
    await expect(season.getByRole('button', { name: '2027' })).toHaveAttribute('aria-pressed', 'true');
    await expect(row(page, await nameOf(db, 7))).toContainText(her.average.toFixed(2));
    await fitsAcross(page);
});

test('if 2027 doesn’t load, 2026 stays and nothing is mixed up', async ({ visit, db }) => {
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    const first = page.locator('tbody tr').first();
    await expect(first).toBeVisible();
    const before = await first.innerText();
    await page.route('**/rpc/gymnast_season_scores', (route) => route.abort());
    const season = await seasonRow(page);
    await season.getByRole('button', { name: '2027' }).click();
    await expect(page.getByText("Couldn't load 2027. Check your connection and try again.")).toBeVisible();
    await expect(season.getByRole('button', { name: '2026' })).toHaveAttribute('aria-pressed', 'true');
    expect(await first.innerText()).toBe(before);
});

test.describe('before the season', () => {
    test.use({ moment: 'preseason' });
    test('2027 says it’s coming soon', async ({ visit, db }) => {
        const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
        const season = await seasonRow(page);
        await expect(season.getByRole('button', { name: /2027.*Coming soon/ })).toBeDisabled();
        await expect(season.getByRole('button', { name: '2026' })).toHaveAttribute('aria-pressed', 'true');
        await fitsAcross(page);
    });
});

test('injured gymnasts are hidden until asked for', async ({ visit, db, isMobile }) => {
    const id = isMobile ? 251 : 252;
    const { rows: [her] } = await db.query(`update gymnasts set injury_status = 'long_term' where id = $1 returning first_name || ' ' || last_name as name`, [id]);
    try {
        const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
        const search = page.getByRole('searchbox', { name: 'Search gymnasts or schools' });
        await search.fill(her.name);
        await expect(page.getByText(/injured gymnasts? match(es)? too/)).toBeVisible();
        await expect(row(page, her.name)).toHaveCount(0);
        await page.getByRole('button', { name: /^Show (her|them)$/ }).click();
        await expect(row(page, her.name)).toContainText('Injured');
        await fitsAcross(page);
        await page.getByRole('button', { name: 'Remove filter: Long term injuries shown' }).click();
        await expect(row(page, her.name)).toHaveCount(0);
    } finally {
        await db.query(`update gymnasts set injury_status = 'healthy' where id = $1`, [id]);
    }
});

test('several conferences and schools can be picked at once, and add up', async ({ visit, db }, info) => {
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    const total = async () => Number((await page.getByRole('button', { name: /^Show \d+ gymnasts?$/ }).innerText()).match(/\d+/)![0]);
    // Another test may be changing an injury, which hides or shows one gymnast.
    const shows = (n: number) => expect.poll(async () => Math.abs((await total()) - n)).toBeLessThanOrEqual(1);
    await page.getByRole('button', { name: /^More filters/ }).click();
    await page.getByRole('button', { name: 'School or conference All' }).click();
    const pick = page.getByRole('group', { name: 'School or conference' });
    const search = pick.getByRole('searchbox', { name: 'Search school or conference' });
    const { rows } = await db.query(`select t.short_name as name, t.conference, count(*)::int as n from ncaa_teams t join gymnasts g on g.ncaa_team_id = t.id where g.active and g.injury_status <> 'long_term' group by t.id order by t.short_name`);
    const [first] = rows;
    const other = rows.find((r) => r.conference !== first.conference);
    const sum = (list: typeof rows) => list.reduce((n, r) => n + r.n, 0);
    const conference = rows.filter((r) => r.conference === first.conference);

    // A school by itself, found by typing. What's typed is replaced by the next search.
    await search.fill(other.name.slice(0, 4));
    await pick.getByRole('checkbox', { name: other.name }).check();
    await shows(other.n);
    await page.keyboard.type(first.name);
    await expect(search).toHaveValue(first.name);
    await pick.getByRole('checkbox', { name: first.name }).check();
    await shows(other.n + first.n);
    await search.fill('nowhere state');
    await expect(pick.getByText('No match for \u201cnowhere state\u201d')).toBeVisible();
    await pick.getByRole('button', { name: 'Clear search' }).click();

    // A whole conference adds to that. Its own schools are in it already, and a school picked before stays picked after.
    await pick.getByRole('checkbox', { name: first.conference, exact: true }).check();
    await shows(sum(conference) + other.n);
    await expect(pick.getByText(`In ${first.conference}`, { exact: true })).toHaveCount(conference.length);
    expect(await problems(page, 'schools')).toEqual([]);
    await fitsAcross(page);
    await pick.getByRole('button', { name: `Remove ${first.conference}` }).click();
    await shows(other.n + first.n);
    await pick.getByRole('button', { name: `Remove ${first.name}` }).click();
    await shows(other.n);

    // Clear empties the page and Escape goes back one step at a time.
    await pick.getByRole('button', { name: 'Clear picks' }).click();
    await expect(pick.getByRole('group', { name: 'Picked' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'School or conference All' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: /^More filters/ })).toBeFocused();
    expect(info.errors).toEqual([]);
});

test('on phones only the list of schools scrolls', async ({ visit, db }, info) => {
    test.skip(info.project.name !== 'phone', 'touch only');
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    await page.getByRole('button', { name: /^More filters/ }).click();
    await page.getByRole('button', { name: 'School or conference All' }).click();
    // Short enough that the test's few schools need scrolling.
    await page.setViewportSize({ width: 390, height: 520 });
    const list = page.locator('.pp__list');
    const finger = await page.context().newCDPSession(page);
    const swipe = async (x: number, y: number, by: number) => {
        await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        for (let i = 1; i <= 10; i++) await finger.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (by * i) / 10 }] });
        await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    // Down the middle, then along the edge of the screen, where the page behind used to move.
    for (const x of [120, 384]) {
        const from = await list.evaluate((e) => e.scrollTop);
        await swipe(x, 330, -90);
        await expect.poll(() => list.evaluate((e) => e.scrollTop)).toBeGreaterThan(from + 20);
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
    }
    // Pulling down at the top doesn't load everything again.
    await list.evaluate((e) => (e.scrollTop = 0));
    await swipe(120, 200, 300);
    await expect(page.locator('.ptr__arc')).not.toBeInViewport();
    await expect(list).toBeVisible();
});

test('pasted taken gymnasts stay hidden until put back', async ({ visit, db }) => {
    const { rows } = await db.query(`select id, first_name || ' ' || last_name as name from gymnasts g where active and injury_status = 'healthy'
        and (select count(*) from gymnasts x where x.first_name = g.first_name and x.last_name = g.last_name) = 1 order by id limit 2`);
    const [one, two] = rows.map((r) => r.name);
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    await page.getByRole('button', { name: 'More options' }).click();
    await page.getByRole('menuitem', { name: 'Paste a list' }).click();
    await page.getByText('Hide these', { exact: true }).click();
    await page.getByLabel(/^Gymnast names/).fill(`1. ${one}\n2) ${two}\nZzyzx Qwertyuiop`);
    await page.getByRole('button', { name: 'Hide these gymnasts' }).click();
    await expect(page.getByText('No match for "Zzyzx Qwertyuiop"')).toBeVisible();
    await fitsAcross(page);
    await page.getByRole('button', { name: 'Hide 2 gymnasts' }).click();
    const link = page.getByRole('button', { name: '2 taken gymnasts hidden' });
    await expect(link).toBeVisible();
    await page.reload();
    await expect(link).toBeVisible();
    await page.getByRole('searchbox', { name: 'Search gymnasts or schools' }).fill(one);
    await expect(page.getByText(/marked taken match/)).toBeVisible();
    await expect(row(page, one)).toHaveCount(0);
    await page.getByRole('button', { name: 'See your taken list' }).click();
    await page.getByRole('button', { name: `Put back ${one}` }).click();
    await page.getByRole('button', { name: 'Show everyone again' }).click();
    await expect(row(page, one)).toHaveCount(1);
    await expect(page.getByRole('button', { name: /taken gymnasts? hidden/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo' }).last().click();
    await expect(page.getByRole('button', { name: '1 taken gymnast hidden' })).toBeVisible();
});

test('a pasted list shows only those gymnasts, injured ones too, until it is cleared', async ({ visit, db }) => {
    const alone = `active and (select count(*) from gymnasts x where x.first_name = g.first_name and x.last_name = g.last_name) = 1`;
    const { rows: picked } = await db.query(`select id, first_name || ' ' || last_name as name from gymnasts g where ${alone} and injury_status = 'healthy' order by id limit 4`);
    const [one, two, three, injured] = picked.map((r) => r.name as string);
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    await expect(page.locator('.st-table tbody tr').first()).toBeVisible();
    // Changes what this page loads, not the database other tests share.
    await page.route('**/rest/v1/gymnasts?*', async (route) => {
        const response = await route.fetch();
        const loaded = await response.json();
        if (Array.isArray(loaded)) for (const g of loaded) if (g.id === Number(picked[3].id)) g.injury_status = 'long_term';
        await route.fulfill({ response, json: loaded });
    });
    await page.reload();
    await expect(page.locator('.st-table tbody tr').first()).toBeVisible();
    await expect(row(page, injured)).toHaveCount(0);
    const names = page.locator('.st-table .gt-g__name');
    // The first rows come before the rest, so count once no more come.
    let everyone = 0;
    await expect.poll(async () => everyone === (everyone = await names.count()), { intervals: [300] }).toBe(true);
    const open = async () => {
        await page.getByRole('button', { name: 'More options' }).click();
        await page.getByRole('menuitem', { name: 'Paste a list' }).click();
    };
    await open();
    // A misspelled name asks for a look first.
    await page.getByLabel(/^Gymnast names/).fill(`Gymnast\tVT\n${one}\t9.9\n${injured}\t9.8\nZzyzx Qwertyuiop\t9.7`);
    await page.getByRole('button', { name: 'Show these gymnasts' }).click();
    await expect(page.getByText('No match for "Zzyzx Qwertyuiop"')).toBeVisible();
    await fitsAcross(page);
    await page.getByRole('button', { name: 'Show 2 gymnasts' }).click();
    await expect(names).toHaveCount(2);
    await expect(row(page, one)).toHaveCount(1);
    await expect(row(page, injured)).toHaveCount(1);
    await expect(page.getByText('2 on your list', { exact: true })).toBeVisible();
    await fitsAcross(page);

    // A search stays inside the list.
    const search = page.getByRole('searchbox', { name: 'Search gymnasts or schools' });
    await search.fill(two);
    await expect(page.getByText('No matches on your list. Try a different name.')).toBeVisible();
    await search.fill(one);
    await expect(page.getByText('1 of 2 on your list')).toBeVisible();
    await search.fill('');

    // It's still there after a look at another page, and more names join it.
    await page.evaluate(() => (location.hash = '#/faq'));
    await expect(page.locator('.st-table')).toHaveCount(0);
    await page.evaluate(() => (location.hash = '#/gymnasts'));
    await expect(names).toHaveCount(2);
    await page.getByRole('button', { name: 'Change', exact: true }).click();
    await page.getByLabel(/^Gymnast names/).fill(`${two}\n${three}`);
    await page.getByRole('button', { name: 'Add to your list' }).click();
    await expect(names).toHaveCount(4);
    await page.getByRole('button', { name: 'Change', exact: true }).click();
    await page.getByRole('button', { name: `Remove ${two}` }).click();
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(names).toHaveCount(3);

    await page.getByRole('button', { name: 'Clear list' }).click();
    await expect(names).toHaveCount(everyone);
    await expect(row(page, injured)).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo' }).last().click();
    await expect(names).toHaveCount(3);
});

test('the top of the page is short, and nothing in it wraps or overlaps', async ({ visit, db, isMobile }) => {
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    await expect(page.getByRole('link', { name: 'Back', exact: true })).toBeVisible();
    for (const width of isMobile ? [320, 360, 390, 430] : [800, 1024, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        const top = async (s: string) => (await page.locator(s).first().boundingBox())!;
        const [title, search, filters, events, table] = [await top('.gt-top'), await top('.gt-search'), await top('.gt-bar .pf .pf__button'), await top('.gt-bar .gds-segmented'), await top('.st-table')];
        expect(Math.abs(search.y - filters.y), `search and filters line up at ${width}`).toBeLessThanOrEqual(1);
        expect(search.y).toBeGreaterThanOrEqual(title.y + title.height);
        if (isMobile) {
            expect(events.width, `the events fill the line at ${width}`).toBeGreaterThan(width - 40);
            expect((await top('.results-row')).height, `the stat, Change view and the count stay on two lines at ${width}`).toBeLessThanOrEqual(75);
            expect(table.y - title.y, `the table starts high up at ${width}`).toBeLessThan(265);
        }
        await fitsAcross(page);
    }
});

test('what you tick under Change view shows on the page, becomes a filter, and is remembered', async ({ visit, db, isMobile }) => {
    const name = await nameOf(db, 7);
    await db.query('delete from gymnast_facts');
    await db.query(`insert into gymnast_facts (gymnast_id, home_state, elite, major) values (7, 'Texas', true, 'Made-up studies')`);
    try {
        const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
        const filters = page.getByRole('group', { name: 'More filters' });
        const openFilters = () => page.getByRole('button', { name: /^More filters/ }).click();
        const close = () => (isMobile ? page.getByRole('dialog').getByRole('button', { name: 'Done' }).click() : page.keyboard.press('Escape'));
        await openFilters();
        await expect(filters.getByRole('group', { name: 'Elite' })).toHaveCount(0);
        if (isMobile) expect((await page.getByRole('dialog').boundingBox())!.width).toBe(page.viewportSize()!.width);
        await fitsAcross(page);
        await (isMobile ? page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click() : page.keyboard.press('Escape'));
        const view = await changeView(page);
        for (const about of ['Elite', 'Home']) await view.getByRole('checkbox', { name: about }).check();
        await fitsAcross(page);
        await close();
        await expect(view).toHaveCount(0);
        await fitsAcross(page);

        await openFilters();
        await filters.getByRole('button', { name: 'Elite', exact: true }).click();
        await filters.getByRole('button', { name: /^Show 1 gymnast$/ }).click();
        await expect(page.locator('tbody tr')).toHaveCount(1);
        await expect(row(page, name)).toContainText(isMobile ? 'TX' : 'Texas');

        await popupsClosed(page);
        await page.reload();
        await expect(page.locator('.st-about').first()).toContainText('Elite');

        // Unticking takes its filter away too.
        await openFilters();
        await filters.getByRole('button', { name: 'Elite', exact: true }).click();
        await filters.getByRole('button', { name: /^Show / }).click();
        await (await changeView(page)).getByRole('checkbox', { name: 'Elite' }).uncheck();
        await close();
        await expect(page.getByRole('button', { name: /^Remove filter: / })).toHaveCount(0);
        await expect(page.locator('tbody tr').nth(1)).toBeVisible();
    } finally {
        await db.query('delete from gymnast_facts where gymnast_id = 7');
    }
});

test('Change view only takes what fits, keeps the order explained, and resets', async ({ visit, db, isMobile }) => {
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    if (isMobile) await openEvent(page, 'BB');
    else await page.setViewportSize({ width: 1440, height: 900 });
    const view = await changeView(page);
    const box = (name: string) => view.getByRole('checkbox', { name, exact: true });
    if (!isMobile) for (const name of ['Meets competed', 'Rank on team']) await box(name).check();
    await expect(view.getByText(/^4 of 4\. /)).toBeVisible();
    await expect(box('Median')).toBeDisabled();
    await fitsAcross(page);
    // Unticking what the list is sorted by sorts it by the first stat left.
    await box('Average').uncheck();
    await expect(box('Median')).toBeEnabled();
    const sorted = page.locator('th[aria-sort]');
    await expect(sorted).toHaveCount(1);
    const reset = view.getByRole('button', { name: 'Reset to default' });
    await reset.click();
    await expect(box('Average')).toBeChecked();
    await expect(reset).toBeDisabled();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(box('Average')).not.toBeChecked();
    await reset.click();
    await expect(box('Average')).toBeChecked();
    if (!isMobile) await expect(page.locator('.st-blocks th')).toHaveText(['Average', 'NQS']);
});

test('the best event totals add up her highest averages, sort, and go away with a reset', async ({ visit, db, isMobile }) => {
    const { rows } = await db.query(`select g.id, array_agg(m.average_score::float order by m.average_score desc) as averages
        from gymnast_event_season_metrics m join gymnasts g on g.id = m.gymnast_id
        where m.season_year = 2026 and m.event <> 'aa' and g.active and g.injury_status is distinct from 'long_term' group by g.id`);
    const best = (n: number) => Math.max(...rows.filter((r: any) => r.averages.length >= n).map((r: any) => r.averages.slice(0, n).reduce((a: number, b: number) => a + b, 0)));
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    if (isMobile) await pick(page, 'Best events', true);
    else {
        await (await changeView(page)).getByRole('checkbox', { name: 'Best events', exact: true }).check();
        await expect(page.locator('.st-blocks th')).toHaveText(['Average', 'Best events', 'NQS']);
    }
    for (const n of [3, 2, 1]) {
        const head = heading(page, `Best ${n}`);
        // On phones the list already starts with the best three.
        if (!isMobile || n < 3) await head.getByRole('button').click();
        await expect(head).toHaveAttribute('aria-sort', 'descending');
        const shown = await page.locator('tbody tr').first().locator('td').filter({ has: page.locator('.st-n--by') }).textContent();
        expect(Math.abs(Number(shown) - best(n)), `Best ${n}`).toBeLessThan(0.006);
    }
    await fitsAcross(page);
    // One event has nothing to add up.
    await openEvent(page, 'BB');
    await expect(heading(page, 'Best 3')).toHaveCount(0);
    const view = isMobile ? await changeView(page) : page.getByRole('region', { name: 'Change view' });
    await expect(view.getByRole('checkbox', { name: 'Best events' })).toHaveCount(0);
    // What each stat means is one tap away, and closing it leaves Change view open.
    await view.getByRole('button', { name: 'What these mean' }).click();
    const about = page.getByRole('dialog', { name: 'About these stats' });
    for (const stat of ['Best events', 'NQS', 'Median', 'Last 3 meets', 'Hit rate %', 'Meets competed %', 'National rank', 'Rank on team', 'Improving']) await expect(about.getByRole('term').filter({ hasText: new RegExp(`^${stat}$`) })).toBeVisible();
    await fitsAcross(page);
    await page.keyboard.press('Escape');
    await expect(about).toHaveCount(0);
    await expect(view).toBeVisible();
    await view.getByRole('button', { name: 'What these mean' }).click();
    await about.getByRole('button', { name: 'Close' }).click();
    await expect(about).toHaveCount(0);
    await expect(view).toBeVisible();
    // A reset covers every tab.
    await view.getByRole('button', { name: 'Reset to default' }).click();
    if (isMobile) await view.getByRole('button', { name: 'Done' }).click();
    await openEvent(page, 'All');
    await expect(heading(page, 'Best 3')).toHaveCount(0);
    await expect(heading(page, 'Vault').first()).toBeVisible();
});

test('last 3 meets is the same number Lineups shows', async ({ visit, db, isMobile }) => {
    const { rows: [top] } = await db.query(`select m.gymnast_id as id, m.rolling3_score::float as score from gymnast_event_season_metrics m join gymnasts g on g.id = m.gymnast_id
        where m.season_year = 2026 and m.event = 'beam' and g.active and g.injury_status is distinct from 'long_term' order by m.rolling3_score desc limit 1`);
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    await pick(page, 'Last 3 meets', isMobile);
    await heading(page, 'Beam').first().getByRole('button').click();
    await expect(page.locator('tbody tr').first().locator('.st-n--by')).toHaveText(isMobile ? /^\d+\.\d\d$/ : top.score.toFixed(3));
    expect(Math.abs(Number(await page.locator('tbody tr').first().locator('.st-n--by').textContent()) - top.score)).toBeLessThan(0.006);
});

test('on computers the view fits at every width', async ({ visit, db, isMobile }) => {
    test.skip(isMobile, 'Phones have their own layout.');
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    for (const event of ['All', 'BB']) {
        await openEvent(page, event);
        const view = await changeView(page);
        for (const width of [1440, 1180, 1024, 800]) {
            await page.setViewportSize({ width, height: 800 });
            await fitsAcross(page);
            const name = (await page.locator('.st-who .gt-g__name').first().boundingBox())!;
            expect(name.height, `names stay on one line at ${width}`).toBeLessThan(30);
        }
        await page.keyboard.press('Escape');
        await expect(view).toHaveCount(0);
    }
});

test('the headings stay in sight while the list scrolls', async ({ visit, db }) => {
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    await expect(page.locator('tbody tr').nth(30)).toBeVisible();
    for (const event of ['All', 'BB']) {
        await openEvent(page, event);
        for (const y of [1200, 700]) {
            await page.evaluate((to: number) => window.scrollTo(0, to), y);
            // Nothing lies over them: not the header, not a row.
            await expect.poll(() => page.evaluate(() => {
                const box = [...document.querySelectorAll('.st-table thead th:last-child')].at(-1)!.getBoundingClientRect();
                const at = (dy: number) => Boolean(document.elementFromPoint(box.left + box.width / 2, dy)?.closest('.st-table thead'));
                return at(box.top + 3) && at(box.bottom - 3);
            }), { message: `${event} at ${y}` }).toBe(true);
        }
        await page.evaluate(() => window.scrollTo(0, 0));
    }
});

test('two names with a comma show both gymnasts', async ({ visit, db }) => {
    const { rows } = await db.query(`select min(id) as id, last_name from gymnasts where active and injury_status = 'healthy' group by last_name having count(*) = 1 order by last_name limit 2`);
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    await page.getByRole('searchbox', { name: 'Search gymnasts or schools' }).fill(rows.map((r: any) => r.last_name).join(', '));
    for (const r of rows) await expect(row(page, await nameOf(db, r.id))).toHaveCount(1);
});

test('every meet is green, and nothing below it is', async ({ visit, db, isMobile }) => {
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    await pick(page, isMobile ? 'Meets competed %' : 'Meets competed', isMobile);
    const cells = page.locator('tbody .st-n').filter({ hasText: /^\d+%?$/ });
    await expect(cells.first()).toBeVisible();
    for (const [text, green] of await cells.evaluateAll((all: Element[]) => all.slice(0, 200).map((e) => [e.textContent!.replace('%', ''), e.classList.contains('st-n--top')] as const))) expect(green, text).toBe(text === '100');
});

test('on phones a long name stays whole, above its scores, and the search hint fits', async ({ visit, db, isMobile }) => {
    test.skip(!isMobile, 'computers have room for both on one line');
    const { rows: [{ id }] } = await db.query(`select gymnast_id as id from gymnast_event_season_metrics m join gymnasts g on g.id = m.gymnast_id
        where m.season_year = 2026 and m.event = 'beam' and g.active and g.injury_status is distinct from 'long_term' order by gymnast_id desc limit 1`);
    const { rows: [was] } = await db.query('select first_name, last_name from gymnasts where id = $1', [id]);
    const name = 'Emma Witterstaetter';
    await db.query('update gymnasts set first_name = $2, last_name = $3 where id = $1', [id, ...name.split(' ')]);
    try {
        const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
        const search = page.getByRole('searchbox');
        await expect(search).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        const hint = await search.evaluate((el: HTMLInputElement) => {
            const style = getComputedStyle(el);
            const words = document.body.appendChild(document.createElement('span'));
            words.textContent = el.placeholder;
            words.style.cssText = `position: absolute; white-space: nowrap; font: ${style.font}; letter-spacing: ${style.letterSpacing}`;
            const width = words.getBoundingClientRect().width;
            words.remove();
            return width - (el.getBoundingClientRect().width - 2 - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
        });
        expect(hint, 'the search hint is cut off').toBeLessThanOrEqual(0);
        await search.fill(name);
        const her = row(page, name);
        for (const event of ['All', 'BB']) {
            await openEvent(page, event);
            for (const width of [360, 320, 412]) {
                await page.setViewportSize({ width, height: 700 });
                await expect(her).toBeVisible();
                const lines = await her.locator('.gt-g__name').evaluate((el: HTMLElement) => {
                    const text = document.createRange();
                    text.selectNodeContents(el);
                    return { tops: new Set([...text.getClientRects()].map((r) => Math.round(r.top))).size, bottom: text.getBoundingClientRect().bottom };
                });
                expect(lines.tops, `${event} at ${width}: her name is on one line`).toBe(1);
                const scores = await her.locator('.st-n').evaluateAll((all) => all.map((s) => s.getBoundingClientRect().top));
                expect(Math.min(...scores), `${event} at ${width}: the scores are under her name`).toBeGreaterThanOrEqual(lines.bottom - 1);
                await fitsAcross(page);
            }
        }
    } finally {
        await db.query('update gymnasts set first_name = $2, last_name = $3 where id = $1', [id, was.first_name, was.last_name]);
    }
});
