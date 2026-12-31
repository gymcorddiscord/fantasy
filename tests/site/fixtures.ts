import { expect, test as base, type Browser, type Page } from '@playwright/test';
import pg from 'pg';
import { PORTS } from '../lib/ports.mjs';
import { session } from '../lib/stack.mjs';
import { COLUMN_REPORT, watchColumns } from './columns';
import { REPORT, watchScrollEdges } from './scrollbar';
import { TOGGLE_REPORT, watchToggles } from './toggles';

export type Moment = 'preseason' | 'season';
type Person = { id: string; name: string; since?: string };

interface Fixtures {
    /** Dec 28 (before the season) or Jan 26 (Week 4 open, Weeks 1 to 3 played). Set with test.use. */
    moment: Moment;
    /** The database behind the site, with full access. */
    db: pg.Client;
    /** Opens the site in its own browser, logged in as someone, or logged out. */
    visit: (path: string, who?: Person | null) => Promise<Page>;
}

export const test = base.extend<Fixtures>({
    moment: ['season', { option: true }],
    db: async ({ moment }, use) => {
        const client = new pg.Client(`postgres://postgres@127.0.0.1:${PORTS.database[moment]}/base`);
        await client.connect();
        await use(client);
        await client.end();
    },
    visit: async ({ browser, db, moment, contextOptions, baseURL, viewport, isMobile, hasTouch, userAgent, timezoneId, locale }, use, info) => {
        const problems: string[] = [];
        const met = new Set<string>();
        let turn: Promise<unknown> = Promise.resolve(); // one query at a time, also when a test opens several pages at once
        const contexts: Awaited<ReturnType<Browser['newContext']>>[] = [];
        await use(async (path, who = null) => {
            const context = await browser.newContext({ ...contextOptions, baseURL, viewport, isMobile, hasTouch, userAgent, timezoneId, locale, extraHTTPHeaders: { 'x-moment': moment } });
            contexts.push(context);
            // First-time tips stay out of the way. Their own tests bring them back.
            if (who && !met.has(who.id)) {
                met.add(who.id);
                turn = turn.then(() => seeTips(db, who, ['switcher-tour', 'league-list-lineups', 'league-list-place', 'live-draft-guide', 'host-settings', 'share-team', 'draft-list-order', 'draft-deadline:2027', 'host-news:2026-12']));
            }
            await turn;
            await context.addInitScript(
                (login) => {
                    if (sessionStorage.getItem('test-login')) return;
                    sessionStorage.setItem('test-login', '1');
                    if (login) localStorage.setItem('sb-localhost-auth-token', login);
                },
                who ? JSON.stringify(session(who.id, who.name, who.since)) : ''
            );
            // Nothing outside this computer: a test must never reach a real service.
            await context.route((url) => url.hostname !== 'localhost', (route) => {
                problems.push(`Asked for ${route.request().url()}`);
                return route.abort();
            });
            await context.addInitScript(watchScrollEdges, REPORT);
            await context.addInitScript(watchToggles, TOGGLE_REPORT);
            await context.addInitScript(watchColumns, COLUMN_REPORT);
            const page = await context.newPage();
            page.on('console', (m) => [REPORT, TOGGLE_REPORT, COLUMN_REPORT].some((r) => m.text().startsWith(r)) && problems.push(m.text()));
            page.on('pageerror', (e) => problems.push(`Error on ${page.url()}: ${e.message}`));
            // The database refusing something the site puts into words: 409 is already taken, and joining or hiding gymnasts can be refused with a reason.
            page.on('response', (r) => r.status() >= 400 && r.status() !== 409 && !(r.status() === 400 && /\/rpc\/(join_league|save_elsewhere_gymnasts)/.test(r.url())) && problems.push(`${r.status()} from ${r.url()}`));
            await page.goto(`/fantasy/#${path}`);
            return page;
        });
        for (const c of contexts) {
            await Promise.all(c.pages().map((p) => p.evaluate(() => (window as any).checkScrollEdges?.()).catch(() => {}))); // a page on its way somewhere else has nothing to check
            if (info.status !== info.expectedStatus) for (const [i, p] of c.pages().entries()) await info.attach(`page-${contexts.indexOf(c)}-${i}`, { body: await p.screenshot(), contentType: 'image/png' });
            await c.close();
        }
        expect(problems, 'the pages load without errors').toEqual([]);
    }
});

/** Puts these on the list of tips someone has seen, in place of what was there. */
/** Joining starts with two colors picked. Take those off and pick these. */
export async function pickColors(at: Locator | Page, ...names: string[]) {
    const picked = at.locator('.team-identity__swatch--selected');
    await expect(picked).toHaveCount(2);
    for (let n = 2; n > 0; n--) await picked.first().click(), await expect(picked).toHaveCount(n - 1);
    const more = at.getByRole('button', { name: /^More colors/ });
    for (const name of names) {
        const swatch = at.getByRole('button', { name, exact: true });
        if (!(await swatch.isVisible())) await more.click();
        await swatch.click();
    }
}

export const seeTips = (db: pg.Client, who: { id: string }, tips: string[]) => db.query('update profiles set seen_tips = $2 where id = $1', [who.id, tips]);

/** Closing a pop-up takes its step out of the browser's history a moment later, which would cancel a page load. Wait for that before loading one. */
export const popupsClosed = (page: Page) => expect.poll(() => page.evaluate(() => history.state?.layer ?? 0)).toBe(0);

/** The same, for someone with the site open. The site is closed first, or it would put back what it still remembers. */
export async function seeTipsAgain(page: Page, db: pg.Client, who: { id: string }, tips: string[] = []) {
    await popupsClosed(page);
    const address = page.url();
    await page.goto('/fantasy/favicon.png');
    await seeTips(db, who, tips);
    await page.goto(address);
}

/** A time this many minutes from now on the database's clock, which keeps running: a fixed time a few minutes ahead is long past late in a full run. */
export const minutesAhead = async (db: pg.Client, minutes: number): Promise<string> => (await db.query('select clock_timestamp() + make_interval(mins => $1) as at', [minutes])).rows[0].at.toISOString();

export async function fitsAcross(page: Page) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${page.url()} scrolls sideways`).toBeLessThanOrEqual(1);
}

export { expect };

/** On an invite's rules: reads to the end, then joins. */
export async function joinLeague(page: Page) {
    const join = page.getByRole('button', { name: 'Join league' });
    await expect(join.or(page.getByRole('button', { name: 'Keep reading ↓' }))).toBeVisible();
    await page.evaluate(() => document.querySelector('.join-end')?.scrollIntoView({ block: 'center' }));
    await join.click();
}

/** A button at the top of the draft room. On phones it's in the ••• menu, which this opens. */
export async function draftTool(page: Page, name: string | RegExp) {
    const menu = page.getByRole('button', { name: 'Draft options' });
    await expect(page.locator('.ld-tools')).toBeVisible();
    if (!(await menu.isVisible())) return page.locator('.ld-tools').getByRole('button', { name });
    if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click();
    return page.getByRole('menuitem', { name });
}
