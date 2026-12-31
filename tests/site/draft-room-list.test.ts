import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { LIST_STATS } from '../../frontend/src/lib/statMeanings';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'preseason' });

/** A live draft under way with four teams: two on each side in a Versus league. The host picks last. */
async function underWay(db: any, visit: any, settings: object = {}) {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), {
        format: 'versus', side_names: ['Sun', 'Moon'], draft_style: 'live', draft_order: 'snake', random_draft_order: false,
        autodraft_start_at: '2026-12-28T17:00:00Z', up_count: 2, count_score: 1, ...settings
    });
    const teams = [league.host];
    for (const name of ['Jo', 'Kim', 'Lee']) teams.push(await addTeam(db, league, await addPlayer(db, name)));
    if (!('format' in settings)) {
        await db.query(`select set_config('gymcord.groups', 'on', false)`);
        for (const [i, t] of teams.entries()) await db.query('update league_members set group_no = $2 where id = $1', [t.id, 1 + (i % 2)]);
        await db.query(`select set_config('gymcord.groups', '', false)`);
    }
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) select $1, g, g - 60 from generate_series(61, 75) g', [league.host.id]);
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    await page.getByRole('button', { name: 'Start draft' }).click();
    await page.getByRole('button', { name: 'Start now' }).click();
    await expect(page.getByRole('region', { name: 'On the clock' })).toBeVisible();
    return { league, teams, page };
}
const listed = async (db: any, id: number) => (await db.query('select gymnast_id from draft_list_entries where league_member_id = $1', [id])).rows.length;

test('clearing the draft list asks first and can be undone', async ({ visit, db }) => {
    const { league, page } = await underWay(db, visit);
    await page.getByRole('tab', { name: /^Draft list/ }).click();
    const clear = page.getByRole('button', { name: 'Clear list' });
    await clear.click();
    const ask = page.getByRole('region', { name: 'Clear your draft list?' });
    await ask.getByRole('button', { name: 'Keep my list' }).click();
    await expect(page.locator('.ld-mylist li')).toHaveCount(15);
    await clear.click();
    await page.waitForTimeout(500);
    await ask.getByRole('button', { name: 'Clear list' }).click();
    await expect(page.getByText('Cleared your list')).toBeVisible();
    await expect.poll(() => listed(db, league.host.id)).toBe(0);
    await expect(clear).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(() => listed(db, league.host.id)).toBe(15);
    await expect(page.locator('.ld-mylist li').first()).toContainText('Ada Dale');
});

test('the box for a new number is no bigger than the number', async ({ visit, db }) => {
    const { page } = await underWay(db, visit);
    await page.getByRole('tab', { name: /^Draft list/ }).click();
    const row = page.locator('.ld-mylist li').nth(2);
    const name = (await row.locator('.tr-g__name').boundingBox())!;
    await row.getByRole('button', { name: /^Number 3,/ }).click();
    const box = page.getByRole('textbox', { name: /^New spot for/ });
    expect((await box.boundingBox())!.width).toBeLessThan(60);
    // Nothing beside it moves.
    expect(Math.abs((await row.locator('.tr-g__name').boundingBox())!.x - name.x)).toBeLessThan(1);
    await box.fill('1');
    await box.press('Enter');
    await expect(page.locator('.ld-mylist li').first()).toContainText('Cleo Dale');
});

test('the autopick explanation is on top of everything, all of it on screen', async ({ visit, db }, info) => {
    const { page } = await underWay(db, visit);
    await page.getByRole('tab', { name: /^Draft list/ }).click();
    const help = page.getByRole('button', { name: 'What is autopick?' });
    await (info.project.name === 'phone' ? help.click() : help.hover());
    const tip = page.getByRole('tooltip');
    await expect(tip).toBeVisible();
    expect(
        await tip.evaluate((el) => {
            const r = el.getBoundingClientRect();
            const corners = [[r.left + 8, r.top + 8], [r.right - 8, r.top + 8], [r.left + 8, r.bottom - 8], [r.right - 8, r.bottom - 8]];
            return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && corners.every(([x, y]) => el.contains(document.elementFromPoint(x, y)));
        })
    ).toBe(true);
    await page.keyboard.press('Escape');
    await expect(tip).toHaveCount(0);
});

test('a Versus side shows its teams’ scoring potential added up', async ({ visit, db }) => {
    const { league, teams, page } = await underWay(db, visit);
    await page.locator('.tr-fa').getByRole('button', { name: /^Draft [A-Z]/ }).first().click();
    await page.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
    await expect.poll(async () => Number((await db.query('select n from live_drafts where league_id = $1', [league.id])).rows[0].n)).toBe(1);
    await page.getByRole('tab', { name: 'Team', exact: true }).click();
    await page.getByRole('tab', { name: 'Sun Team' }).click();
    await expect(page.locator('.ld-teampick button').first()).toHaveText(/Sun Team \(your side\)/);
    const rows = page.locator('.st tbody tr');
    await expect(rows).toHaveCount(2);
    const each = (await page.locator('.st__score').allTextContents()).map((t) => Number(t) || 0);
    expect(Number(await page.locator('.sp__head strong').textContent())).toBeCloseTo(each[0] + each[1], 1);
    expect(each[0]).toBeGreaterThan(0);
    await fitsAcross(page);
    expect(await problems(page, 'side')).toEqual([]);
    await rows.filter({ hasText: teams[2].player.name }).getByRole('button').click();
    await expect(page.locator('.ld-teampick button').first()).toContainText(teams[2].player.name);
    // On a teammate's team neither is on. My Team goes back to yours.
    const mine = page.getByRole('tab', { name: 'My Team' });
    await expect(mine).toHaveAttribute('aria-selected', 'false');
    await mine.click();
    await expect(mine).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.ld-teampick button').first()).toContainText('(you)');
});

test('no sides to look at in hard mode or a Solo league', async ({ visit, db }) => {
    for (const settings of [{ hard_mode: true, format: 'versus' }, { format: 'solo' }]) {
        const { page } = await underWay(db, visit, settings);
        await page.getByRole('tab', { name: 'Team', exact: true }).click();
        await expect(page.locator('.ld-teampick')).toBeVisible();
        await expect(page.getByRole('tab', { name: 'My Team' })).toHaveCount(0);
    }
});

test('a search says who drafted someone who’s gone', async ({ visit, db }) => {
    const { league, page } = await underWay(db, visit);
    const draft = page.locator('.tr-fa').getByRole('button', { name: /^Draft [A-Z]/ }).first();
    const name = (await draft.getAttribute('aria-label'))!.replace('Draft ', '');
    await draft.click();
    await page.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
    await expect.poll(async () => Number((await db.query('select n from live_drafts where league_id = $1', [league.id])).rows[0].n)).toBe(1);
    await page.getByPlaceholder('Search by name or school').fill(name);
    const gone = page.getByRole('list', { name: 'Already drafted' }).getByRole('listitem');
    await expect(gone).toHaveCount(1);
    await expect(gone).toContainText('Drafted by you');
    await expect(gone.getByText('Yours')).toBeVisible();
    expect(await gone.getByRole('button').evaluate((x) => getComputedStyle(x).textDecorationLine)).toBe('line-through');
    await fitsAcross(page);
});

test('searching for a school, or picking it in the filters, shows who has its gymnasts', async ({ visit, db }) => {
    const { league, page } = await underWay(db, visit, { up_count: 4 });
    // Every pick so far, by the site.
    for (let i = 0; i < 6; i++) await db.query('select live_draft_autopick($1)', [league.id]);
    const { rows } = await db.query(
        `select t.name as school, count(*)::int as n from live_draft_picks p join gymnasts g on g.id = p.gymnast_id join ncaa_teams t on t.id = g.ncaa_team_id
         where p.league_id = $1 group by 1 order by 2 desc, 1 limit 1`,
        [league.id]
    );
    const { school, n } = rows[0];
    const short = school.split(' ')[0];
    await page.reload();
    const gone = page.getByRole('list', { name: 'Already drafted' }).getByRole('listitem');
    await expect(gone).toHaveCount(0);

    await page.getByPlaceholder('Search by name or school').fill(school);
    await expect(page.getByRole('heading', { name: `Already drafted (${n})` })).toBeVisible();
    await expect(gone).toHaveCount(n);
    await expect(gone.first()).toContainText(/Drafted by /);
    await page.getByRole('button', { name: /^See who has/ }).click();
    await expect(page.getByRole('heading', { name: /^Already drafted/ })).toBeInViewport();

    await page.getByPlaceholder('Search by name or school').fill('');
    await expect(gone).toHaveCount(0);
    const picker = page.locator('.tr-fa');
    await picker.getByRole('button', { name: /^(Sort and )?[Ff]ilters/ }).click();
    await page.getByRole('button', { name: 'School or conference All' }).click();
    await page.getByRole('group', { name: 'School or conference' }).getByRole('checkbox', { name: short }).check();
    await page.getByRole('button', { name: /^Show [\d,]+ gymnast/ }).click();
    await expect(gone).toHaveCount(n);
    await fitsAcross(page);
});

test('the top bar is yellow when you’re up next and green on your turn', async ({ visit, db }) => {
    const { league, page } = await underWay(db, visit);
    const bar = page.getByRole('region', { name: 'On the clock' });
    const pickUntil = async (words: string) => {
        for (let i = 0; i < 8 && !(await bar.getByText(words, { exact: true }).isVisible()); i++) {
            await db.query('select live_draft_autopick($1)', [league.id]);
            await page.reload();
            await expect(bar).toBeVisible();
        }
        await expect(bar.getByText(words, { exact: true })).toBeVisible();
    };
    await pickUntil("You're up next");
    await expect(bar).toHaveClass(/ld-top--next/);
    await pickUntil('Your pick');
    await expect(bar).toHaveClass(/ld-top--you/);
    await expect(bar).not.toHaveClass(/ld-top--next/);
});

test('clearing the list on the Draft tab', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z' });
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, 1, 1), ($1, 4, 2)', [league.host.id]);
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    await page.getByRole('button', { name: 'Clear list' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Clear list' }).click();
    await expect.poll(() => listed(db, league.host.id)).toBe(0);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(() => listed(db, league.host.id)).toBe(2);
});

test('Clear list is at the top of the Draft tab’s list, and Show all shows the rest', async ({ visit, db, isMobile }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z' });
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) select $1, g, g from generate_series(1, 120) g', [league.host.id]);
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    const shot = (name: string) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-${name}.png` });
    const rows = page.locator('.dls__list li');
    await expect(rows.first()).toBeVisible();
    const clear = page.getByRole('button', { name: 'Clear list' });
    await expect(clear).toHaveCount(1);
    // Beside the title on computers, under it on phones, and never touching it or Add gymnasts.
    const [title, link, add] = await Promise.all([page.locator('.dls__title'), clear, page.getByRole('button', { name: 'Add gymnasts' })].map((l) => l.boundingBox()));
    if (isMobile) {
        expect(link!.y).toBeGreaterThanOrEqual(title!.y + title!.height);
        expect(link!.x).toBeCloseTo(title!.x, 0);
    } else expect(link!.x - (title!.x + title!.width)).toBeGreaterThanOrEqual(8);
    expect(add!.x - (link!.x + link!.width)).toBeGreaterThanOrEqual(8);
    expect(title!.height).toBeLessThan(32);
    expect(link!.height).toBeGreaterThanOrEqual(44);
    await fitsAcross(page);
    await shot('list-top');

    const all = page.getByRole('button', { name: 'Show all 120' });
    await all.scrollIntoViewIfNeeded();
    await expect(page.getByRole('button', { name: 'Show 25 more' })).toBeVisible();
    await fitsAcross(page);
    await page.evaluate(() => document.querySelector('.dls__foot')!.scrollIntoView({ block: 'center' }));
    await shot('list-bottom');
    await all.click();
    await expect(rows).toHaveCount(120);
    await expect(page.locator('.dls__more')).toHaveCount(0);

    // A filter hides some of them. Clearing still takes everyone off, and says how many.
    await page.getByPlaceholder('Search your list').fill('Ada');
    await expect.poll(() => rows.count()).toBeLessThan(120);
    await clear.click();
    const ask = page.getByRole('dialog');
    await expect(ask.getByText('This takes all 120 gymnasts off your list.')).toBeVisible();
    await shot('list-ask');
    await ask.getByRole('button', { name: 'Clear list' }).click();
    await expect.poll(() => listed(db, league.host.id)).toBe(0);
    const undo = page.getByRole('button', { name: 'Undo', exact: true });
    expect((await undo.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await shot('list-cleared');
    await undo.click();
    await expect.poll(() => listed(db, league.host.id)).toBe(120);
});

const MORE_SCORES = ['Most recent', 'Last 3 meets', 'Hit rate %', 'Meets competed %', '9.95+ scores', '9.9+ scores', 'Rank on team'];

test('the Draft tab’s score choice changes what shows, never the order', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z' });
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) select $1, g, g from generate_series(1, 60) g', [league.host.id]);
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    // Every third gymnast has an NQS.
    await page.route('**/rest/v1/draft_list_entries?*', async (route: any) => {
        if (route.request().method() !== 'GET') return route.continue();
        const response = await route.fetch();
        const rows = await response.json();
        for (const { gymnasts: g } of rows) if (g) for (const e of ['vault', 'bars', 'beam', 'floor']) g[`${e}_nqs`] = g.id % 3 === 0 ? 9.5 + g.id / 1000 : null;
        await route.fulfill({ response, json: rows });
    });
    let loads = 0;
    page.on('request', (r: any) => r.url().includes('gymnast_event_season_metrics') && loads++);
    await page.reload();
    const shot = (name: string) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-${name}.png` });
    const rows = page.locator('.dls__list li');
    const scores = (n: number) => rows.nth(n).locator('.tr-g__evv').allTextContents();
    const order = () => page.locator('.dls__list .tr-g__who').allTextContents();
    const bar = page.locator('.dl-search');
    const pick = async (name: string) => {
        await bar.locator('.dl-scores button').first().click();
        const options = bar.getByRole('option');
        const more = MORE_SCORES.includes(name);
        // With one of More's picked, the menu opens there.
        const [back, on] = [bar.getByRole('button', { name: 'More, back to the first scores' }), bar.getByRole('button', { name: 'More', exact: true })];
        if (more && (await on.count())) await on.click();
        if (!more && (await back.count())) {
            await back.click();
            // Tapping the same place again right away counts as a double tap.
            await page.waitForTimeout(450);
        }
        await expect(more ? back : on).toBeVisible();
        // All of it is on screen, wherever the page was.
        await expect(options.last()).toBeInViewport({ ratio: 1 });
        await expect(options).toHaveText(more ? MORE_SCORES : ['Average', 'NQS', 'Median', 'Season high', 'Level 10 high']);
        await fitsAcross(page);
        await shot(`menu-${name}`);
        await bar.getByRole('option', { name, exact: true }).click();
    };
    // The bottom of the tab says what the one that's picked means, in the FAQ's words.
    const meaning = page.locator('.dls__meaning');
    const means = async (name: string) => {
        const { label, means: words } = LIST_STATS.find((s) => s.label === name)!;
        await expect(meaning).toHaveText(`${label}${words}`);
    };
    await expect(rows.first()).toBeVisible();
    await means('Average');
    const [names, averages] = [await order(), await scores(0)];
    await shot('average');

    // Gymnast 3 has an NQS of 9.503. Gymnast 1 has none.
    await pick('NQS');
    expect(await scores(2)).toEqual(['9.503', '9.503', '9.503', '9.503']);
    expect(await scores(0)).toEqual(['–', '–', '–', '–']);
    expect(loads).toBe(0);
    // While the others load, the averages under the new name are hidden.
    let go = () => {};
    const held = new Promise<void>((r) => (go = r));
    await page.route('**/rest/v1/gymnast_event_season_metrics?*', async (route: any) => {
        await held;
        await route.continue();
    });
    await pick('Median');
    await expect(rows.first().locator('.tr-g__evs')).toBeHidden();
    go();
    await expect(rows.first().locator('.tr-g__evs')).toBeVisible();
    const seen = [averages.join()];
    let loaded = 0;
    for (const name of ['Median', 'Most recent', 'Season high']) {
        await pick(name);
        await expect(bar.locator('.dl-scores button')).toHaveText(name);
        await means(name);
        expect(await order()).toEqual(names);
        await expect.poll(async () => (await scores(0)).join()).not.toBe(seen.at(-1));
        seen.push((await scores(0)).join());
        // Loaded once, for all of them.
        loaded ||= loads;
        expect(loads).toBe(loaded);
        await shot(name);
    }
    // The rest comes from Gymnast stats, also loaded once.
    let seasons = 0;
    page.on('request', (r: any) => r.url().includes('rpc/gymnast_season_scores') && seasons++);
    for (const [name, written] of [['Last 3 meets', /^\d+\.\d{3}$/], ['Hit rate %', /^\d+%$/], ['Meets competed %', /^\d+%$/], ['9.95+ scores', /^\d+$/], ['9.9+ scores', /^\d+$/], ['Rank on team', /^#\d+$/]] as const) {
        await pick(name);
        await expect(bar.locator('.dl-scores button')).toHaveText(name);
        await means(name);
        await expect(rows.first().locator('.tr-g__evs')).toBeVisible();
        const all = (await page.locator('.dls__list .tr-g__evv').allTextContents()).filter((t) => t !== '–');
        // The made-up schools have no meets to be a share of.
        if (name !== 'Meets competed %') expect(all.length).toBeGreaterThan(0);
        for (const t of all) expect(t).toMatch(written);
        expect(await order()).toEqual(names);
        expect(seasons).toBe(1);
        await fitsAcross(page);
        await shot(name);
    }
    // Only the numbers changed, never the order, and the rows can still be dragged.
    expect(await order()).toEqual(names);
    await expect(rows.first().locator('.dls__grip')).toBeVisible();

    // The scores are the only choice: nothing here hides gymnasts.
    await expect(bar.locator('.pf__button')).toHaveCount(0);
    await pick('Average');
    await expect.poll(() => scores(0)).toEqual(averages);
    expect(await order()).toEqual(names);

    expect(await problems(page)).toEqual([]);
});

test('your list on the Add gymnasts screen has the same menu of scores, and keeps the dots', async ({ visit, db, isMobile }, info) => {
    test.skip(isMobile, 'Your list isn’t on that screen on phones.');
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z' });
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) select $1, g, g from generate_series(1, 60) g', [league.host.id]);
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    await page.getByRole('button', { name: 'Add gymnasts' }).click();
    await page.getByRole('button', { name: 'Skip' }).click();
    const list = page.locator('.dl-list');
    const rows = list.locator('.dl-rows li');
    const names = await rows.locator('.tr-g__who').allTextContents();
    for (const width of [1280, 800]) {
        await page.setViewportSize({ width, height: 800 });
        for (const name of ['Median', 'Season high', 'Average']) {
            await list.locator('.dl-scores button').first().click();
            if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-popup-${width}-menu.png` });
            await list.getByRole('option', { name }).click();
            await expect(rows.first().locator('.tr-g__evs')).toBeVisible();
            await expect(rows.first().locator('.dls__grip')).toBeVisible();
            expect(await rows.locator('.tr-g__who').allTextContents()).toEqual(names);
            await fitsAcross(page);
        }
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-popup-${width}.png` });
    }
});

test('hard mode has no scores to pick on the Draft tab', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z', hard_mode: true });
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, 1, 1), ($1, 4, 2)', [league.host.id]);
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    await expect(page.getByRole('button', { name: 'Clear list' })).toBeVisible();
    await expect(page.locator('.dls .dl-scores')).toHaveCount(0);
    await expect(page.locator('.dls__meaning')).toHaveCount(0);
});

/** Nobody on event e for some gymnasts, and an NQS for only some. */
async function mixed(page: any) {
    await page.route('**/rest/v1/gymnasts?*', async (route: any) => {
        const response = await route.fetch();
        const rows = await response.json();
        if (!Array.isArray(rows)) return route.fulfill({ response });
        for (const g of rows) {
            if (g.id % 2 === 0) Object.assign(g, { beam_avg: null, competes_beam: false, is_all_around: false });
            for (const e of ['vault', 'bars', 'beam', 'floor']) g[`${e}_nqs`] = g.id % 3 === 0 && g[`${e}_avg`] != null ? 9.5 + g.id / 1000 : null;
        }
        await route.fulfill({ response, json: rows });
    });
}

test('both sides show while you pick, with what each teammate still needs', async ({ visit, db }) => {
    const { league, teams, page } = await underWay(db, visit, { format: 'versus', side_names: ['Sun', 'Moon'], up_count: 3, count_score: 2 });
    await db.query(`select set_config('gymcord.groups', 'on', false)`);
    for (const [i, t] of teams.entries()) await db.query('update league_members set group_no = $2 where id = $1', [t.id, 1 + (i % 2)]);
    await db.query(`select set_config('gymcord.groups', '', false)`);
    await mixed(page);
    await page.reload();
    for (let i = 0; i < 3; i++) await db.query('select live_draft_autopick($1)', [league.id]);
    const line = page.getByRole('button', { name: /^(Potential|By NQS|By median|By high)/ });
    await expect(line).toContainText(/Sun Team .*Moon Team /);
    await fitsAcross(page);
    await line.click();
    const table = page.getByRole('table', { name: 'Gymnasts still needed for 2 scores an event' });
    await expect(table.locator('tbody tr')).toHaveCount(2);
    // Each team has its own gaps. Nothing adds them up.
    await expect(table.locator('tbody td strong').first()).toBeVisible();
    await expect(page.locator('.sp .ea__event strong')).toHaveCount(0);

    const total = page.locator('.sp__head strong');
    const average = await total.innerText();
    await page.locator('.sp__by button').first().click();
    await page.getByRole('option', { name: 'NQS' }).click();
    await expect(total).not.toHaveText(average);
    // The line up top and the total always agree.
    await expect(line).toContainText(await total.innerText());
    await page.locator('.sp__by button').first().click();
    await page.getByRole('option', { name: 'Median' }).click();
    await expect(page.getByText(/medians from 2026/)).toBeVisible();
    // Phones hide the line while the page is scrolled down.
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(line).toContainText('By median');
    await expect(line).toContainText(await total.innerText());
    await fitsAcross(page);
    await page.locator('.sp__by button').first().click();
    await page.getByRole('option', { name: 'Season high' }).click();
    await expect(page.getByText(/season highs from 2026/)).toBeVisible();
    await fitsAcross(page);
    expect(await problems(page)).toEqual([]);
});

/** Drags a row by its dots onto another one. */
async function dragRow(page: any, rows: any, from: number, to: number) {
    // Away from the edges, where a drag scrolls.
    await rows.nth(to).evaluate((el: Element) => el.scrollIntoView({ block: 'center' }));
    // The bar at the top gets smaller after a scroll, which moves the rows.
    await page.waitForTimeout(500);
    const [a, b] = await Promise.all([from, to].map((n) => rows.nth(n).locator('.dls__grip').boundingBox()));
    await page.mouse.move(a.x + 5, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + 5, b.y + b.height / 2, { steps: 10 });
    await page.mouse.move(b.x + 5, b.y + b.height / 2 + (to > from ? 6 : -6), { steps: 4 });
    await page.waitForTimeout(250);
    await page.mouse.up();
}

test('in the live draft, another score or a search leaves your order alone, and the drag dots stay', async ({ visit, db, isMobile }, info) => {
    const { league, page } = await underWay(db, visit);
    await mixed(page);
    await page.reload();
    const saved = async () => (await db.query('select gymnast_id from draft_list_entries where league_member_id = $1 order by rank', [league.host.id])).rows.map((r: any) => r.gymnast_id);
    const before = await saved();
    await page.getByRole('tab', { name: /^Draft list/ }).click();
    const rows = page.locator('.ld-mylist li');
    await expect(rows).toHaveCount(15);
    const numbers = () => page.locator('.ld-mylist .dl-rank').allTextContents();
    const inOrder = await numbers();
    const averages = await rows.last().locator('.tr-g__evv').allTextContents();
    const bar = page.locator('.dl-search');
    const pick = async (name: string) => {
        await bar.locator('.dl-scores button').first().click();
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-room-menu.png` });
        await bar.getByRole('option', { name }).click();
    };
    await pick('NQS');
    // 75 has the best NQS and stays 15th. Only the numbers changed.
    await expect.poll(() => rows.last().locator('.tr-g__evv').allTextContents()).not.toEqual(averages);
    expect(await numbers()).toEqual(inOrder);
    await expect(page.locator('.ld-mylist .dls__grip')).toHaveCount(15);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-room-nqs.png` });
    await fitsAcross(page);
    expect(await saved()).toEqual(before);
    // She can still be moved.
    await rows.nth(2).locator('.dls__grip').focus();
    await page.keyboard.press('ArrowUp');
    await expect.poll(async () => (await saved()).slice(0, 3)).toEqual([before[0], before[2], before[1]]);
    if (!isMobile) {
        await dragRow(page, rows, 1, 2);
        await expect.poll(async () => (await saved()).slice(0, 3)).toEqual(before.slice(0, 3));
    } else {
        await rows.nth(1).locator('.dls__grip').focus();
        await page.keyboard.press('ArrowDown');
        await expect.poll(async () => (await saved()).slice(0, 3)).toEqual(before.slice(0, 3));
    }

    // Part of the list, still in its order.
    const search = page.getByPlaceholder('Search your list');
    await search.fill('o');
    await expect(rows).not.toHaveCount(15);
    const some = await rows.count();
    expect(some).toBeGreaterThan(3);
    await expect(rows.locator('.dls__grip')).toHaveCount(some);

    // The dots stay. Moved down past the next one here, she goes right after her on the whole list, and nobody else changes order.
    const spots = (await numbers()).map(Number);
    const after = (from: number, to: number, l: number[]) => { const next = [...l]; next.splice(to - 1, 0, ...next.splice(from - 1, 1)); return next; };
    const moved = after(spots[0], spots[2], before);
    if (isMobile) {
        await rows.nth(0).locator('.dls__grip').focus();
        await page.keyboard.press('ArrowDown');
        await expect.poll(saved).toEqual(after(spots[0], spots[1], before));
        await page.keyboard.press('ArrowDown');
    } else await dragRow(page, rows, 0, 2);
    await expect.poll(saved).toEqual(moved);
    // Moved back up, she goes right before the one she passed.
    if (isMobile) {
        await rows.nth(2).locator('.dls__grip').focus();
        await page.keyboard.press('ArrowUp');
        await page.keyboard.press('ArrowUp');
    } else await dragRow(page, rows, 2, 0);
    await expect.poll(async () => (await saved()).indexOf(before[spots[0] - 1])).toBe(spots[1] - 2);
    await page.getByRole('button', { name: new RegExp(`^Number ${spots[1] - 1},`) }).click();
    await page.keyboard.type(String(spots[0]));
    await page.keyboard.press('Enter');
    await expect.poll(saved).toEqual(before);

    // A typed number still moves her on the whole list.
    await page.getByRole('button', { name: /^Number 15,/ }).click();
    await page.keyboard.type('1');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await saved())[0]).toBe(before[14]);

    // With averages and no search, a short list on a computer has no search box. Anything on can still be turned off.
    await search.fill('');
    await expect(rows).toHaveCount(15);
    await db.query('select live_draft_autopick($1)', [league.id]);
    await expect(rows).toHaveCount(14);
    for (let left = 13; left >= 11; left--) {
        await rows.last().getByRole('button', { name: /^Remove / }).click();
        await expect(rows).toHaveCount(left);
    }
    await pick('Average');
    await expect(bar).toHaveCount(isMobile ? 1 : 0);
    await expect(page.locator('.ld-mylist .dls__grip')).toHaveCount(11);
});

test('hard mode shows no side scores, and has no scores to pick for the list', async ({ visit, db }) => {
    const { page, league } = await underWay(db, visit, { hard_mode: true });
    for (let i = 0; i < 3; i++) await db.query('select live_draft_autopick($1)', [league.id]);
    await page.getByRole('tab', { name: /^Draft list/ }).click();
    await expect(page.locator('.ld-sides')).toHaveCount(0);
    await expect(page.getByPlaceholder('Search your list')).toBeVisible();
    await expect(page.locator('.dl-search .dl-scores, .dl-search .pf__button')).toHaveCount(0);
    await page.getByRole('tab', { name: 'Team', exact: true }).click();
    await expect(page.locator('.sp, .sp__by')).toHaveCount(0);
});

/** How far each event's letters are from the scores under them, in px. */
const drift = (page: any, list: string) =>
    page.evaluate((list: string) => {
        const heads = [...document.querySelector(list)!.parentElement!.querySelectorAll('.ev-heads span')].filter((x) => x.getClientRects().length > 0);
        const right = (x: Element) => x.getBoundingClientRect().right;
        return ['vault', 'bars', 'beam', 'floor'].map((e, i) => Math.round(right(heads[i]) - right(document.querySelector(`${list} .tr-g__ev--${e}`)!)));
    }, list);

test('event letters sit over their scores, in a search too', async ({ visit, db }, info) => {
    const { page, league } = await underWay(db, visit);
    const search = () => page.getByPlaceholder('Search your list').fill('a');
    const near = async (list: string) => { const d = await drift(page, list); console.log(info.project.name, list, d); expect.soft(Math.max(...d.map(Math.abs))).toBeLessThanOrEqual(3); };
    await page.getByRole('tab', { name: /^Draft list/ }).click();
    await near('.ld-mylist');
    // On your turn, the Draft button is beside the scores and never on top of them.
    const row = page.locator('.ld-mylist li').first();
    const scores = (await row.locator('.tr-g__evs').boundingBox())!;
    const button = (await row.getByRole('button', { name: /^Draft / }).boundingBox())!;
    expect.soft(button.x - (scores.x + scores.width)).toBeGreaterThanOrEqual(4);
    // All four fit beside the logo.
    const logo = (await row.locator('.tr-g > :first-child').boundingBox())!;
    expect.soft(scores.x).toBeGreaterThanOrEqual(logo.x + logo.width);
    if (info.project.name === 'phone') await search();
    else {
        await row.getByRole('button', { name: /^Move / }).waitFor();
        await page.setViewportSize({ width: 1100, height: 700 });
        await near('.ld-mylist');
        await fitsAcross(page);
    }
    await near('.ld-mylist');
    await db.query('select live_draft_autopick($1)', [league.id]);
    // Not your turn: a computer shows the X in place of the Draft button.
    if (info.project.name !== 'phone') {
        await expect(row.getByRole('button', { name: /^Remove / })).toBeVisible();
        await near('.ld-mylist');
    }
    await page.getByRole('tab', { name: 'Team', exact: true }).click();
    await page.locator('.ld-teampick button').first().click();
    await page.getByRole('option').filter({ hasNotText: '(you)' }).first().click();
    await page.waitForTimeout(500);
    const auto = await addLeague(db, league.host.player, { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z' });
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) select $1, g, g - 60 from generate_series(61, 80) g', [auto.host.id]);
    await page.goto(`/fantasy/#/leagues/${auto.host.id}/draft`);
    // The draft room had a list too, so wait for this page's.
    await expect(page.locator('.ld')).toHaveCount(0);
    await expect(page.locator('.dls__list li').first()).toBeVisible();
    await expect(page.locator('.ev-heads').first()).toBeVisible();
    await near('.dls__list');
    await page.getByPlaceholder('Search your list').fill('a');
    await expect(page.locator('.dls__grip').first()).toBeVisible();
    await near('.dls__list');
});

test('the scores menu stays beside the scoring potential at every width, also with a scroll bar', async ({ visit, db }, info) => {
    const { page } = await underWay(db, visit, { format: 'solo' });
    await page.getByRole('tab', { name: /^Team/ }).click();
    // A long name without spaces, picked in the team menu, stays inside too.
    await page.locator('.ld-teampick .gds-dropdown__label').evaluate((e) => (e.textContent = 'averyveryverylongusername_1234567'));
    const panel = page.locator('.ld-panel').last();
    const label = panel.getByText('Scoring potential', { exact: true });
    for (const width of info.project.name === 'phone' ? [390, 320] : [1440, 1100]) {
        await page.setViewportSize({ width, height: 700 });
        // As narrow as a scroll bar that always shows makes it.
        if (info.project.name !== 'phone') await panel.evaluate((e) => (e.style.width = '300px'));
        // The page may still be moving to its new width.
        await expect(async () => {
            const text = (await label.boundingBox())!;
            const menu = (await panel.getByRole('group', { name: 'Scores to use for scoring potential' }).boundingBox())!;
            const events = (await panel.getByRole('list', { name: 'Scoring potential by event' }).boundingBox())!;
            expect(Math.abs(menu.y - text.y)).toBeLessThan(8);
            expect(menu.x).toBeGreaterThan(text.x + 116);
            expect(menu.y + menu.height).toBeLessThan(events.y);
        }).toPass({ timeout: 5000 });
        await fitsAcross(page);
    }
});

test('on a computer, the sparkle by Autopick makes your list say what each gymnast adds', async ({ visit, db, isMobile }, info) => {
    const { league, page } = await underWay(db, visit, { format: 'solo', up_count: 3, count_score: 1 });
    // Five gymnasts at each school count: 1 to 50. 51 to 55 don't.
    await db.query('delete from draft_list_entries where league_member_id = $1', [league.host.id]);
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) select $1, g, g - 40 from generate_series(41, 55) g', [league.host.id]);
    await page.route('**/rest/v1/gymnast_club_highs?*', (route: any) => route.fulfill({ json: [{ gymnast_id: 43, level: '10', aa: 39.25, vault: 9.9, bars: 9.8, beam: 9.7, floor: 9.85, source_url: 'x' }] }));
    // 42 only does beam. 43 has no college scores.
    await page.route('**/rest/v1/gymnasts?*', async (route: any) => {
        const response = await route.fetch();
        const rows = await response.json();
        if (!Array.isArray(rows)) return route.fulfill({ response });
        for (const g of rows) {
            if (g.id === 42) Object.assign(g, { vault_avg: null, bars_avg: null, floor_avg: null, competes_vault: false, competes_bars: false, competes_floor: false, is_all_around: false });
            if (g.id === 43) Object.assign(g, { vault_avg: null, bars_avg: null, beam_avg: null, floor_avg: null, season_average: null, competes_vault: false, competes_bars: false, competes_beam: false, competes_floor: false, is_all_around: false, class_year: 'FR' });
        }
        await route.fulfill({ response, json: rows });
    });
    await page.reload();
    await page.getByRole('tab', { name: /^Draft list/ }).click();
    const rows = page.locator('.ld-mylist li');
    await expect(rows).toHaveCount(15);
    if (isMobile) {
        // Phones have her scores in the row instead.
        await expect(page.locator('.ld-adds')).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Show what she adds to your team' })).toHaveCount(0);
        return;
    }
    // The logo says the school.
    await expect(page.locator('.ld-mylist .tr-g__school')).toHaveCount(0);
    await expect(rows.nth(2)).toContainText('No 2026 scores');
    // Nobody is told about it: it starts off, with no explanation.
    const adds = page.getByRole('button', { name: 'Show what she adds to your team' });
    await expect(adds).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.ld-adds')).toHaveCount(0);
    await expect(page.locator('.ld-adds__about')).toHaveCount(0);
    await adds.click();
    await expect(rows.nth(0)).toContainText(/\+39\.\d\dFills all 4/);
    await expect(rows.nth(1)).toContainText(/\+9\.\d\dFills BB/);
    await expect(rows.nth(2)).toContainText('FR · Level 10 high 39.25');
    await expect(rows.nth(2).locator('.ld-adds__n')).toHaveCount(0);
    // Nothing is cut off, and the notes stay left of the button.
    expect(await page.locator('.ld-adds__why').evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent))).toEqual([]);
    await expect(rows.last()).toContainText('Not likely to count');
    await expect(page.locator('.ld-adds__about')).toContainText('5 best averages at her school');
    // Your own team isn't held to that.
    await expect(page.locator('.ld-adds__about')).not.toContainText('your own team');
    await fitsAcross(page);
    expect(await problems(page, 'pick help')).toEqual([]);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-pick-help.png` });

    // With every event full, the all-arounders below add next to nothing.
    await db.query('select live_draft_autopick($1)', [league.id]);
    for (let i = 0; i < 4 && (await db.query('select count(*)::int as n from live_draft_picks where league_id = $1 and league_member_id = $2', [league.id, league.host.id])).rows[0].n === 0; i++) await db.query('select live_draft_autopick($1)', [league.id]);
    await expect(rows.filter({ hasText: '+0.00Little gain' }).first()).toBeVisible();

    // Another score shows its own numbers instead. Turning the sparkle on again brings averages, and what she adds, back.
    const menu = page.locator('.dl-search .dl-scores');
    await menu.locator('button').first().click();
    await menu.getByRole('option', { name: 'NQS' }).click();
    await expect(page.locator('.ld-adds')).toHaveCount(0);
    await adds.click();
    await adds.click();
    await expect(page.locator('.ld-adds').first()).toBeVisible();
    await expect(menu).toHaveText('Average');

    // It stays on after a reload. Off brings the scores back.
    await page.reload();
    await expect(page.locator('.ld-adds').first()).toBeVisible();
    await adds.click();
    await expect(page.locator('.ld-adds')).toHaveCount(0);
    await expect(rows.last().locator('.tr-g__evs')).toBeVisible();
    await page.reload();
    await expect(rows.first()).toBeVisible();
    await expect(adds).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.ld-adds')).toHaveCount(0);
    await adds.click();
    await expect(page.locator('.ld-adds').first()).toBeVisible();
});

test('hard mode never says what a gymnast adds', async ({ visit, db }) => {
    const { page } = await underWay(db, visit, { format: 'solo', hard_mode: true });
    await page.getByRole('tab', { name: /^Draft list/ }).click();
    await expect(page.locator('.ld-mylist li')).toHaveCount(15);
    await expect(page.locator('.ld-adds')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Show what she adds to your team' })).toHaveCount(0);
});

test('the best scores on a draft list are green, by the number on screen', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2026-12-28T17:00:00Z' });
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, 61, 1), ($1, 62, 2)', [league.host.id]);
    const page = await visit('/updates', league.host.player);
    // Other tests share these gymnasts, so only this page sees these scores.
    await page.route(/\/draft_list_entries\?/, async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        const response = await route.fetch();
        const rows = await response.json();
        for (const { gymnasts: g } of rows) if (g) Object.assign(g, { vault_avg: 9.9, bars_avg: 9.8996, beam_avg: 9.899, floor_avg: 9.7, competes_vault: true, competes_bars: true, competes_beam: true, competes_floor: true });
        await route.fulfill({ response, json: rows });
    });
    await page.evaluate((id) => (location.hash = `#/leagues/${id}/draft`), league.host.id);
    const first = page.locator('.dls__list li').first();
    await expect(first.locator('.tr-g__evv')).toHaveText(['9.900', '9.900', '9.899', '9.700']);
    await expect(first.locator('.tr-g__evv--top')).toHaveCount(2);
    // The draft pool beside it follows the same rule, also with one event picked.
    await page.getByRole('button', { name: 'Add gymnasts' }).click();
    const pool = page.locator('.dl-find .tr-pick');
    await expect(pool.first()).toBeVisible();
    const check = async () => {
        const seen = await pool.locator('.tr-g__evv, .tr-g__avg').evaluateAll((all: Element[]) => all.map((e) => [parseFloat(e.textContent!), /--top/.test(e.className)] as const));
        expect(seen.some(([, green]) => green)).toBe(true);
        for (const [score, green] of seen) expect(green, String(score)).toBe(score >= 9.9);
    };
    await check();
    await page.getByRole('button', { name: 'Skip' }).click();
    await page.locator('.dl-find').getByRole('tab', { name: 'VT' }).click();
    await expect(pool.first().locator('.tr-g__avg')).toBeVisible();
    await check();
});
