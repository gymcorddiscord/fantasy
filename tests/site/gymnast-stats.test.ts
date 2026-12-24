import { addPlayer } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

const row = (page: any, name: string) => page.getByRole('row').filter({ has: page.getByRole('button', { name: `View performance detail for ${name}`, exact: true }) });

test('High shows the best score on each event, and is remembered', async ({ visit, db, isMobile }) => {
    const { rows: [best] } = await db.query(`select g.first_name || ' ' || g.last_name as name, m.high_score::float as high
        from gymnast_event_season_metrics m join gymnasts g on g.id = m.gymnast_id
        where m.season_year = 2026 and m.event = 'beam' and g.active and g.injury_status = 'healthy' order by m.high_score desc, g.id limit 1`);
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    const columns = page.getByRole('button', { name: isMobile ? 'More stats' : /^Columns/ });
    await expect(columns).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'High' })).toHaveCount(0);
    await columns.click();
    await page.locator('.columns-menu__group', { hasText: 'BB' }).getByLabel('High').check();
    await page.keyboard.press('Escape');
    const header = page.getByRole('columnheader', { name: 'High' });
    await header.click();
    await expect(page.locator('tbody tr').first()).toContainText(best.high.toFixed(2));
    await expect(row(page, best.name).first()).toContainText(best.high.toFixed(2));
    await fitsAcross(page);
    await page.reload();
    await expect(header).toHaveCount(1);
});

test('columns saved before High existed keep High and School off', async ({ visit, db }) => {
    const page = await visit('/credits', await addPlayer(db, 'Member'));
    await page.evaluate(() => ['gymcordGymnastsColumns', 'gymcordGymnastsColumnsPhone'].forEach((k) => localStorage.setItem(k, '["division"]')));
    await page.goto('/fantasy/#/gymnasts');
    await expect(page.getByRole('columnheader', { name: 'NQS' })).toHaveCount(4);
    await expect(page.getByRole('columnheader', { name: 'High' })).toHaveCount(0);
    await expect(page.getByRole('columnheader', { name: /^School/ })).toHaveCount(0);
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
    await page.getByRole('button', { name: 'Find these gymnasts' }).click();
    await expect(page.getByText('Found 2 of 3.')).toBeVisible();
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
        const [title, search, filters, events, table] = [await top('.gt-top'), await top('.gt-search'), await top('.gt-bar .pf .pf__button'), await top('.gt-bar .gds-segmented'), await top('.gymnast-table')];
        expect(Math.abs(search.y - filters.y), `search and filters line up at ${width}`).toBeLessThanOrEqual(1);
        expect(search.y).toBeGreaterThanOrEqual(title.y + title.height);
        if (isMobile) {
            expect(events.width, `the events fill the line at ${width}`).toBeGreaterThan(width - 40);
            expect((await top('.results-row')).height, `the count is one line at ${width}`).toBeLessThanOrEqual(46);
            expect(table.y - title.y, `the table starts high up at ${width}`).toBeLessThan(230);
        }
        await fitsAcross(page);
    }
});
