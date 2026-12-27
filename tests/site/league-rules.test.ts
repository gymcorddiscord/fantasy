import { addLeague, addPlayer } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, test, joinLeague } from './fixtures';

test.use({ moment: 'preseason' });

const SHOTS = process.env.SHOTS;
const RULES = { name: 'The Wednesday Night Tumbling Club', draft_style: 'live', draft_order: 'snake', max_teams: 8, roster_size: 20, up_count: 10, count_score: 5, autodraft_start_at: '2027-01-05T01:00:00Z' };

test('an invite link shows the league’s rules before joining, with nothing to open', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...RULES, other_trade_rules: 'Be nice in the channel.', theme_text: 'Leap year' });
    const jo = await addPlayer(db, 'Jo');
    const page = await visit(`/join/${league.join_code}`, jo);
    const numbers = page.getByRole('region', { name: 'League at a glance' });
    await expect(numbers).toContainText('20gymnasts per team10go up on each event5best scores count');
    for (const text of [/^Live draft\./, /Mon, Jan 4|Tue, Jan 5/, '1 of 8 spots taken', /^You can claim gymnasts|need the league host’s OK/, /^Week 1 is practice/, 'A team with no lineup 3 weeks in a row is removed.', 'Be nice in the channel.', 'Leap year'])
        await expect(page.locator('.join-rules dd').filter({ hasText: text })).toBeVisible();
    await expect(page.getByText('Each week you put up to 10 gymnasts up on each event, and your 5 best scores on each one count.')).toBeVisible();
    // The numbers and the type of draft are there without scrolling.
    await expect(page.locator('.join-rules dd').first()).toBeInViewport({ ratio: 1 });
    expect(await problems(page, 'Join, with the rules')).toEqual([]);
    for (const width of [320, 360, 390, 768, 1280]) {
        await page.setViewportSize({ width, height: 740 });
        await fitsAcross(page);
        if (SHOTS) await page.waitForTimeout(150), await page.screenshot({ path: `${SHOTS}/${info.project.name}-join-${width}.png`, fullPage: true }), await page.screenshot({ path: `${SHOTS}/${info.project.name}-top-${width}.png` });
    }
    await page.setViewportSize({ width: 360, height: 740 });

    // Nobody can join before they've seen the last rule.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.reload();
    const seeAll = page.getByRole('button', { name: 'Keep reading ↓' });
    await expect(seeAll).toBeVisible();
    await page.waitForTimeout(700);
    await expect(page.getByRole('button', { name: 'Join league' })).toHaveCount(0);
    await expect(page.getByLabel('Team name')).toHaveCount(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-gate.png` });
    await expect(async () => {
        if (await seeAll.isVisible()) await seeAll.click();
        await expect(page.getByRole('button', { name: 'Join league' })).toBeVisible({ timeout: 1000 });
    }).toPass();
    await expect(page.getByText('Leap year')).toBeInViewport();
    if (SHOTS) await page.waitForTimeout(400), await page.screenshot({ path: `${SHOTS}/${info.project.name}-end.png` });

    // Joining saves the spot before there's a team name.
    const team = async () => (await db.query('select m.team_name from league_members m join profiles p on p.id = m.user_id where m.league_id = $1 and p.id = $2', [league.id, jo.id])).rows.map((x) => x.team_name);
    await joinLeague(page);
    await expect(page.getByRole('heading', { name: 'Your spot is saved' })).toBeInViewport();
    await expect(page.getByRole('button', { name: 'Save team' })).toBeEnabled();
    expect(await team()).toEqual([`${jo.name}’s team`]);
    await page.getByLabel('Team name').fill('Vault Vixens');
    expect(await problems(page, 'Join, the team')).toEqual([]);
    for (const width of [320, 360, 1280]) {
        await page.setViewportSize({ width, height: 740 });
        await fitsAcross(page);
        if (SHOTS) await page.waitForTimeout(150), await page.screenshot({ path: `${SHOTS}/${info.project.name}-team-${width}.png` });
    }
    await page.getByRole('button', { name: 'Save team' }).click();
    await expect.poll(team).toEqual(['Vault Vixens']);
    await expect(page.getByText("You're in The Wednesday Night Tumbling Club").first()).toBeVisible();
});

test('logged out, the link shows the main rules but nothing the host typed or who’s in it', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...RULES, draft_style: 'autodraft', other_trade_rules: 'Secret handshake', theme_text: 'Leap year', pool_limit: 'freshmen' });
    const page = await visit(`/join/${league.join_code}`);
    await expect(page.getByRole('heading', { name: `Join ${league.name}` })).toBeVisible();
    await expect(page.getByRole('region', { name: 'League at a glance' })).toContainText('20gymnasts per team');
    await expect(page.getByText(/^Autodraft\./)).toBeVisible();
    await expect(page.getByText(/Freshmen only/)).toBeVisible();
    for (const hidden of ['Secret handshake', 'Leap year', '1 of 8', 'Hana']) await expect(page.getByText(hidden)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Log in with Discord' })).toBeInViewport({ ratio: 1 });
    expect(await problems(page, 'Invite link, logged out')).toEqual([]);
    await fitsAcross(page);
    if (SHOTS) await page.setViewportSize({ width: info.project.name === 'phone' ? 360 : 1280, height: 740 }), await page.screenshot({ path: `${SHOTS}/${info.project.name}-out.png`, fullPage: true });
});

test('logged out, a Versus league’s side names stay hidden too', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...RULES, format: 'versus', side_names: ['Sun', 'Moon'], placed_by: 'players' });
    await expect((await visit(`/join/${league.join_code}`)).getByText(/^Versus: Side 1 against Side 2/)).toBeVisible();
    await expect((await visit(`/join/${league.join_code}`, await addPlayer(db, 'Jo'))).getByText(/^Versus: Sun against Moon/)).toBeVisible();
});

test('leaving without a team name keeps the spot, and a taken name doesn’t stop anyone', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...RULES, draft_style: 'autodraft' });
    const jo = await addPlayer(db, 'Jo');
    await db.query('update league_members set team_name = $1 where id = $2', [`${jo.name}’s team`, league.host.id]);
    const page = await visit(`/join/${league.join_code}`, jo);
    await joinLeague(page);
    await expect(page.getByRole('heading', { name: 'Your spot is saved' })).toBeVisible();
    // The link leads back to their team, not to joining again.
    const again = await visit(`/join/${league.join_code}`, jo);
    await expect(again).toHaveURL(/#\/leagues\/\d+/);
    const { rows } = await db.query('select team_name from league_members where league_id = $1 and user_id = $2', [league.id, jo.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0].team_name).toMatch(/^New team \d{3}$/);

    const kim = await visit(`/join/${league.join_code}`, await addPlayer(db, 'Kim'));
    await joinLeague(kim);
    await kim.getByRole('button', { name: 'Do this later' }).click();
    await expect(kim.getByRole('heading', { name: /^Kim.*’s team is ready$/ })).toBeVisible();
});

test('a tall screen shows Join league right away', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), RULES);
    const page = await visit('/updates', await addPlayer(db, 'Jo'));
    await page.setViewportSize({ width: 1280, height: 1300 });
    await page.goto(`/fantasy/#/join/${league.join_code}`);
    await expect(page.getByRole('button', { name: 'Join league' })).toBeVisible();
});

test('someone whose answer got lost is in, not told the league is full', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...RULES, max_teams: 2 });
    const page = await visit(`/join/${league.join_code}`, await addPlayer(db, 'Jo'));
    await expect(page.getByRole('heading', { name: `Join ${league.name}` })).toBeVisible();
    await page.route('**/rpc/join_league*', async (route) => {
        await route.fetch();
        await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: 'This league is full' }) });
    });
    await joinLeague(page);
    await expect(page.getByRole('heading', { name: 'Your spot is saved' })).toBeVisible();
});

test('skipping the side doesn’t say they’re on one, and a draft about to start shows', async ({ visit, db }) => {
    const VERSUS = { ...RULES, format: 'versus', side_names: ['Sun', 'Moon'], placed_by: 'players' };
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...VERSUS, draft_style: 'autodraft' });
    const page = await visit(`/join/${league.join_code}`, await addPlayer(db, 'Jo'));
    await joinLeague(page);
    await page.getByRole('button', { name: 'Next →' }).click();
    await page.getByRole('radio', { name: /Moon/ }).click();
    await page.getByRole('button', { name: 'Do this later' }).click();
    await expect(page.getByRole('heading', { name: /is ready$/ })).toBeVisible();
    await expect(page.getByText(/on Moon/)).toHaveCount(0);

    const now = Number((await db.query('select extract(epoch from now()) * 1000 as t')).rows[0].t);
    const soon = await addLeague(db, await addPlayer(db, 'Hana'), { ...RULES, name: 'Soon', autodraft_start_at: new Date(now + 620_000).toISOString() });
    const kim = await visit(`/join/${soon.join_code}`, await addPlayer(db, 'Kim'));
    await joinLeague(kim);
    await expect(kim.getByText('The live draft starts in 10 minutes.')).toBeVisible();
});

test.describe('after Week 1', () => {
    test.use({ moment: 'season' });
    test('joining a Versus league late still picks a side', async ({ visit, db }) => {
        const league = await addLeague(db, await addPlayer(db, 'Hana'), { name: 'Late Sides', draft_style: 'previously_drafted', format: 'versus', side_names: ['Sun', 'Moon'], placed_by: 'players', max_teams: 4 });
        const jo = await addPlayer(db, 'Jo');
        const page = await visit(`/join/${league.join_code}`, jo);
        await page.getByRole('radio', { name: /Moon/ }).click();
        await joinLeague(page);
        await expect(page.getByRole('heading', { name: 'Your spot is saved' })).toBeVisible();
        expect((await db.query('select group_no from league_members where league_id = $1 and user_id = $2', [league.id, jo.id])).rows).toEqual([{ group_no: 2 }]);
        await expect(page.getByRole('button', { name: 'Save team' })).toBeVisible();
    });
});
