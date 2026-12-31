import fs from 'node:fs';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, popupsClosed, seeTips, test, minutesAhead } from './fixtures';

/** Every tip a new player would get first, but not the deadline. */
const REST = ['switcher-tour', 'league-list-lineups', 'league-list-place', 'live-draft-guide', 'host-settings', 'share-team', 'draft-list-order'];
const notice = (page: any) => page.getByRole('dialog', { name: 'Finish drafting to play Week 1' });
const shot = (page: any, name: string, info: any) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-${name}.png` });
const quiet = async (page: any) => {
    await page.waitForTimeout(3000);
    await expect(notice(page)).toHaveCount(0);
};

/** Opens a page for someone who hasn't had the pop-up yet. `visit` hides tips the first time, so start somewhere calm. */
async function open(visit: any, db: any, path: string, who: any, tips = REST) {
    const page = await visit('/updates', who);
    // The site is closed first, or it could put back the tips it remembers.
    await page.goto('/fantasy/favicon.png');
    await seeTips(db, who, tips);
    await page.goto(`/fantasy/#${path}`);
    return page;
}

test.describe('before the season', () => {
    test.use({ moment: 'preseason' });

    test('shows once, in the reader’s own time zone', async ({ visit, db }, info) => {
        const { host } = await addLeague(db, await addPlayer(db, 'Host'));
        const page = await open(visit, db, `/leagues/${host.id}/lineups`, host.player);
        await expect(notice(page)).toBeVisible();
        await expect(notice(page).locator('p')).toHaveText(
            'Season starts on Jan 8, so leagues that want to play week 1 should finish drafting by Thursday, January 7 at 12:00 PM EST to give everyone time to set lineups.'
        );
        expect(await problems(page)).toEqual([]);
        await page.waitForTimeout(500);
        await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
        await page.waitForTimeout(300);
        await shot(page, 'dark', info);
        await page.evaluate(() => (document.documentElement.dataset.theme = 'light'));
        await page.waitForTimeout(300);
        await shot(page, 'light', info);
        const size = page.viewportSize()!;
        await page.setViewportSize({ width: 320, height: 640 });
        await fitsAcross(page);
        await expect(notice(page).getByRole('button', { name: 'Create a league' })).toBeInViewport({ ratio: 1 });
        await shot(page, '320', info);
        await page.setViewportSize(size);
        await notice(page).getByRole('button', { name: 'Got it' }).click();
        await expect(notice(page)).toHaveCount(0);
        await expect.poll(async () => (await db.query('select seen_tips from profiles where id = $1', [host.player.id])).rows[0].seen_tips).toContain('draft-deadline:2027');
        await popupsClosed(page);
        await page.reload();
        await quiet(page);
    });

    test('adds the deadline to a calendar', async ({ visit, db }, info) => {
        const page = await open(visit, db, '/join', await addPlayer(db, 'Planner'));
        await notice(page).getByRole('button', { name: 'Add draft deadline to calendar' }).click();
        await expect(notice(page).getByRole('button', { name: 'Apple/Outlook' })).toBeVisible();
        await page.waitForTimeout(300);
        await shot(page, 'open', info);
        const google = notice(page).getByRole('link', { name: 'Google' });
        const href = (await google.getAttribute('href'))!;
        expect(href).toMatch(info.project.name === 'phone' ? /^intent:/ : /^https:\/\/calendar\.google\.com\//);
        expect(decodeURIComponent(href)).toContain('dates=20270107T170000Z/20270107T171500Z');
        const saving = page.waitForEvent('download');
        await notice(page).getByRole('button', { name: 'Apple/Outlook' }).click();
        const file = await saving;
        expect(file.suggestedFilename()).toBe('deadline.ics');
        expect(fs.readFileSync((await file.path())!, 'utf8')).toMatch(/DTSTART:20270107T170000Z[\s\S]*TRIGGER:-PT1440M/);
        await expect(notice(page).getByText('Calendar file saved. Open it to add the deadline.')).toBeVisible();
        await fitsAcross(page);
        expect(await problems(page)).toEqual([]);
        expect(await notice(page).locator('.gds-dialog__body').evaluate((b: Element) => [b.scrollTop, b.scrollHeight - b.clientHeight])).toEqual([0, 0]);
        await shot(page, 'calendars', info);
    });

    test('only ever shows once, even if it’s never closed', async ({ visit, db }) => {
        const who = await addPlayer(db, 'Once');
        const page = await open(visit, db, '/join', who);
        await expect(notice(page)).toBeVisible();
        await expect.poll(async () => (await db.query('select seen_tips from profiles where id = $1', [who.id])).rows[0].seen_tips).toContain('draft-deadline:2027');
        await page.reload();
        await quiet(page);
        // Another device.
        await db.query("update profiles set seen_tips = seen_tips || $2::text[] where id = $1", [who.id, REST]);
        await quiet(await visit('/join', who));
    });

    test('Create a league opens the form', async ({ visit, db }) => {
        const page = await open(visit, db, '/join', await addPlayer(db, 'Maker'));
        await notice(page).getByRole('button', { name: 'Create a league' }).click();
        await expect(notice(page)).toHaveCount(0);
        await expect(page.locator('.create-league')).toBeVisible();
    });

    test('goes before What’s new, which waits for the next visit', async ({ visit, db }) => {
        const who = { ...(await addPlayer(db, 'Both')), since: '2026-12-01T00:00:00Z' };
        const page = await open(visit, db, '/join', who);
        await expect(notice(page)).toBeVisible();
        await page.keyboard.press('Escape');
        const news = page.getByRole('dialog', { name: 'What’s new' });
        await quiet(page);
        await expect(news).toHaveCount(0);
        await popupsClosed(page);
        await page.reload();
        await expect(news).toBeVisible();
        await expect(notice(page)).toHaveCount(0);
    });

    test('stays away from invites, logged-out visitors and live drafts', async ({ visit, db }) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', draft_order: 'snake', autodraft_start_at: await minutesAhead(db, 10) });
        await addTeam(db, league, await addPlayer(db, 'Rival'));
        await Promise.all([await open(visit, db, `/join/${league.join_code}`, await addPlayer(db, 'Invited')), await visit('/', null), await open(visit, db, `/leagues/${league.host.id}/info`, league.host.player)].map(quiet));
    });
});

test('is gone once the time has passed', async ({ visit, db }) => {
    const { host } = await addLeague(db, await addPlayer(db, 'Late'));
    await quiet(await open(visit, db, `/leagues/${host.id}/info`, host.player));
});
