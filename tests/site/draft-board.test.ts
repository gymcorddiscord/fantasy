import type pg from 'pg';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'preseason' });

/** A league of `size` teams. In a snake, `seat(n)` makes pick n, from 0. */
async function draftLeague(db: pg.Client, size: number, settings: object) {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_order: 'snake', random_draft_order: false, roster_size: 5, up_count: 2, count_score: 1, ...settings });
    const teams = [league.host];
    for (let i = 1; i < size; i++) teams.push(await addTeam(db, league, await addPlayer(db, 'Jo'), `Team ${i + 1}`));
    const seat = (n: number) => teams[Math.floor(n / size) % 2 ? size - 1 - (n % size) : n % size];
    return { league, teams, seat };
}

async function autodrafted(db: pg.Client, size: number, settings = {}) {
    const made = await draftLeague(db, size, { draft_style: 'autodraft', autodraft_start_at: '2026-12-27T01:00:00Z', ...settings });
    const { rows } = await db.query(`insert into league_transactions (league_id, kind) values ($1, 'autodraft') returning id`, [made.league.id]);
    for (let n = 0; n < size * 5; n++) await db.query(`insert into league_transaction_items (transaction_id, league_member_id, team_name, gymnast_id, action) values ($1, $2, $3, $4, 'add')`, [rows[0].id, made.seat(n).id, made.seat(n).name, n + 1]);
    await db.query('update leagues set autodraft_completed_at = now() where id = $1', [made.league.id]);
    return made;
}

test('after an autodraft: the board, every team’s scoring potential and its place', async ({ visit, db }, info) => {
    const { league } = await autodrafted(db, 3);
    const page = await visit(`/leagues/${league.host.id}/draft-results`, league.host.player);
    if (info.project.name === 'phone') {
        // Averages of 9.950, 9.947 and 9.944. Each event is rounded first, so two teams are level and share first place.
        await expect(page.locator('.db-teams li')).toHaveText([/1st.*You.*39\.80/, /1st.*Team 2.*39\.80/, /3rd.*Team 3.*39\.76/]);
        await expect(page.locator('.dr-pick')).toHaveCount(15);
        await expect(page.locator('.ld-board')).toHaveCount(0);
    } else {
        const board = page.locator('.ld-board');
        await expect(board.locator('thead th')).toHaveText(['Round', /You.*39\.80.*1st/, /Team 2.*39\.80.*1st/, /Team 3.*39\.76.*3rd/]);
        // A snake turns around in round 2.
        await expect(board.locator('tbody tr').nth(1).locator('.db-n')).toHaveText([/6$/, /5$/, /4$/]);
        await board.getByRole('button').first().click();
        await expect(page.getByRole('dialog')).toContainText('Ada Archer');
        await page.keyboard.press('Escape');
        await page.getByText('List', { exact: true }).click();
        await expect(board).toHaveCount(0);
        await expect(page.locator('.dr-pick')).toHaveCount(15);
        await page.getByText('Board', { exact: true }).click();
    }
    await fitsAcross(page);
    expect(await problems(page)).toEqual([]);
});

test('hard mode hides the totals until the draft ends', async ({ visit, db }, info) => {
    for (const hard of [false, true]) {
        const { league, teams, seat } = await draftLeague(db, 3, { draft_style: 'live', hard_mode: hard, autodraft_start_at: '2026-12-28T17:00:00Z' });
        await db.query(`insert into live_drafts (league_id, phase, team_ids, turn_order, rounds, seconds, n, turn_ends_at, auto_at, started_at) values ($1, 'live', $2, 'snake', 5, 600, 4, now() + interval '9 minutes', now() + interval '9 minutes', now())`, [league.id, teams.map((t) => t.id)]);
        for (let n = 0; n < 4; n++) await db.query('insert into live_draft_picks (league_id, n, league_member_id, gymnast_id) values ($1, $2, $3, $4)', [league.id, n, seat(n).id, n + 1]);
        const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
        const main = page.getByRole('main');
        await main.getByText(info.project.name === 'phone' ? 'Board' : 'Draft board', { exact: true }).click();
        await expect(main.locator(info.project.name === 'phone' ? '.ld-log' : '.ld-board')).toContainText('Archer');
        if (hard) {
            await expect(main.getByText('Scoring potential')).toHaveCount(0);
            await expect(main.locator('.db-total, .db-teams')).toHaveCount(0);
        } else {
            await expect(main.locator('.db-bar')).toContainText('Each team’s best average on every event');
            // Nobody has a place while some teams have an extra pick.
            if (info.project.name === 'phone') await expect(main.locator('.db-teams li')).toHaveText([/^You1 pick39\.80$/, /^Jo.*1 pick39\.80$/, /^Jo.*2 picks39\.76$/]);
            else await expect(main.locator('.db-total')).toHaveText(['39.80', '39.80', '39.76']);
        }
        await fitsAcross(page);
    }
});

test('picks stay under the team that made them when the order changed during the draft', async ({ visit, db }, info) => {
    test.skip(info.project.name === 'phone', 'Phones have a list instead');
    const { league, teams } = await draftLeague(db, 3, { draft_style: 'live', autodraft_start_at: '2026-12-28T17:00:00Z' });
    const [one, two, three] = teams.map((t) => t.id);
    await db.query(`insert into live_drafts (league_id, phase, team_ids, turn_order, rounds, seconds, n, turn_ends_at, auto_at, started_at) values ($1, 'live', $2, 'rotating', 5, 600, 4, now() + interval '9 minutes', now() + interval '9 minutes', now())`, [league.id, [one, three, two]]);
    for (const [n, id] of [one, two, three, three].entries()) await db.query('insert into live_draft_picks (league_id, n, league_member_id, gymnast_id) values ($1, $2, $3, $4)', [league.id, n, id, n + 1]);
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    await page.getByRole('main').getByText('Draft board', { exact: true }).click();
    const rows = page.locator('.ld-board tbody tr');
    await expect(rows.nth(0).locator('.db-n')).toHaveText([/1$/, /3$/, /2$/]);
    await expect(rows.nth(1).locator('.db-n')).toHaveText([/6$/, /4$/, /5$/]);
});

test('a big league scrolls inside the board, with rounds and names in view', async ({ visit, db }, info) => {
    test.skip(info.project.name === 'phone', 'phones have a list');
    const { league } = await autodrafted(db, 14);
    const page = await visit(`/leagues/${league.host.id}/draft-results`, league.host.player);
    const board = page.locator('.ld-board');
    await expect(board.locator('thead th')).toHaveCount(15);
    await fitsAcross(page);
    await board.evaluate((el) => el.scrollTo(9999, 9999));
    const edge = (await board.boundingBox())!;
    expect((await board.locator('tbody th').last().boundingBox())!.x).toBeLessThan(edge.x + 10);
    expect((await board.locator('thead th').last().boundingBox())!.y).toBeLessThan(edge.y + 10);
});

test('the scores menu keeps every choice on one line beside the title', async ({ visit, db }, info) => {
    const { league, teams, seat } = await draftLeague(db, 3, { draft_style: 'live', autodraft_start_at: '2026-12-28T17:00:00Z' });
    await db.query(`insert into live_drafts (league_id, phase, team_ids, turn_order, rounds, seconds, n, turn_ends_at, auto_at, started_at) values ($1, 'live', $2, 'snake', 5, 600, 4, now() + interval '9 minutes', now() + interval '9 minutes', now())`, [league.id, teams.map((t) => t.id)]);
    for (let n = 0; n < 4; n++) await db.query('insert into live_draft_picks (league_id, n, league_member_id, gymnast_id) values ($1, $2, $3, $4)', [league.id, n, seat(n).id, n + 1]);
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    const main = page.getByRole('main');
    const phone = info.project.name === 'phone';
    for (const tab of phone ? ['Board', 'Team'] : ['Draft board']) {
        await main.getByText(tab, { exact: true }).first().click();
        const menu = main.getByRole('group', { name: 'Scores to use for scoring potential' });
        await expect(menu).toBeVisible();
        for (const choice of ['Average', 'NQS', 'Median', 'Season high']) {
            await menu.getByRole('button').first().click();
            await menu.getByText(choice, { exact: true }).last().click();
            const label = menu.locator('.gds-dropdown__trigger .gds-dropdown__label');
            await expect(label).toHaveText(choice);
            for (const width of phone ? [360, 320] : [1280, 800]) {
                await page.setViewportSize({ width, height: 844 });
                expect((await label.boundingBox())!.height).toBeLessThan(26);
                const title = (await main.getByText('Scoring potential', { exact: true }).first().boundingBox())!;
                const box = (await menu.boundingBox())!;
                expect(title.x + title.width).toBeLessThan(box.x);
                expect(title.y).toBeLessThan(box.y + box.height);
                expect(box.y).toBeLessThan(title.y + title.height);
                await fitsAcross(page);
            }
        }
    }
});

test('on a phone, a pick shows a 14-letter username and a long last name whole', async ({ visit, db }, info) => {
    test.skip(info.project.name !== 'phone', 'Computers have the table.');
    const { league, teams, seat } = await draftLeague(db, 3, { draft_style: 'live', autodraft_start_at: '2026-12-28T17:00:00Z' });
    await db.query(`insert into live_drafts (league_id, phase, team_ids, turn_order, rounds, seconds, n, turn_ends_at, auto_at, started_at) values ($1, 'live', $2, 'snake', 5, 600, 2, now() + interval '9 minutes', now() + interval '9 minutes', now())`, [league.id, teams.map((t) => t.id)]);
    for (let n = 0; n < 2; n++) await db.query('insert into live_draft_picks (league_id, n, league_member_id, gymnast_id) values ($1, $2, $3, $4)', [league.id, n, seat(n).id, n + 1]);
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    await page.setViewportSize({ width: 360, height: 780 });
    await page.getByRole('main').getByText('Board', { exact: true }).click();
    const row = page.locator('.ld-log li').nth(1);
    const team = row.locator('.ld-log__team');
    const name = row.locator('strong');
    await team.evaluate((e) => (e.textContent = 'absolutevalue1'));
    await name.evaluate((e) => (e.textContent = 'Tia Sumanasekera'));
    expect((await team.boundingBox())!.height).toBeLessThan(26);
    // Two lines, split between the first and last name, inside the row.
    expect((await name.boundingBox())!.height).toBeLessThan(48);
    const right = await name.evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().right; });
    const box = (await row.boundingBox())!;
    expect(right).toBeLessThan(box.x + box.width - 8);
});
