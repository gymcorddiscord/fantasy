import { expect, test as base, type Browser, type Page } from '@playwright/test';
import pg from 'pg';
import { PORTS } from '../lib/ports.mjs';
import { session } from '../lib/stack.mjs';
import { REPORT, watchScrollEdges } from './scrollbar';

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
    visit: async ({ browser, moment, contextOptions, baseURL, viewport, isMobile, hasTouch, userAgent, timezoneId, locale }, use, info) => {
        const problems: string[] = [];
        const contexts: Awaited<ReturnType<Browser['newContext']>>[] = [];
        await use(async (path, who = null) => {
            const context = await browser.newContext({ ...contextOptions, baseURL, viewport, isMobile, hasTouch, userAgent, timezoneId, locale, extraHTTPHeaders: { 'x-moment': moment } });
            contexts.push(context);
            await context.addInitScript(
                ([login, id]) => {
                    if (sessionStorage.getItem('test-login')) return;
                    sessionStorage.setItem('test-login', '1');
                    if (login) localStorage.setItem('sb-localhost-auth-token', login);
                    // First-time tips stay out of the way. Their own tests bring them back.
                    if (id) for (const tip of ['switchers-done', 'league-list-lineups', 'league-list-place']) localStorage.setItem(`gymcord-fre-${tip}:${id}`, '1');
                },
                [who ? JSON.stringify(session(who.id, who.name, who.since)) : '', who?.id ?? '']
            );
            // Nothing outside this computer: a test must never reach a real service.
            await context.route((url) => url.hostname !== 'localhost', (route) => {
                problems.push(`Asked for ${route.request().url()}`);
                return route.abort();
            });
            await context.addInitScript(watchScrollEdges, REPORT);
            const page = await context.newPage();
            page.on('console', (m) => m.text().startsWith(REPORT) && problems.push(m.text()));
            page.on('pageerror', (e) => problems.push(`Error on ${page.url()}: ${e.message}`));
            // The database refusing something the site puts into words: 409 is already taken, and joining can be refused with a reason.
            page.on('response', (r) => r.status() >= 400 && r.status() !== 409 && !(r.status() === 400 && r.url().includes('/rpc/join_league')) && problems.push(`${r.status()} from ${r.url()}`));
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

export async function fitsAcross(page: Page) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${page.url()} scrolls sideways`).toBeLessThanOrEqual(1);
}

export { expect };
