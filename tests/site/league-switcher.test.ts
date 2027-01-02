import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
import { expect, fitsAcross, seeTipsAgain, test } from './fixtures';
import { toPage } from './wizard';

const WEEK = 4; // The open week in the "season" copy.

/** One player in `count` leagues. The first has a lineup, the second has gymnasts but no lineup, the rest have no gymnasts. */
async function leagues(db: any, count: number) {
    const me = await addPlayer(db, 'Me');
    const host = await addPlayer(db, 'Host');
    const teams = [];
    for (let i = 1; i <= count; i++) teams.push(await addTeam(db, await addLeague(db, host, { name: `Switcher League ${i}` }), me, `Switcher Team ${i}`));
    await addGymnasts(db, teams[0], [1, 2]);
    await putUp(db, teams[0], WEEK, 'vault', [1]);
    if (teams[1]) await addGymnasts(db, teams[1], [1, 2]);
    return { me, teams };
}

const sheet = (page: Page) => page.getByRole('dialog', { name: 'Your leagues' });
const openSwitcher = (page: Page) => page.locator('.gds-league-switcher').click();
const scrolls = (page: Page) => page.locator('.league-sheet .gds-dialog__body').evaluate((el) => el.scrollHeight - el.clientHeight > 1);

test.describe('on a phone', () => {
    test.skip(({ isMobile }) => !isMobile, 'computers keep the drop-down menu');

    test('nine leagues fit on an iPhone screen without scrolling', async ({ visit, db }) => {
        const { me, teams } = await leagues(db, 9);
        const page = await visit(`/leagues/${teams[0].id}/lineups`, me);
        // An iPhone's 664, plus the 32 the test site's banner takes.
        await page.setViewportSize({ width: 390, height: 696 });
        // Every league all set: headings only show when something needs you.
        await putUp(db, teams[1], WEEK, 'vault', [1]);
        await openSwitcher(page);
        await expect(sheet(page).getByRole('listitem')).toHaveCount(9);
        await expect(sheet(page).getByText('Switcher Team 9', { exact: true })).toBeInViewport({ ratio: 1 });
        await expect(sheet(page).getByRole('button', { name: 'Create a league' })).toBeInViewport({ ratio: 1 });
        // Hosts give out the links, so there's no way to join from here.
        await expect(sheet(page).getByText('Join a league')).toHaveCount(0);
        expect(await scrolls(page)).toBe(false);
        // Smaller screens scroll the list only, and never sideways.
        await page.setViewportSize({ width: 320, height: 568 });
        expect(await scrolls(page)).toBe(true);
        await expect(sheet(page).getByRole('button', { name: 'Create a league' })).toBeInViewport({ ratio: 1 });
        await fitsAcross(page);
    });

    test('says which leagues still need a lineup, and drops the label once one is set', async ({ visit, db }) => {
        const { me, teams } = await leagues(db, 3);
        const page = await visit(`/leagues/${teams[0].id}/leaderboard`, me);
        await openSwitcher(page);
        const row = (n: number) => sheet(page).getByRole('button', { name: `Switcher Team ${n}` });
        await expect(row(2)).toHaveAccessibleName(/Lineups not yet set/);
        await expect(sheet(page).getByRole('img', { name: 'Lineups not yet set' })).toHaveCount(1);
        await expect(row(1)).toHaveAttribute('aria-current', 'true');
        // The one that needs you comes first, under its own heading.
        await expect(sheet(page).getByRole('heading', { name: 'Needs you' })).toBeVisible();
        await expect(sheet(page).locator('.league-sheet__team')).toHaveText(['Switcher Team 2', 'Switcher Team 3', 'Switcher Team 1']);
        await page.waitForTimeout(700); // The list stops waiting for answers after half a second. The label stays.
        await expect(row(2)).toHaveAccessibleName(/Lineups not yet set/);
        await row(2).click();
        await expect(page).toHaveURL(new RegExp(`/leagues/${teams[1].id}/lineups`));
        await expect(sheet(page)).toHaveCount(0);

        await putUp(db, teams[1], WEEK, 'beam', [2]);
        await openSwitcher(page);
        await expect(row(2)).toHaveAttribute('aria-current', 'true');
        await expect(sheet(page).getByRole('img', { name: 'Lineups not yet set' })).toHaveCount(0);
    });

    test('a host sees trades to review, and everyone sees their place', async ({ visit, db }) => {
        const host = await addPlayer(db, 'Host');
        const l = await addLeague(db, host, { trade_mode: 'no_trades', practice_and_drop: false });
        const rival = await addTeam(db, l, await addPlayer(db, 'Rival'));
        await addGymnasts(db, l.host, [1, 2]);
        await addGymnasts(db, rival, [3, 4]);
        for (const week of [1, 2, 3, WEEK]) await putUp(db, l.host, week, 'vault', [1, 2]);
        const page = await visit(`/leagues/${l.host.id}/leaderboard`, host);
        await openSwitcher(page);
        await expect(sheet(page).getByText('1st', { exact: true })).toBeVisible();
        await expect(sheet(page).getByRole('heading', { name: 'Needs you' })).toHaveCount(0);
        await sheet(page).getByRole('button', { name: 'Close' }).click();

        await db.query(`insert into trade_requests (league_id, league_member_id, drop_ids, add_ids, reason) values ($1, $2, '{3}', '{9}', 'Out for the season')`, [l.id, rival.id]);
        await openSwitcher(page);
        await sheet(page).getByRole('button', { name: /1 trade to review/ }).click();
        await expect(page).toHaveURL(new RegExp(`/leagues/${l.host.id}/trades\\?tab=host`));
    });

    test('closes with the close button or Escape, and opens Join and Create', async ({ visit, db }) => {
        const { me, teams } = await leagues(db, 2);
        const page = await visit(`/leagues/${teams[0].id}/lineups`, me);
        await openSwitcher(page);
        await sheet(page).getByRole('button', { name: 'Close' }).click();
        await expect(sheet(page)).toHaveCount(0);
        await openSwitcher(page);
        await page.keyboard.press('Escape');
        await expect(sheet(page)).toHaveCount(0);
        await expect(page.locator('.gds-league-switcher')).toBeFocused();
        await openSwitcher(page);
        await sheet(page).getByRole('button', { name: 'Create a league' }).click();
        await expect(page.getByRole('heading', { name: 'How will you draft?' })).toBeVisible();
    });
});

test.describe('before Week 1 locks', () => {
    test.use({ moment: 'preseason' });
    test('a partly set Week 1 lineup still counts as not set', async ({ visit, db, isMobile }) => {
        test.skip(!isMobile, 'computers keep the drop-down menu');
        const me = await addPlayer(db, 'Me');
        const team = (await addLeague(db, me)).host; // Three up on each event.
        await addGymnasts(db, team, [1, 2, 3]);
        for (const event of ['vault', 'bars', 'beam']) await putUp(db, team, 1, event, [1, 2, 3]);
        await putUp(db, team, 1, 'floor', [1, 2]);
        const page = await visit(`/leagues/${team.id}/lineups`, me);
        await openSwitcher(page);
        await expect(sheet(page).getByRole('img', { name: 'Lineups not yet set' })).toBeVisible();
        await sheet(page).getByRole('button', { name: 'Close' }).click();
        await putUp(db, team, 1, 'floor', [3]);
        const answer = page.waitForResponse((r) => r.url().includes('lineup_selections') && r.url().includes('league_members'));
        await openSwitcher(page);
        await answer;
        await expect(sheet(page).getByRole('img', { name: 'Lineups not yet set' })).toHaveCount(0);
    });
});

test('computers keep the drop-down menu', async ({ visit, db, isMobile }) => {
    test.skip(isMobile, 'phones have the full screen list');
    const { me, teams } = await leagues(db, 2);
    const page = await visit(`/leagues/${teams[0].id}/lineups`, me);
    await openSwitcher(page);
    await expect(page.locator('.gds-league-switcher__menu')).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
});

test('on phones the header button takes the logo\'s place and is easy to tap', async ({ visit, db, isMobile }) => {
    const { me, teams } = await leagues(db, 2);
    const page = await visit(`/leagues/${teams[0].id}/lineups/5`, me);
    const button = page.locator('button.gds-league-switcher');
    const logo = page.locator('.gds-app-header__logo-link');
    await expect(button).toBeVisible();
    if (!isMobile) {
        // Computers have room for the logo and the team's name.
        await expect(logo).toBeVisible();
        await expect(button).toContainText('Switcher Team 1');
        return;
    }
    await expect(logo).toBeHidden();
    await expect(button).toHaveAccessibleName(/Switcher Team 1/);
    // Upcoming and locked weeks have the longest labels.
    for (const path of ['lineups/5', 'lineups/1', 'lineups/10', 'leaderboard']) {
        await page.goto(`/fantasy/#/leagues/${teams[0].id}/${path}`);
        await expect(page.locator('.week-pill')).toBeVisible();
        for (const width of [320, 344, 351, 360, 375, 390, 412, 430, 480, 600]) {
            await page.setViewportSize({ width, height: 800 });
            const size = (await button.boundingBox())!;
            expect(Math.round(size.x), `button starts at the edge at ${width}`).toBe(0);
            expect(Math.round(size.width), `button width at ${width}`).toBeGreaterThanOrEqual(76);
            expect(Math.round(size.height), `button height at ${width}`).toBeGreaterThanOrEqual(56);
            const over = await page.locator('.gds-app-header__row').evaluate((row) => row.scrollWidth - row.clientWidth);
            const week = (await page.locator('.week-pill').boundingBox())!;
            expect(Math.abs(week.x + week.width / 2 - width / 2), `week is centered on ${path} at ${width}`).toBeLessThanOrEqual(1);
            expect(Math.round(week.height), `week is as tall as the icons at ${width}`).toBeGreaterThanOrEqual(36);
            expect(over, `header too wide on ${path} at ${width}`).toBeLessThanOrEqual(0);
        }
    }
    // Text comes out a little wider on some phones. The longest label still has to fit in the middle.
    await page.goto(`/fantasy/#/leagues/${teams[0].id}/lineups/10`);
    await page.addStyleTag({ content: '.week-pill .gds-week-switcher__text * { letter-spacing: 0.35px !important; }' });
    for (const width of [360, 375, 390]) {
        await page.setViewportSize({ width, height: 800 });
        const week = (await page.locator('.week-pill').boundingBox())!;
        expect(Math.abs(week.x + week.width / 2 - width / 2), `week is centered with wider text at ${width}`).toBeLessThanOrEqual(1);
    }
    // Joining has no league button, so the logo stays.
    await page.goto('/fantasy/#/join');
    await expect(button).toHaveCount(0);
    await expect(logo).toBeVisible();
});

test('outside a league the logo opens your leagues', async ({ visit, db, isMobile }) => {
    const { me, teams } = await leagues(db, 2);
    const page = await visit('/gymnasts', me);
    const button = page.locator('.logo-switcher button.gds-league-switcher');
    const logo = page.locator('.logo-switcher .gds-logo__mark');
    // The words are for screen readers only.
    await expect(button).toHaveAccessibleName('Select a league');
    await expect(page.locator('.gds-app-header__logo-link')).toHaveCount(0);
    for (const width of isMobile ? [320, 360, 390, 430, 600] : [700, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        const [tap, mark, photo, words] = [(await button.boundingBox())!, (await logo.boundingBox())!, (await page.locator('.account-menu').boundingBox())!, (await button.locator('.gds-league-switcher__text').boundingBox())!];
        expect(mark.width, `logo size at ${width}`).toBe(36);
        expect(words.width, `no words at ${width}`).toBeLessThanOrEqual(1);
        expect(Math.min(tap.width, tap.height), `tap area at ${width}`).toBeGreaterThanOrEqual(48);
        expect(Math.abs(mark.y + 18 - (photo.y + photo.height / 2)), `logo level with the photo at ${width}`).toBeLessThanOrEqual(1);
        if (isMobile) expect(Math.round(mark.x), `logo is 16px from the edge at ${width}`).toBe(16);
        await fitsAcross(page);
    }
    // A tap on the logo itself, not only beside it.
    const at = (await logo.boundingBox())!;
    await page.mouse.click(at.x + 18, at.y + 18);
    const list = isMobile ? sheet(page) : page.locator('.gds-league-switcher__menu');
    await list.getByText('Switcher Team 2', { exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/leagues/${teams[1].id}`));
    // Inside a league it's the league's own icon again.
    await expect(page.locator('.gds-league-switcher__badge')).toBeVisible();
    await expect(page.locator('.logo-switcher')).toHaveCount(0);
});

test('without a league the logo is a plain link', async ({ visit, db }) => {
    const page = await visit('/gymnasts', await addPlayer(db, 'New here'));
    await expect(page.locator('.gds-app-header__logo-link')).toBeVisible();
    await expect(page.locator('.gds-league-switcher')).toHaveCount(0);
    await page.locator('.gds-app-header__logo-link').click();
    await expect(page).toHaveURL(/#\/join/);
});

test('on phones the league icon and the profile photo are the same size, as far from their edges', async ({ visit, db, isMobile }) => {
    test.skip(!isMobile, 'phones only');
    const { me, teams } = await leagues(db, 1);
    const page = await visit(`/leagues/${teams[0].id}/lineups`, me);
    await page.route('https://cdn.discordapp.com/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="teal"/></svg>' }));
    await page.evaluate(() => {
        const login = JSON.parse(localStorage.getItem('sb-localhost-auth-token')!);
        login.user.user_metadata.avatar_url = 'https://cdn.discordapp.com/avatars/1/test.png';
        localStorage.setItem('sb-localhost-auth-token', JSON.stringify(login));
    });
    await page.reload();
    const photo = page.locator('.account-menu__photo');
    await expect(photo).toBeVisible();
    for (const width of [320, 390, 480]) {
        await page.setViewportSize({ width, height: 800 });
        const icon = (await page.locator('.gds-league-switcher__badge').boundingBox())!;
        const face = (await photo.boundingBox())!;
        expect([face.width, face.height], `sizes at ${width}`).toEqual([icon.width, icon.height]);
        expect(Math.round(width - face.x - face.width), `distance from the edges at ${width}`).toBe(Math.round(icon.x));
        expect(Math.abs(face.y - icon.y), `heights at ${width}`).toBeLessThanOrEqual(1);
    }
});

test('long names keep to themselves on small phones', async ({ visit, db, isMobile }) => {
    test.skip(!isMobile, 'computers keep the drop-down menu');
    const me = await addPlayer(db, 'Me');
    const host = await addPlayer(db, 'Host');
    const names = [['Up way too late for this', 'Saturday Morning Chalkers Autodraft'], ['Straddle-centered fun', 'Leaping Llamas Live Draft'], ['A very long team name that needs two lines', 'A league name that is long enough for two lines']];
    const teams = [];
    for (const [team, name] of names) teams.push(await addTeam(db, await addLeague(db, host, { name }), me, team));
    for (const team of teams) await addGymnasts(db, team, [1, 2]);
    const page = await visit(`/leagues/${teams[1].id}/leaderboard`, me);
    await page.setViewportSize({ width: 360, height: 640 });
    await openSwitcher(page);
    await expect(sheet(page).getByRole('img', { name: 'Lineups not yet set' })).toHaveCount(3);
    const lines = (cls: string, n: number) => page.locator(`.league-sheet__${cls}`).nth(n).evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
    const cutOff = (cls: string, n: number) => page.locator(`.league-sheet__${cls}`).nth(n).evaluate((el) => el.scrollWidth > el.clientWidth);
    // The newest league is first, so the long names are on row 0. Every name keeps to one line. Only names longer than the limit end in "...".
    for (const n of [0, 1, 2]) for (const cls of ['team', 'league']) expect(await lines(cls, n)).toBe(1);
    expect(await cutOff('team', 1)).toBe(false);
    expect(await cutOff('league', 1)).toBe(false);
    expect(await cutOff('team', 0)).toBe(true);
    expect(await cutOff('league', 0)).toBe(true);
    const gaps = await page.locator('.league-sheet__row').evaluateAll((rows) => rows.slice(1).map((row, i) => row.querySelector('.league-sheet__text')!.getBoundingClientRect().top - rows[i].querySelector('.league-sheet__text')!.getBoundingClientRect().bottom));
    for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(18);
    await fitsAcross(page);
});

test('league and team names stop at 28 characters', async ({ visit, db }) => {
    const me = await addPlayer(db, 'Me');
    const page = await visit(`/leagues/${(await addLeague(db, me)).host.id}`, me);
    // Until the leagues load, the switcher itself says "Create a league".
    await expect(page.locator('.gds-league-switcher')).toContainText('Host Team');
    await openSwitcher(page);
    await page.getByText('Create a league').click();
    await toPage(page.getByRole('dialog'), 'Name your league');
    const name = page.getByLabel('League name');
    await name.fill('Leaping Llamas Live Draft League');
    await expect(name).toHaveValue('Leaping Llamas Live Draft Le');
    await expect(page.getByText('28/28')).toBeVisible();
});

test('tips explain the lineups symbol and your place, once each', async ({ visit, db, isMobile }) => {
    test.skip(!isMobile, 'computers keep the drop-down menu');
    const me = await addPlayer(db, 'Me');
    const host = await addPlayer(db, 'Host');
    const teams = [];
    for (const name of ['Placed', 'Waiting']) {
        const league = await addLeague(db, host, { name, practice_and_drop: false });
        const team = await addTeam(db, league, me, `${name} Team`);
        await addGymnasts(db, team, [1, 2]);
        teams.push(team);
    }
    await putUp(db, teams[0], 1, 'vault', [1]);
    await putUp(db, teams[0], WEEK, 'vault', [1]);
    const page = await visit(`/leagues/${teams[0].id}/leaderboard`, me);
    const bringBack = () => seeTipsAgain(page, db, me);
    await bringBack();
    await openSwitcher(page);
    const lineups = page.getByRole('dialog', { name: 'A nudge to set lineups' });
    await expect(lineups).toContainText('your lineups for the upcoming week still need to be set.');
    await expect(lineups).toContainText('1 of 2');
    await page.waitForTimeout(400);
    await lineups.getByRole('button', { name: 'Next' }).click();
    const place = page.getByRole('dialog', { name: 'Your place in the league' });
    await expect(place).toContainText('season standings');
    await page.waitForTimeout(400);
    await place.getByRole('button', { name: 'Done' }).click();
    await expect(place).toHaveCount(0);
    await expect(sheet(page)).toBeVisible();

    // Not again, and Escape closes the tip only.
    await sheet(page).getByRole('button', { name: 'Close' }).click();
    await openSwitcher(page);
    await expect(sheet(page).getByRole('img', { name: 'Lineups not yet set' })).toBeVisible();
    await page.waitForTimeout(700);
    await expect(page.locator('.tour__card')).toHaveCount(0);
    await sheet(page).getByRole('button', { name: 'Close' }).click();
    await bringBack();
    await openSwitcher(page);
    await expect(lineups).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(lineups).toHaveCount(0);
    await expect(sheet(page)).toBeVisible();
});

test('the week is in the middle of the header on tablets and computers', async ({ visit, db, isMobile }) => {
    test.skip(isMobile, 'phones have their own test');
    const me = await addPlayer(db, 'Me');
    const teams = [];
    for (const [league, team] of [['Duo', 'Kip'], ['The Extraordinarily Long Winter League Name', 'Supercalifragilistic Landings']]) {
        teams.push(await addTeam(db, await addLeague(db, await addPlayer(db, 'Host'), { name: league }), me, team));
    }
    for (const team of teams) {
        const page = await visit(`/leagues/${team.id}/leaderboard`, me);
        await expect(page.locator('.week-pill')).toBeVisible();
        for (const width of [641, 768, 861, 1024, 1280, 1920]) {
            await page.setViewportSize({ width, height: 800 });
            const at = await page.evaluate(() => {
                const box = (q: string) => document.querySelector(q)!.getBoundingClientRect();
                const week = box('.week-pill');
                return { off: Math.abs((week.left + week.right) / 2 - document.documentElement.clientWidth / 2), gap: week.left - box('.gds-league-switcher').right };
            });
            expect(at.off, `off center at ${width}`).toBeLessThan(1);
            expect(at.gap, `room beside the league at ${width}`).toBeGreaterThan(8);
        }
    }
});

test('leagues that haven\'t drafted are in their own group', async ({ visit, db, isMobile }) => {
    const me = await addPlayer(db, 'Me');
    const host = await addPlayer(db, 'Host');
    const join = async (team: string, settings: object) => addTeam(db, await addLeague(db, host, { name: `${team} League`, ...settings }), me, team);
    const later = new Date(Date.UTC(2027, 1, 20)).toISOString();
    // The newest is listed first, so these come out as Elsewhere, Live, Done, Auto before grouping.
    const auto = await join('Auto', { draft_style: 'autodraft', autodraft_start_at: later });
    const done = await join('Done', { draft_style: 'autodraft', autodraft_start_at: later, autodraft_completed_at: new Date(Date.UTC(2027, 0, 2)).toISOString() });
    await join('Live', { draft_style: 'live', autodraft_start_at: later });
    const elsewhere = await join('Elsewhere', {}); // drafted before it came to the site
    const page = await visit(`/leagues/${done.id}/leaderboard`, me);
    await expect(page.locator('button.gds-league-switcher')).toHaveAccessibleName(/^Done/);
    await openSwitcher(page);
    const heads = isMobile ? sheet(page).getByRole('heading', { level: 4 }) : page.locator('.gds-league-switcher__menu .league-group');
    if (isMobile) await expect(heads).toHaveText(['Draft upcoming', 'Drafted']);
    else expect(await heads.evaluateAll((all) => all.map((h) => h.getAttribute('data-title')))).toEqual(['Draft upcoming', 'Drafted']);
    const names = () => page.locator(isMobile ? '.league-sheet__league' : '.gds-league-switcher__menu .gds-league-switcher__item-league').allTextContents();
    // Feb 20 at midnight UTC is the evening before in New York.
    const dates = page.locator(isMobile ? '.league-sheet .league-when' : '.gds-league-switcher__menu .league-when');
    await expect(dates).toHaveText([/Feb 19\s+7 PM/, /Feb 19\s+7 PM/]);
    expect((await names()).slice(0, 4)).toEqual(['Live League', 'Auto League', 'Elsewhere League', 'Done League']);
    await fitsAcross(page);
    if (isMobile) {
        // Something that needs you still comes before both.
        await sheet(page).getByRole('button', { name: 'Close' }).click();
        await addGymnasts(db, elsewhere, [1, 2]);
        await openSwitcher(page);
        await expect(heads).toHaveText(['Needs you', 'Draft upcoming', 'All set']);
        await sheet(page).getByRole('button', { name: 'Close' }).click();
    } else {
        // Headings sit above their league, clear of the row before.
        const rows = page.locator('.gds-league-switcher__item');
        const [above, head, below] = [(await rows.nth(1).boundingBox())!, (await heads.nth(1).boundingBox())!, (await rows.nth(2).boundingBox())!];
        expect(head.y).toBeGreaterThan(above.y + above.height);
        expect(head.y + head.height).toBeLessThanOrEqual(below.y);
        await page.keyboard.press('Escape');
    }
    // Leagues that are all still to draft keep their heading, so the dates make sense.
    await db.query('delete from league_members where id = any($1)', [[done.id, elsewhere.id]]);
    const other = await visit(`/leagues/${auto.id}`, me);
    await expect(other.locator('button.gds-league-switcher')).toHaveAccessibleName(/^Auto/);
    await openSwitcher(other);
    await expect(other.getByText('Live League')).toBeVisible();
    await expect(other.locator('.league-sheet__head, .gds-league-switcher__menu .league-group')).toHaveCount(1);
});

test('a league nobody else has joined is under Needs players, for its host only', async ({ visit, db, isMobile }) => {
    const me = await addPlayer(db, 'Me');
    const other = await addPlayer(db, 'Other');
    const later = new Date(Date.UTC(2027, 1, 20)).toISOString();
    const settings = { draft_style: 'live', autodraft_start_at: later };
    const joined = await addLeague(db, me, { name: 'Joined League', ...settings });
    await addTeam(db, joined, other, 'Someone');
    const empty = await addLeague(db, me, { name: 'Empty League', ...settings });
    // The season has begun, so a league that drafted before it isn't looking for players anymore.
    await addLeague(db, me, { name: 'Started League' });
    const page = await visit(`/leagues/${empty.host.id}`, me);
    await expect(page.locator('button.gds-league-switcher')).toHaveAccessibleName(/Empty League/);
    await openSwitcher(page);
    const list = async () => ({
        heads: isMobile ? await sheet(page).getByRole('heading', { level: 4 }).allTextContents() : await page.locator('.gds-league-switcher__menu .league-group').evaluateAll((all) => all.map((h) => h.getAttribute('data-title'))),
        names: (await page.locator(isMobile ? '.league-sheet__league' : '.gds-league-switcher__menu .gds-league-switcher__item-league').allTextContents()).slice(0, 3)
    });
    await expect.poll(list).toEqual({ heads: ['Needs players', 'Draft upcoming', 'Drafted'], names: ['Empty League', 'Joined League', 'Started League'] });
    await fitsAcross(page);
    // Someone joins, and it moves.
    await addTeam(db, empty, other, 'Another');
    await page.reload();
    await expect(page.locator('button.gds-league-switcher')).toHaveAccessibleName(/Empty League/);
    await openSwitcher(page);
    await expect.poll(async () => (await list()).heads).toEqual(['Draft upcoming', 'Drafted']);
});

test('a draft where it\'s your turn comes first, then the others happening now', async ({ visit, db, isMobile }) => {
    const me = await addPlayer(db, 'Me');
    const host = await addPlayer(db, 'Host');
    const { t } = (await db.query('select clock_timestamp() as t')).rows[0];
    // Listed last to first before grouping. A slow draft starts at its time, an ordinary one when the host starts it.
    const join = async (name: string, hours: number | null, slow: boolean, live?: { mine?: boolean; paused?: boolean; autopick?: boolean }) => {
        const start = hours === null ? null : new Date(t.getTime() + hours * 3_600_000).toISOString();
        const league = await addLeague(db, host, { name, draft_style: 'live', slow_draft: slow, autodraft_start_at: start });
        const team = await addTeam(db, league, me, `${name} team`);
        const order = live?.mine ? [team.id, league.host.id] : [league.host.id, team.id];
        if (live) {
            await db.query('delete from live_drafts where league_id = $1', [league.id]);
            await db.query(`insert into live_drafts (league_id, phase, team_ids, rounds, turn_ends_at, auto_at, started_at, paused_ms) values ($1, 'live', $2, 5, now() + interval '9 hours', now() + interval '9 hours', now(), $3)`, [league.id, order, live.paused ? 60000 : null]);
            if (live.autopick) await db.query('insert into live_draft_seats (league_member_id, autopick) values ($1, true) on conflict (league_member_id) do update set autopick = true', [team.id]);
        }
        return team;
    };
    const later = await join('Later', 500, false);
    await join('Not started', -1, false);
    await join('Paused', -1, false, { paused: true });
    const mine = await join('Mine', -48, true, { mine: true });
    await join('Theirs', -48, true, {});
    await join('Autopick', -48, true, { mine: true, autopick: true });
    const page = await visit(`/leagues/${later.id}/info`, me);
    await expect(page.locator('button.gds-league-switcher')).toHaveAccessibleName(/^Later/);
    await openSwitcher(page);
    const list = async () => ({
        heads: isMobile ? await sheet(page).getByRole('heading', { level: 4 }).allTextContents() : await page.locator('.gds-league-switcher__menu .league-group').evaluateAll((all) => all.map((h) => h.getAttribute('data-title'))),
        names: (await page.locator(isMobile ? '.league-sheet__league' : '.gds-league-switcher__menu .gds-league-switcher__item-league').allTextContents()).slice(0, 6)
    });
    await expect.poll(list).toEqual({ heads: ['Your turn', 'Draft in progress', 'Draft upcoming'], names: ['Mine', 'Autopick', 'Theirs', 'Paused', 'Not started', 'Later'] });
    const row = (name: string) => page.locator(isMobile ? '.league-sheet__row' : '.gds-league-switcher__item', { hasText: `${name} team` });
    await expect(row('Mine').locator('.league-when')).toHaveCount(0); // the heading says it
    await expect(row('Paused').locator('.league-when')).toHaveText('Paused');
    await expect(row('Theirs').locator('.league-when')).toHaveCount(0);
    await fitsAcross(page);
    if (isMobile) {
        // On a small phone the list opens at the top, not scrolled down to the open league.
        await page.keyboard.press('Escape');
        await page.setViewportSize({ width: 320, height: 568 });
        await openSwitcher(page);
        await expect(sheet(page).getByRole('heading', { name: 'Your turn' })).toBeInViewport({ ratio: 1 });
    }
    // The turn passes, and the next time the list opens the league has moved.
    await page.keyboard.press('Escape');
    await db.query('update live_drafts set n = 1 where league_id = (select league_id from league_members where id = $1)', [mine.id]);
    await openSwitcher(page);
    await expect.poll(async () => (await list()).heads).toEqual(['Draft in progress', 'Draft upcoming']);
});

test('a shield marks the leagues you host, also when you don\'t play in them', async ({ visit, db, isMobile }) => {
    const me = await addPlayer(db, 'Me');
    const other = await addPlayer(db, 'Host');
    const mine = await addLeague(db, me, { name: 'My Very Long League Name 28' });
    const joined = await addLeague(db, other, { name: 'Joined League' });
    await addTeam(db, joined, me, 'Guest Team');
    const watching = await addLeague(db, me, { name: 'Watching League' });
    await db.query('update league_members set is_playing = false where id = $1', [watching.host.id]);
    const page = await visit(`/leagues/${mine.host.id}/leaderboard`, me);
    await openSwitcher(page);
    const list = isMobile ? sheet(page) : page.locator('.gds-league-switcher__menu');
    const row = (league: string) => list.getByRole(isMobile ? 'button' : 'menuitem').filter({ hasText: league });
    await expect(row('My Very Long League Name 28')).toHaveAccessibleName(/You host this league/);
    await expect(row('Watching League')).toHaveAccessibleName(/You host this league/);
    await expect(row('Joined League')).toBeVisible();
    await expect(row('Joined League')).not.toHaveAccessibleName(/You host this league/);
    await expect(list.locator('.league-host')).toHaveCount(2);
    // Right after the league's name, on the same line, also when the name is long.
    for (const league of ['Watching League', 'My Very Long League Name 28']) {
        const badge = (await row(league).locator('.league-host').boundingBox())!;
        const words = await row(league).getByText(league).evaluate((el) => {
            const range = document.createRange();
            range.selectNodeContents([...el.childNodes].find((n) => n.nodeType === Node.TEXT_NODE)!);
            const { right, top, bottom } = range.getBoundingClientRect();
            return { right, top, bottom, color: getComputedStyle(el).color };
        });
        await expect(row(league).locator('.league-host')).toHaveCSS('color', words.color);
        expect(badge.x - words.right).toBeGreaterThanOrEqual(3);
        expect(badge.x - words.right).toBeLessThan(10);
        expect(Math.abs(badge.y + badge.height / 2 - (words.top + words.bottom) / 2)).toBeLessThan(3);
    }
    // Only in the list: the header button stays plain.
    await expect(page.locator('button.gds-league-switcher .league-host').filter({ visible: true })).toHaveCount(0);
    await fitsAcross(page);
});
