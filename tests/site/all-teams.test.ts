import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
import { expect, fitsAcross, popupsClosed, test } from './fixtures';

const EVENTS = ['vault', 'bars', 'beam', 'floor'];

/** One player with a team in each of these leagues, all drafted on the site. The first gymnast is on every team. */
async function world(db: any, count: number, settings: (i: number) => object = () => ({}), weeks: number[] = []) {
    const me = await addPlayer(db, 'Me');
    const host = await addPlayer(db, 'Host');
    const teams = [];
    for (let i = 0; i < count; i++) {
        const league = await addLeague(db, host, { name: `Summed League ${i + 1}`, practice_and_drop: false, draft_style: 'autodraft', autodraft_completed_at: '2026-12-20T00:00:00Z', ...settings(i) });
        const team = await addTeam(db, league, me, `Summed Team ${i + 1}`);
        // Odd teams are the better ones in their leagues.
        const mine = [1, 11 + i, 21 + i, i % 2 ? 250 - i : 5];
        const theirs = [i % 2 ? 2 : 151, 61 + i, 71 + i, 81 + i];
        await addGymnasts(db, team, mine);
        await addGymnasts(db, league.host, theirs);
        const { rows } = await db.query(`insert into league_transactions (league_id, kind) values ($1, 'autodraft') returning id`, [league.id]);
        for (const [t, ids] of [[team, mine], [league.host, theirs]] as const) for (const id of ids) await db.query(`insert into league_transaction_items (transaction_id, league_member_id, team_name, gymnast_id, action) values ($1, $2, $3, $4, 'add')`, [rows[0].id, t.id, t.name, id]);
        for (const week of weeks) for (const e of EVENTS) for (const [t, ids] of [[team, mine], [league.host, theirs]] as const) await putUp(db, t, week, e, ids.slice(0, 3));
        teams.push(team);
    }
    return { me, teams };
}
const tab = (page: Page, name: string) => page.locator('.at-tabs').getByRole('radio', { name }).or(page.locator('.at-tabs').getByRole('button', { name })).or(page.locator('.at-tabs').getByRole('tab', { name })).first().click();

test.describe('before the season', () => {
    test.use({ moment: 'preseason' });
    test('from the league list to both tabs and the picture', async ({ visit, db, isMobile }) => {
        const { me, teams } = await world(db, 5);
        // Who you drafted stays, also after she's traded away.
        await db.query('delete from roster_gymnasts where league_member_id = $1 and gymnast_id = 1', [teams[4].id]);
        const page = await visit(`/leagues/${teams[0].id}/info`, me);
        await page.locator('.gds-league-switcher').click();
        if (isMobile) await page.getByRole('dialog', { name: 'Your leagues' }).getByRole('button', { name: 'All teams' }).click();
        else await page.getByText('All teams', { exact: true }).click();

        await expect(page.getByRole('heading', { level: 1, name: 'All teams' })).toBeVisible();
        const top = page.locator('.at-who li').first();
        await expect(top).toContainText('Ada Archer');
        await expect(top).toContainText('5 of 5 teams');
        await expect(page.getByRole('heading', { name: 'You drafted Amberly the most' })).toBeVisible();
        await expect(page.locator('.at-nums')).toContainText('unique gymnasts');
        await fitsAcross(page);
        await page.getByRole('button', { name: 'Ada Archer' }).click();
        await expect(page.getByRole('dialog')).toContainText('Ada Archer');
        await page.keyboard.press('Escape');
        await popupsClosed(page);

        await tab(page, 'Performance');
        await expect(page.getByRole('heading', { name: /You have the strongest team in \d leagues?/ })).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Most scoring potential' })).toBeVisible();
        await expect(page.getByText('once Week 1 scores are in')).toBeVisible();
        await page.getByRole('button', { name: 'See all 5 teams' }).click();
        await expect(page.getByRole('link', { name: /Summed Team 2.*of 2/ }).first()).toBeVisible();
        await fitsAcross(page);

        // On phones, Back is the only way out, so it has to work after a refresh too.
        const header = page.locator('.gds-app-header');
        const back = page.getByRole('link', { name: 'Back' });
        await expect(header).toBeVisible({ visible: !isMobile });
        await expect(back).toBeInViewport({ ratio: 1 });
        await expect(back).toHaveAttribute('href', new RegExp(`/leagues/${teams[0].id}/info$`));

        await page.getByRole('button', { name: 'Share' }).click();
        const share = page.getByRole('dialog', { name: 'Share all teams' });
        const picture = share.locator('.si__image');
        await expect(picture).toHaveAccessibleName(/^I drafted Amberly the most\. Most drafted: Ada Archer, on 5 teams\. Leagues: 5\./);
        await share.getByRole('switch', { name: 'Most drafted' }).click();
        await expect(picture).toHaveAccessibleName(/^I drafted Amberly the most\. Leagues: 5\./);
        // There are no results to share yet.
        await expect(share.getByText('Performance')).toHaveCount(0);
        await fitsAcross(page);

        await page.reload();
        await expect(page.getByRole('heading', { level: 1, name: 'All teams' })).toBeVisible();
        await back.click();
        await expect(page.getByRole('heading', { level: 1, name: 'All teams' })).toHaveCount(0);
        await expect(header).toBeVisible();
    });

    test('with one team there’s no way in, and no drafts says so', async ({ visit, db, isMobile }) => {
        const { me, teams } = await world(db, 1);
        const waiting = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft' });
        await addTeam(db, waiting, me);
        const page = await visit(`/leagues/${teams[0].id}/info`, me);
        await page.locator('.gds-league-switcher').click();
        await expect(page.getByText('Create a league').first()).toBeVisible();
        await expect(page.getByText('All teams')).toHaveCount(0);
        if (isMobile) await page.keyboard.press('Escape');
        const nobody = await visit('/all-teams', await addPlayer(db, 'New'));
        await expect(nobody.getByText('Your teams show up here once they’ve drafted.')).toBeVisible();
    });
});

test('places, best week and top scorers during the season', async ({ visit, db }) => {
    const { me, teams } = await world(db, 5, (i) => (i === 4 ? { format: 'versus', side_names: ['Sun', 'Moon'] } : {}), [1, 2, 3]);
    await db.query('update league_members set group_no = case when id = $1 then 1 else 2 end where league_id = $2', [teams[4].id, teams[4].leagueId]);
    const page = await visit('/all-teams', me);
    await expect(page.getByRole('heading', { name: /^You’re in 1st place in \d leagues?$/ })).toBeVisible();
    await expect(page.getByText(/^Your side is (ahead|behind)$/)).toBeVisible();
    await expect(page.getByText(/^Summed Team \d, Week \d$/)).toBeVisible();
    await expect(page.locator('.at-pts li').first()).toContainText('Ada Archer');
    await expect(page.locator('.at-pts li')).toHaveCount(5);
    await fitsAcross(page);

    // The same place as on that league's own Leaderboard.
    await page.getByRole('button', { name: 'See all 5 teams' }).click();
    const first = page.getByRole('link', { name: /1st of 2/ }).first();
    await first.click();
    await expect(page).toHaveURL(/\/leaderboard/);
    await page.goBack();

    await page.getByRole('button', { name: 'Share' }).click();
    const share = page.getByRole('dialog', { name: 'Share all teams' });
    await expect(share.locator('.si__image')).toHaveAccessibleName(/^I’m in 1st place in \d of my 5 leagues\. Top scorer: Ada Archer, \d+\.\d{3} on 5 teams\. Best week: \d+\.\d{3}, Summed Team \d\./);
    await fitsAcross(page);
    await page.keyboard.press('Escape');
    await popupsClosed(page);
    await tab(page, 'Drafting');
    await expect(page.getByRole('heading', { name: 'Most drafted' })).toBeVisible();
});

test('a load that fails says so, and can be tried again', async ({ visit, db }) => {
    const { me } = await world(db, 2);
    const page = await visit('/updates', me);
    await page.route('**/rest/v1/league_transactions?*', (route) => route.abort());
    await page.evaluate(() => (location.hash = '#/all-teams?tab=drafting'));
    await expect(page.getByText('Your teams didn’t load.')).toBeVisible();
    await page.unroute('**/rest/v1/league_transactions?*');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('.at-who li').first()).toContainText('2 of 2 teams');
});

test('keeps aliases that haven’t been turned over to itself', async ({ visit, db }) => {
    const { me, teams } = await world(db, 3);
    // Aliases can only be turned on before a draft.
    await db.query(`set session_replication_role = replica`);
    await db.query(`update leagues set alias_mode = 'site' where id = $1`, [teams[2].leagueId]);
    await db.query(`set session_replication_role = default`);
    const page = await visit('/all-teams?tab=drafting', me);
    await expect(page.locator('.at-who li').first()).toContainText('2 of 2 teams');
});

test('lists open further, and close again', async ({ visit, db }) => {
    const { me, teams } = await world(db, 2);
    // Twelve more gymnasts on both teams.
    for (const t of teams) {
        const ids = Array.from({ length: 12 }, (_, i) => 101 + i);
        const { rows } = await db.query(`select id from league_transactions where league_id = $1 and kind = 'autodraft'`, [t.leagueId]);
        for (const id of ids) await db.query(`insert into league_transaction_items (transaction_id, league_member_id, team_name, gymnast_id, action) values ($1, $2, $3, $4, 'add')`, [rows[0].id, t.id, t.name, id]);
    }
    const page = await visit('/updates', me);
    await page.evaluate(() => (location.hash = '#/all-teams?tab=drafting'));
    const names = page.locator('.at-who li');
    await expect(names).toHaveCount(5);
    const section = page.locator('.at-sec').filter({ has: page.locator('.at-who') });
    await section.getByRole('button', { name: /^See \d+ more$/ }).click();
    await expect(names.nth(5).getByRole('button')).toBeFocused();
    await expect(names).not.toHaveCount(5);
    while (await section.getByRole('button', { name: /^See \d+ more$/ }).count()) await section.getByRole('button', { name: /^See \d+ more$/ }).click();
    await section.getByRole('button', { name: 'Show less' }).click();
    await expect(names).toHaveCount(5);
    await expect(section.getByRole('heading', { name: 'Most drafted' })).toBeInViewport();

    const schools = page.getByRole('button', { name: /^See all \d+ schools$/ });
    const count = Number((await schools.innerText()).match(/\d+/)![0]);
    await schools.click();
    await expect(page.locator('.at-two li')).toHaveCount(count);
    await fitsAcross(page);
});

test('the page leaves room for the logos from its first frame', async ({ visit, db }) => {
    const { me } = await world(db, 2);
    const page = await visit('/updates', me);
    await page.evaluate(() => {
        const tall: number[] = ((window as any).tall = []);
        // An observer's answer comes after the next frame is drawn, so look at every frame.
        const look = () => {
            const cloud = document.querySelector('.at-cloud');
            if (cloud) tall.push(Math.round(cloud.getBoundingClientRect().height));
            if (tall.length < 20) requestAnimationFrame(look);
        };
        new MutationObserver((_, o) => document.querySelector('.at-cloud') && (o.disconnect(), look())).observe(document.body, { childList: true, subtree: true });
        location.hash = '#/all-teams?tab=drafting';
    });
    await page.waitForFunction(() => (window as any).tall.length >= 20);
    const tall: number[] = await page.evaluate(() => (window as any).tall);
    expect(tall[0]).toBeGreaterThan(50);
    expect(new Set(tall).size, tall.join()).toBe(1);
});
