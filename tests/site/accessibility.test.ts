import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, test, type Moment } from './fixtures';

test('pages anyone can open', async ({ visit }) => {
    const page = await visit('/');
    const found: string[] = [];
    for (const path of ['/', '/why', '/faq', '/gymnasts', '/feedback', '/credits', '/updates', '/add-to-phone']) {
        await page.goto(`/fantasy/#${path}`);
        found.push(...(await problems(page, path)));
    }
    expect(found).toEqual([]);
});

for (const moment of ['preseason', 'season'] as Moment[]) {
    test.describe(moment, () => {
        test.use({ moment });
        test('league pages', async ({ visit, db }) => {
            const league = await addLeague(db, await addPlayer(db, 'Host'));
            const rival = await addTeam(db, league, await addPlayer(db, 'Rival'));
            await addGymnasts(db, league.host, [11, 12, 13, 14, 15]);
            await addGymnasts(db, rival, [21, 22, 23]);
            if (moment === 'season') for (const week of [1, 2, 3, 4]) await putUp(db, league.host, week, 'beam', [11, 12]);
            const home = `/leagues/${league.host.id}`;
            const page = await visit(home, league.host.player);
            const found: string[] = [];
            for (const path of [home, `${home}/lineups`, `${home}/trades`, `${home}/leaderboard`, `${home}/analytics`, `${home}/info`, '/gymnasts', '/join']) {
                await page.goto(`/fantasy/#${path}`);
                found.push(...(await problems(page, path)));
            }
            expect(found).toEqual([]);
        });
    });
}

test('screen readers hear which league and page is open', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'));
    const page = await visit(`/leagues/${league.host.id}/leaderboard`, league.host.player);
    await expect(page.getByRole('button', { name: league.name })).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Primary' });
    await expect(nav.locator('[aria-current="page"]')).toHaveText('Leaderboard');
    await nav.getByRole('button', { name: 'Trades' }).click();
    await expect(nav.locator('[aria-current="page"]')).toHaveText('Trades');
});

test('the stats page', async ({ visit, db }) => {
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    await expect(page.getByRole('button', { name: /^View performance detail/ }).first()).toBeVisible();
    expect(await problems(page, '/gymnasts')).toEqual([]);
});

test('the keyboard opens a gymnast from the stats table', async ({ visit, db }) => {
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    const name = page.getByRole('button', { name: /^View performance detail/ }).first();
    await name.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(1);
});

// Words on a colored button or tag are the easiest to get wrong, light mode first.
test.describe('buttons and tags', () => {
    test.use({ moment: 'season' });
    for (const settings of [{ trade_mode: 'waiver' }, { trade_mode: 'no_trades' }]) {
        test(`answers on Trades, ${settings.trade_mode}`, async ({ visit, db }) => {
            const league = await addLeague(db, await addPlayer(db, 'Host'), settings);
            await addGymnasts(db, league.host, [11, 12, 13]);
            await db.query('set session_replication_role = replica'); // answers normally come from the site, not from a player
            for (const [i, status] of ['pending', 'won', 'lost', 'invalid'].entries())
                await db.query('insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, status) values ($1, $2, $3, 11, $4)', [league.id, league.host.id, 41 + i, status]);
            for (const [i, status] of ['pending', 'approved', 'declined', 'failed'].entries())
                await db.query(`insert into trade_requests (league_id, league_member_id, drop_ids, add_ids, reason, status) values ($1, $2, '{11}', $3, 'She is hurt', $4)`, [league.id, league.host.id, [51 + i], status]);
            await db.query('set session_replication_role = origin');
            const page = await visit(`/leagues/${league.host.id}/trades`, league.host.player);
            for (const tag of settings.trade_mode === 'waiver' ? ['Won', 'Lost', 'Not possible'] : ['Waiting on league host', 'Approved', 'Declined']) await expect(page.locator('.tr-chip', { hasText: tag }).first()).toBeVisible();
            expect(await problems(page, 'Trades')).toEqual([]);
        });
    }

    test('removing a team', async ({ visit, db }) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'));
        const rival = await addTeam(db, league, await addPlayer(db, 'Rival'));
        const page = await visit(`/leagues/${league.host.id}/info`, league.host.player);
        await page.getByRole('button', { name: `Manage ${rival.name}` }).click();
        await page.getByRole('button', { name: /Remove team/ }).click();
        await expect(page.getByRole('button', { name: 'Remove team' })).toBeVisible();
        expect(await problems(page, 'Remove team')).toEqual([]);
    });

    test('the time left on the last day before lineups lock', async ({ visit, db }) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'));
        // Thursday afternoon. Week 4 locks Friday at 9 AM Eastern.
        await db.query("insert into qa_time_travel (user_id, offset_interval) values ($1, timestamptz '2027-01-28 20:00Z' - now())", [league.host.player.id]);
        const page = await visit(`/leagues/${league.host.id}/lineups`, league.host.player);
        await expect(page.locator('.lu-ribbon--urgent')).toContainText('left');
        expect(await problems(page, 'Last day')).toEqual([]);
    });

    test('an injured gymnast', async ({ visit, db }) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'));
        const { rows } = await db.query('select id, first_name, last_name from gymnasts order by id desc limit 2');
        await addGymnasts(db, league.host, rows.map((g) => Number(g.id)));
        const page = await visit('/', league.host.player);
        for (const [i, status] of ['short_term', 'long_term'].entries()) {
            const g = rows[i];
            await db.query('update gymnasts set injury_status = $2 where id = $1', [g.id, status]);
            await page.goto(`/fantasy/#/leagues/${league.host.id}/lineups`);
            await page.reload();
            await page.getByRole('button', { name: new RegExp(`${g.first_name} ${g.last_name}`) }).first().click();
            await expect(page.locator(`.gsheet__injury--${status}`)).toBeVisible();
            expect(await problems(page, status)).toEqual([]);
            await db.query(`update gymnasts set injury_status = 'healthy' where id = $1`, [g.id]);
        }
    });
});
