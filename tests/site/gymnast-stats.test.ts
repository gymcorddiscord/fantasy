import { addPlayer } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

const row = (page: any, name: string) => page.getByRole('row').filter({ has: page.getByRole('button', { name: `View performance detail for ${name}`, exact: true }) });

const pick = async (page: any, stat: string, isMobile: boolean) => {
    const menu = page.getByRole('group', { name: isMobile ? 'Stat' : 'First stat', exact: true });
    await menu.getByRole('button').first().click();
    await menu.getByRole('option', { name: stat, exact: true }).click();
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
    await expect(page.getByRole('group', { name: isMobile ? 'Stat' : 'First stat', exact: true })).toContainText('Season high');
});

test('one event shows its stats side by side, and only gymnasts who do it', async ({ visit, db, isMobile }) => {
    const { rows: [n] } = await db.query(`select count(*)::int as all from gymnasts where active and injury_status is distinct from 'long_term'`);
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    await page.locator('.gt-bar .gds-segmented').getByRole('tab', { name: 'BB' }).or(page.locator('.gt-bar .gds-segmented').getByRole('button', { name: 'BB' })).or(page.locator('.gt-bar .gds-segmented').getByRole('radio', { name: 'BB' })).first().click();
    for (const name of [isMobile ? 'Avg' : 'Average', 'NQS', 'High']) await expect(heading(page, name)).toBeVisible();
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
        await page.getByRole('button', { name: 'Where the data comes from' }).click();
        await expect(page.getByRole('dialog')).toContainText('Road to Nationals');
    };
    await sources();
    await expect(page.getByRole('dialog')).not.toContainText('Fall training');
    await fitsAcross(page);
    await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('group', { name: isMobile ? 'Stat' : 'First stat', exact: true }).getByRole('button').first().click();
    await expect(page.getByRole('option', { name: 'Median' })).toBeVisible();
    await expect(page.getByRole('option', { name: 'Spotted training' })).toHaveCount(0);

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

test('several conferences and schools can be picked at once', async ({ visit, db }) => {
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    const count = async () => Number((await page.locator('.results-count').innerText()).match(/^\d+/)![0]);
    await page.getByRole('button', { name: /^More filters/ }).click();
    const menu = page.getByRole('group', { name: 'More filters' });
    await menu.getByRole('button', { name: 'Conference: Any' }).click();
    const conferences = menu.getByRole('group', { name: 'Conference' }).getByRole('checkbox');
    await conferences.nth(0).check();
    const one = await count();
    await conferences.nth(1).check();
    await expect.poll(count).toBeGreaterThan(one);
    // The open list takes the menu's place, so close it to get to the schools.
    await menu.getByRole('button', { name: /^Conference: / }).click();
    await menu.getByRole('button', { name: 'School: Any' }).click();
    const schools = menu.getByRole('group', { name: 'School' }).getByRole('checkbox');
    await schools.nth(0).check();
    await expect.poll(count).toBeLessThanOrEqual(one);
    const school = await count();
    await schools.nth(1).check();
    await expect.poll(count).toBeGreaterThan(school);
    await fitsAcross(page);
    await page.screenshot({ path: test.info().outputPath('filters.png') });
    await menu.getByRole('button', { name: /^Show \d+ gymnasts$/ }).click();
    await expect(page.getByRole('button', { name: /^Remove filter:/ })).toHaveCount(4);
});

test('pasted taken gymnasts stay hidden until put back', async ({ visit, db }) => {
    const { rows } = await db.query(`select id, first_name || ' ' || last_name as name from gymnasts g where active and injury_status = 'healthy'
        and (select count(*) from gymnasts x where x.first_name = g.first_name and x.last_name = g.last_name) = 1 order by id limit 2`);
    const [one, two] = rows.map((r) => r.name);
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    await page.getByRole('button', { name: 'More options' }).click();
    await page.getByRole('menuitem', { name: 'Hide taken gymnasts' }).click();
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
            expect((await top('.results-row')).height, `the stat, More stats and the count stay on two lines at ${width}`).toBeLessThanOrEqual(75);
            expect(table.y - title.y, `the table starts high up at ${width}`).toBeLessThan(265);
        }
        await fitsAcross(page);
    }
});

test('what you turn on under More stats shows on the page, becomes a filter, and is remembered', async ({ visit, db, isMobile }) => {
    const name = await nameOf(db, 7);
    await db.query('delete from gymnast_facts');
    await db.query(`insert into gymnast_facts (gymnast_id, home_state, elite, major) values (7, 'Texas', true, 'Made-up studies')`);
    try {
        const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
        const filters = page.getByRole('group', { name: 'More filters' });
        const openFilters = () => page.getByRole('button', { name: /^More filters/ }).click();
        await openFilters();
        await expect(filters.getByRole('group', { name: 'Elite' })).toHaveCount(0);
        if (isMobile) expect((await page.getByRole('dialog').boundingBox())!.width).toBe(page.viewportSize()!.width);
        await fitsAcross(page);
        await filters.getByRole('button', { name: 'More stats' }).click();

        const dialog = page.getByRole('dialog');
        for (const stat of [/^School rank/, /^Has competed elite/, /^Home state or country/]) await dialog.getByRole('checkbox', { name: stat }).check();
        await fitsAcross(page);
        await dialog.getByRole('button', { name: 'Done' }).click();
        // It shows right away: beside the first stat, or in its place on phones.
        const shown = page.getByRole('group', { name: isMobile ? 'Stat' : 'Second stat', exact: true });
        await expect(shown).toContainText('School rank');
        await expect(page.locator('tbody .st-n').filter({ hasText: /^#1$/ }).first()).toBeVisible();
        await fitsAcross(page);

        await openFilters();
        await filters.getByRole('button', { name: 'Elite', exact: true }).click();
        await filters.getByRole('button', { name: /^Show 1 gymnast$/ }).click();
        await expect(page.locator('tbody tr')).toHaveCount(1);
        await expect(row(page, name)).toContainText(isMobile ? 'TX' : 'Texas');

        await page.reload();
        await expect(shown).toContainText('School rank');

        // Turning a stat off takes its filter away too.
        await openFilters();
        await filters.getByRole('button', { name: 'Elite', exact: true }).click();
        await filters.getByRole('button', { name: /^Show / }).click();
        await page.getByRole('button', { name: 'More stats' }).click();
        await dialog.getByRole('checkbox', { name: /^Has competed elite/ }).uncheck();
        await dialog.getByRole('button', { name: 'Done' }).click();
        await expect(page.getByRole('button', { name: /^Remove filter: / })).toHaveCount(0);
        await expect(page.locator('tbody tr').nth(1)).toBeVisible();
    } finally {
        await db.query('delete from gymnast_facts where gymnast_id = 7');
    }
});
