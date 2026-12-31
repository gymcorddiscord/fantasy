import type { Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, popupsClosed, seeTips, test, minutesAhead } from './fixtures';

/** Every tip that goes before this one. */
const REST = ['switcher-tour', 'league-list-lineups', 'league-list-place', 'live-draft-guide', 'host-settings', 'share-team', 'draft-list-order', 'draft-deadline:2027'];
const LIVE = { draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2027-01-05T01:00:00Z' };
const news = (page: Page) => page.getByRole('dialog', { name: 'New for league hosts' });
const lit = (page: Page) => page.locator('.tour__card');
const showMe = (page: Page, what: string) => news(page).getByRole('button', { name: `Show me: ${what}` });
const shot = async (page: Page, name: string, info: any) => {
    if (!process.env.SHOTS) return;
    await page.waitForTimeout(700);
    for (const theme of ['dark', 'light']) {
        await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
        await page.waitForTimeout(250);
        await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-${name}-${theme}.png` });
    }
    await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
};
const quiet = async (page: Page) => {
    await page.waitForTimeout(3000);
    await expect(news(page)).toHaveCount(0);
};
/** Opens a page for someone who hasn't had the list yet. `visit` hides tips the first time, so start somewhere calm. */
async function open(visit: any, db: any, path: string, who: any, tips = REST): Promise<Page> {
    const page = await visit('/updates', who);
    // The site is closed first, or it could put back the tips it remembers.
    await page.goto('/fantasy/favicon.png');
    await seeTips(db, who, tips);
    await page.goto(`/fantasy/#${path}`);
    return page;
}
/** The highlight is on screen, and the card doesn't cover it. */
async function clear(page: Page) {
    await expect(lit(page)).toBeInViewport({ ratio: 1 });
    await page.waitForTimeout(500);
    const [hole, card] = await page.evaluate(() => ['.tour__hole', '.tour__card'].map((s) => document.querySelector(s)!.getBoundingClientRect().toJSON()));
    expect(hole.top).toBeGreaterThanOrEqual(0);
    expect(hole.bottom).toBeLessThanOrEqual(page.viewportSize()!.height + 1);
    expect(card.top >= hole.bottom || card.bottom <= hole.top, 'the card is beside what it points at').toBe(true);
}
test.use({ moment: 'preseason' });

test('hosts get the list once, and it fits', async ({ visit, db }, info) => {
    const { host } = await addLeague(db, await addPlayer(db, 'Host'), LIVE);
    const page = await open(visit, db, `/leagues/${host.id}/info`, host.player);
    await expect(news(page)).toBeVisible();
    await expect(news(page)).toBeFocused();
    await expect(news(page).getByRole('button', { name: /^Show me/ })).toHaveCount(8);
    await shot(page, 'list', info);
    expect(await problems(page)).toEqual([]);
    const body = news(page).locator('.gds-dialog__body');
    // Without the test site's bar, all of it shows on a computer.
    if (info.project.name === 'computer') {
        await page.evaluate(() => (document.querySelector('.test-site-banner')?.remove(), document.documentElement.style.setProperty('--test-banner-h', '0px')));
        expect(await body.evaluate((b) => b.scrollHeight - b.clientHeight)).toBeLessThanOrEqual(0);
    }
    // Room for a thumb around each Show me, without reaching the next one.
    const taps = await news(page).locator('.news__show').evaluateAll((all) => all.map((e) => { const r = e.getBoundingClientRect(); return { top: r.top - 10, bottom: r.bottom + 10 }; }));
    taps.forEach((t, i) => {
        expect(t.bottom - t.top).toBeGreaterThanOrEqual(40);
        if (i) expect(t.top).toBeGreaterThanOrEqual(taps[i - 1].bottom);
    });
    // On a phone, "Got it" comes once the last item has been on screen. Scrolling back up keeps it.
    const gotIt = news(page).getByRole('button', { name: 'Got it' });
    const readOn = news(page).getByRole('button', { name: 'Keep reading ↓' });
    if (info.project.name === 'phone') {
        await expect(gotIt).toHaveCount(0);
        for (let i = 0; i < 5 && (await readOn.count()); i++) {
            await readOn.click({ timeout: 2000 }).catch(() => {});
            await page.waitForTimeout(900);
        }
        await expect(gotIt).toBeVisible();
        await shot(page, 'list-end', info);
        await body.evaluate((b) => b.scrollTo(0, 0));
        await page.waitForTimeout(600);
    }
    await expect(gotIt).toBeVisible();
    await expect(readOn).toHaveCount(0);
    for (const width of [320, page.viewportSize()!.width]) {
        await page.setViewportSize({ width, height: 700 });
        await fitsAcross(page);
        expect(await body.evaluate((b) => b.scrollWidth - b.clientWidth)).toBeLessThanOrEqual(0);
    }
    await expect.poll(async () => (await db.query('select seen_tips from profiles where id = $1', [host.player.id])).rows[0].seen_tips).toContain('host-news:2026-12');
    await news(page).getByRole('button', { name: 'Got it' }).click();
    await expect(news(page)).toHaveCount(0);
    await popupsClosed(page);
    await page.reload();
    await quiet(page);
});

test('Show me points at each one, and comes back to the list', async ({ visit, db }, info) => {
    const { host } = await addLeague(db, await addPlayer(db, 'Host'), LIVE);
    const page = await open(visit, db, `/leagues/${host.id}/info`, host.player);
    for (const [what, title] of [
        ['Wheelie drafts.', 'Pick a wheel here'],
        ['Alias leagues.', 'Turn on aliases here'],
        ['Theme rounds.', 'Pick the themes here'],
        ['Every team has one of each.', 'Turn on one of each here'],
        ['Slow drafts.', 'Pick Slow draft here'],
        ['Choose who can be drafted.', 'Pick who can be drafted here'],
        ['Spec mode.', 'Create your spec link here'],
        ['Set how many teams can join.', 'Set the number of teams here']
    ]) {
        await showMe(page, what).click();
        await expect(lit(page).getByRole('heading', { name: title })).toBeVisible();
        await clear(page);
        await shot(page, `show-${what.split(' ')[0]}`, info);
        await lit(page).getByRole('button', { name: 'Back to the list' }).click();
        await expect(lit(page)).toHaveCount(0);
        await expect(news(page)).toBeVisible();
        await expect(page.getByRole('dialog')).toHaveCount(1);
        await expect(page).toHaveURL(new RegExp(`/leagues/${host.id}/info$`));
        await popupsSettled(page);
    }
    // The browser's Back button closes the list, and the page under it is where they started.
    await page.goBack();
    await expect(news(page)).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/leagues/${host.id}/info$`));
});
/** The list's own step in the browser's history is in place. */
const popupsSettled = (page: Page) => expect.poll(() => page.evaluate(() => history.state?.layer ?? 0)).toBe(1);

test('Back and Escape go to the list too', async ({ visit, db }) => {
    const { host } = await addLeague(db, await addPlayer(db, 'Host'), LIVE);
    const page = await open(visit, db, `/leagues/${host.id}/info`, host.player);
    for (const [what, leave] of [['Alias leagues.', () => page.keyboard.press('Escape')], ['Set how many teams can join.', () => page.goBack()]] as const) {
        await showMe(page, what).click();
        await expect(lit(page)).toBeVisible();
        await page.waitForTimeout(300);
        await leave();
        await expect(news(page)).toBeVisible();
        await expect(page.getByRole('dialog')).toHaveCount(1);
        await popupsSettled(page);
    }
});

test('tapping what’s lit uses it, and the form starts at its first page', async ({ visit, db }) => {
    const { host } = await addLeague(db, await addPlayer(db, 'Host'), LIVE);
    const page = await open(visit, db, `/leagues/${host.id}/info`, host.player);
    await showMe(page, 'Alias leagues.').click();
    await lit(page).getByRole('button', { name: 'Back to the list' }).click();
    await showMe(page, 'Slow drafts.').click();
    await expect(lit(page)).toBeVisible();
    await page.waitForTimeout(400);
    await page.locator('.tour__target').click();
    await expect(lit(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'How will you draft?' })).toBeVisible();
    await expect(page.locator('[data-way="slow"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(news(page)).toHaveCount(0);
});

test('without a live draft coming up, there’s no spec link to show', async ({ visit, db }) => {
    const { host } = await addLeague(db, await addPlayer(db, 'Host'));
    const page = await open(visit, db, `/leagues/${host.id}/info`, host.player);
    await expect(news(page).getByRole('button', { name: /^Show me/ })).toHaveCount(7);
    await expect(showMe(page, 'Spec mode.')).toHaveCount(0);
});

test('stays away from players, live drafts, and visits with another pop-up', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { ...LIVE, autodraft_start_at: await minutesAhead(db, 10) });
    const mate = await addTeam(db, league, await addPlayer(db, 'Player'));
    const other = await addLeague(db, await addPlayer(db, 'Other'));
    const pages = await Promise.all([
        open(visit, db, `/leagues/${mate.id}/info`, mate.player),
        open(visit, db, `/leagues/${league.host.id}/info`, league.host.player),
        open(visit, db, `/leagues/${other.host.id}/info`, other.host.player, REST.slice(0, -1))
    ]);
    await expect(pages[2].getByRole('dialog', { name: 'Finish drafting to play Week 1' })).toBeVisible();
    await pages[2].getByRole('button', { name: 'Got it' }).click();
    await Promise.all(pages.map(quiet));
    await popupsClosed(pages[2]);
    await pages[2].reload();
    await expect(news(pages[2])).toBeVisible();
});

test('Got it waits for the end, but the X and Show me don’t', async ({ visit, db }) => {
    const { host } = await addLeague(db, await addPlayer(db, 'Host'), LIVE);
    const page = await open(visit, db, `/leagues/${host.id}/info`, host.player);
    await page.setViewportSize({ width: 360, height: 600 });
    const gotIt = news(page).getByRole('button', { name: 'Got it' });
    await page.goto('/fantasy/favicon.png');
    await seeTips(db, host.player, REST);
    await page.goto(`/fantasy/#/leagues/${host.id}/info`);
    await expect(news(page)).toBeVisible();
    await expect(gotIt).toHaveCount(0);
    await news(page).locator('.gds-dialog__body').evaluate((b) => b.scrollTo(0, 9999));
    await expect(gotIt).toBeVisible();
    // Having read it all counts after a look at one of them too.
    await news(page).locator('.gds-dialog__body').evaluate((b) => b.scrollTo(0, 0));
    await showMe(page, 'Wheelie drafts.').click();
    await lit(page).getByRole('button', { name: 'Back to the list' }).click();
    await expect(gotIt).toBeVisible();
    await news(page).getByRole('button', { name: 'Close' }).click();
    await expect(news(page)).toHaveCount(0);
});
