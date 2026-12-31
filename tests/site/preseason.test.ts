import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'preseason' });
const AUTO = { draft_style: 'autodraft', draft_order: 'snake', autodraft_start_at: '2027-01-05T01:00:00Z' };
const DONE = { ...AUTO, autodraft_completed_at: '2026-12-27T01:05:00Z' };
const PAGES = [
    ['leaderboard', 'Standings start when meet data comes in'],
    ['trades', 'Waivers open after Week 1 locks']
];
const league = async (db: any, settings: object) => {
    const l = await addLeague(db, await addPlayer(db, 'Host'), settings);
    return { host: l.host, rival: await addTeam(db, l, await addPlayer(db, 'Rival'), 'Rival Team') };
};

test('before the draft, Leaderboard and Trades say when it is', async ({ visit, db }) => {
    const { rival } = await league(db, AUTO);
    const page = await visit(`/leagues/${rival.id}/leaderboard`, rival.player);
    for (const [path, title] of PAGES) {
        await page.goto(`/fantasy/#/leagues/${rival.id}/${path}`);
        await expect(page.getByRole('heading', { name: title })).toBeVisible();
        await expect(page.getByText(/The autodraft runs Mon,\sJan\s4/)).toBeVisible();
        await expect(page.locator('main').getByRole('link', { name: /draft list|lineup/ })).toHaveCount(0);
        await fitsAcross(page);
    }
    await page.goto(`/fantasy/#/leagues/${rival.id}/leaderboard`);
    await expect(page.getByText('Host Team')).toBeVisible();
    await expect(page.getByRole('link', { name: /Host Team/ })).toHaveCount(0);
});

test('after the draft, teams open from the Leaderboard', async ({ visit, db }) => {
    const { host, rival } = await league(db, { ...DONE, practice_and_drop: false });
    await addGymnasts(db, host, [1, 2, 3]);
    const page = await visit(`/leagues/${rival.id}/leaderboard`, rival.player);
    await expect(page.getByRole('heading', { name: 'Standings start when meet data comes in' })).toBeVisible();
    await expect(page.getByText(/is practice/)).toHaveCount(0);
    await page.getByRole('link', { name: /Host Team/ }).click();
    await expect(page).toHaveURL(new RegExp(`lineups/1\\?team=${host.id}`));
    await expect(page.getByText('Back to my team')).toBeVisible();
});

test('Analytics shows an example that says so and can’t be tapped', async ({ visit, db }) => {
    const { rival } = await league(db, DONE);
    const page = await visit(`/leagues/${rival.id}/analytics`, rival.player);
    await expect(page.getByRole('heading', { name: 'What you’ll see after Week 1 data is in' })).toBeVisible();
    await expect(page.getByText('This is an example. The names and scores are made up.')).toBeVisible();
    await expect(page.getByText('Example', { exact: true })).toHaveCount(3);
    expect(await page.locator('.an-ex a, .an-ex button:visible').count()).toBe(0);
    expect(await page.locator('.an-ex__page').evaluate((e) => (e as HTMLElement).inert)).toBe(true);
    await fitsAcross(page);
});

const place = async (db: any, teams: { id: number }[], groups: (number | null)[]) => {
    await db.query(`select set_config('gymcord.groups', 'on', false)`);
    for (const [i, t] of teams.entries()) await db.query('update league_members set group_no = $2 where id = $1', [t.id, groups[i]]);
    await db.query(`select set_config('gymcord.groups', '', false)`);
};

for (const [format, mine, tiles] of [
    ['versus', 'Your side', ['Season score', 'Weeks won']],
    ['duel', 'Your pair', ['Pair place', 'Pair total']]
] as [string, string, string[]][])
    test(`the Analytics example is a ${format} league, with ${mine} first`, async ({ visit, db }) => {
        const { rival } = await league(db, { ...DONE, format, ...(format === 'versus' ? { side_names: ['Sun', 'Moon'] } : {}) });
        const page = await visit(`/leagues/${rival.id}/analytics`, rival.player);
        const labels = page.locator('.an-ex .an-tile__label');
        await expect(page.getByRole('button', { name: mine })).toHaveAttribute('aria-pressed', 'true');
        await expect(labels).toHaveText(tiles);
        await expect(page.locator('.an-ex .an-contrib li')).toHaveCount(6);
        // Every card says it's an example, and nothing in them can be tapped.
        await expect(page.locator('.an-ex .an-ex__tag')).toHaveCount(await page.locator('.an-ex .an-card').count());
        expect(await page.locator('.an-ex__page a, .an-ex__page button:visible').count()).toBe(0);
        await fitsAcross(page);
        await page.getByRole('button', { name: 'You', exact: true }).click();
        await expect(labels).toHaveText(['Place', 'Season total', 'Average week', 'Best possible score reached']);
        await fitsAcross(page);
    });

test('a Duel league lists teams with their partner', async ({ visit, db }) => {
    const { host, rival } = await league(db, { ...AUTO, format: 'duel' });
    const alone = await addTeam(db, { id: host.leagueId }, await addPlayer(db, 'Alone'), 'Alone Team');
    const page = await visit(`/leagues/${rival.id}/leaderboard`, rival.player);
    await expect(page.getByText('Alone Team')).toBeVisible();
    await expect(page.getByRole('list', { name: /^Pair: / })).toHaveCount(0);
    await place(db, [host, rival, alone], [1, 1, null]);
    await page.reload();
    const pair = page.getByRole('list', { name: /^Pair: / });
    await expect(pair).toHaveCount(1);
    await expect(pair.getByRole('listitem')).toHaveText([/Host Team/, /Rival Team/]);
    await expect(page.getByRole('heading', { name: /^No partner yet 1 team/ })).toBeVisible();
    await fitsAcross(page);
});

test('each trade option says when it opens', async ({ visit, db }) => {
    const { host } = await league(db, { ...DONE, manual_injury_trades: true, any_reason_swaps: true, waiver_start_week: 5 });
    const page = await visit(`/leagues/${host.id}/trades`, host.player);
    await expect(page.getByRole('heading', { name: 'Waivers open after Week 4 locks' })).toBeVisible();
    await expect(page.getByText(/The first waivers run Wed, Feb 3/)).toBeVisible();
    await page.getByRole('tab', { name: 'Requests' }).click();
    // Only injured gymnasts can be replaced this early.
    await expect(page.getByText(/Nobody on your team is marked injured/)).toBeVisible();
    await expect(page.getByText(/Trades for any other reason open when Week 1 locks/)).toBeVisible();
    await page.getByRole('tab', { name: 'Host' }).click();
    await expect(page.getByText(/Until Week 1 locks, teams can only ask to replace gymnasts who are hurt/)).toBeVisible();
    await expect(page.getByText(/Trade lists open when Week 4 locks/)).toBeVisible();
});

test('a Versus league lists teams under their side', async ({ visit, db }) => {
    const { rival } = await league(db, { ...AUTO, format: 'versus', side_names: ['Sun', 'Moon'] });
    const page = await visit(`/leagues/${rival.id}/leaderboard`, rival.player);
    for (const name of [/^Sun/, /^Moon/, /^No side yet 2 teams/]) await expect(page.getByRole('heading', { name })).toBeVisible();
});

test('the Leaderboard says when Week 1 is practice', async ({ visit, db }) => {
    const { rival } = await league(db, DONE);
    const page = await visit(`/leagues/${rival.id}/leaderboard`, rival.player);
    await expect(page.getByText(/they don’t count toward the season total/)).toBeVisible();
});

test.describe('once Week 1 locks', () => {
    test.use({ moment: 'season' });
    /** Saturday of Week 1, instead of the Week 4 the season database is on. */
    const saturday = async (page: any) => {
        await page.route(/\/rpc\/app_now/, (r: any) => r.fulfill({ json: '2027-01-09T20:00:00Z' }));
        await page.reload();
    };
    const lineups = async (db: any, settings: object = {}) => {
        const teams = await league(db, { ...DONE, ...settings });
        await addGymnasts(db, teams.host, [11, 12, 13]);
        await addGymnasts(db, teams.rival, [21, 22, 23]);
        return teams;
    };

    test('both pages wait until there are scores', async ({ visit, db }) => {
        const { rival } = await lineups(db);
        const page = await visit(`/leagues/${rival.id}/leaderboard`, rival.player);
        await saturday(page);
        await expect(page.getByRole('heading', { name: 'Standings start when meet data comes in' })).toBeVisible();
        await page.goto(`/fantasy/#/leagues/${rival.id}/analytics`);
        await expect(page.getByRole('heading', { name: 'What you’ll see after Week 1 data is in' })).toBeVisible();
    });

    test('closing the practice note hides it for good, in every league', async ({ visit, db }) => {
        const { host, rival } = await lineups(db);
        await putUp(db, host, 1, 'vault', [11, 12, 13]);
        const other = await addTeam(db, { id: (await lineups(db)).host.leagueId }, rival.player, 'Other Team');
        await addGymnasts(db, other, [31]);
        await putUp(db, other, 1, 'vault', [31]);
        const page = await visit(`/leagues/${rival.id}/leaderboard?week=1`, rival.player);
        const note = page.getByText('Week 1 is practice.');
        await expect(note).toBeVisible();
        await page.getByRole('button', { name: 'Don’t show this again' }).click();
        await expect(note).toHaveCount(0);
        await expect.poll(async () => (await db.query('select seen_tips from profiles where id = $1', [rival.player.id])).rows[0].seen_tips).toContain('practice-week');
        for (const team of [rival, other]) {
            await page.goto(`/fantasy/#/leagues/${team.id}/leaderboard?week=1`);
            await page.reload();
            await expect(page.locator('.lb-card, .lb-table tbody tr').first()).toBeVisible();
            await expect(note).toHaveCount(0);
        }
    });

    for (const format of ['solo', 'versus'])
        test(`practice standings show Week 1 scores and say they don’t count (${format})`, async ({ visit, db }, info) => {
            const { host, rival } = await lineups(db, format === 'versus' ? { format, side_names: ['Sun', 'Moon'] } : {});
            await putUp(db, host, 1, 'vault', [11, 12, 13]);
            await putUp(db, rival, 1, 'vault', [21]);
            if (format === 'versus') {
                await db.query(`select set_config('gymcord.groups', 'on', false)`);
                for (const [i, t] of [host, rival].entries()) await db.query('update league_members set group_no = $2 where id = $1', [t.id, i + 1]);
                await db.query(`select set_config('gymcord.groups', '', false)`);
            }
            const page = await visit(`/leagues/${rival.id}/leaderboard`, rival.player);
            await saturday(page);
            await expect(page.getByText(/These scores don’t count toward the season total/)).toBeVisible();
            const { rows } = await db.query('select total::numeric(8,3)::text as total from team_week_scores where league_id = $1 and week_number = 1 order by team_week_scores.total desc', [host.leagueId]);
            const phone = info.project.name === 'phone';
            const totals = page.locator(format === 'versus' ? '.gr-pts' : phone ? '.lb-card__total' : '.lb-table tbody .lb-col-num');
            await expect.poll(async () => (await totals.allTextContents()).map((t) => t.trim())).toEqual(rows.map((r: any) => r.total));
            await expect(page.getByRole('columnheader', { name: 'Total' })).toHaveCount(0);
            await fitsAcross(page);
        });
});
