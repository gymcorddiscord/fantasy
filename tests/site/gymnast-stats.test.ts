import { expect, fitsAcross, test } from './fixtures';

const row = (page: any, name: string) => page.getByRole('row').filter({ has: page.getByRole('button', { name: `View performance detail for ${name}`, exact: true }) });

test('High shows the best score on each event, and is remembered', async ({ visit, db, isMobile }) => {
    const { rows: [best] } = await db.query(`select g.first_name || ' ' || g.last_name as name, m.high_score::float as high
        from gymnast_event_season_metrics m join gymnasts g on g.id = m.gymnast_id
        where m.season_year = 2026 and m.event = 'beam' and g.active and g.injury_status = 'healthy' order by m.high_score desc, g.id limit 1`);
    const page = await visit('/public/gymnasts');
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

test('columns saved before High existed keep High and School off', async ({ visit }) => {
    const page = await visit('/credits');
    await page.evaluate(() => ['gymcordGymnastsColumns', 'gymcordGymnastsColumnsPhone'].forEach((k) => localStorage.setItem(k, '["division"]')));
    await page.goto('/fantasy/#/public/gymnasts');
    await expect(page.getByRole('columnheader', { name: 'NQS' })).toHaveCount(4);
    await expect(page.getByRole('columnheader', { name: 'High' })).toHaveCount(0);
    await expect(page.getByRole('columnheader', { name: /^School/ })).toHaveCount(0);
});

test('injured gymnasts are hidden until asked for', async ({ visit, db, isMobile }) => {
    const id = isMobile ? 251 : 252;
    const { rows: [her] } = await db.query(`update gymnasts set injury_status = 'short_term' where id = $1 returning first_name || ' ' || last_name as name`, [id]);
    try {
        const page = await visit('/public/gymnasts');
        const search = page.getByRole('searchbox', { name: 'Search gymnasts or schools' });
        await search.fill(her.name);
        await expect(page.getByText(/injured gymnasts? match(es)? too/)).toBeVisible();
        await expect(row(page, her.name)).toHaveCount(0);
        await page.getByRole('button', { name: /^Show (her|them)$/ }).click();
        await expect(row(page, her.name)).toContainText('Injured');
        await fitsAcross(page);
        if (isMobile) await page.getByRole('button', { name: 'Remove filter: Injured shown' }).click();
        else await page.getByRole('button', { name: 'Show injured gymnasts' }).click();
        await expect(row(page, her.name)).toHaveCount(0);
    } finally {
        await db.query(`update gymnasts set injury_status = 'healthy' where id = $1`, [id]);
    }
});

test('several conferences and schools can be picked at once', async ({ visit }) => {
    const page = await visit('/public/gymnasts');
    const count = async () => Number((await page.locator('.results-count').innerText()).match(/^\d+/)![0]);
    await page.getByRole('button', { name: /^More filters/ }).click();
    const menu = page.getByRole('group', { name: 'More filters' });
    await menu.getByRole('button', { name: 'Conference: Any' }).click();
    const conferences = menu.getByRole('group', { name: 'Conference' }).getByRole('checkbox');
    await conferences.nth(0).check();
    const one = await count();
    await conferences.nth(1).check();
    await expect.poll(count).toBeGreaterThan(one);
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
