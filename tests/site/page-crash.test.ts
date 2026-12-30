import { addPlayer } from '../lib/world.mjs';
import { expect, test } from './fixtures';

/** Makes the Credits page's own code crash as it opens. */
const breakCredits = async (page: any) => {
    await page.route(/assets\/Credits-[\w-]+\.js/, async (route: any) => {
        const names = [...(await (await route.fetch()).text()).matchAll(/export\{(.*?)\}/g)].flatMap((m) => m[1].split(',').map((n) => n.split(' as ').pop()));
        await route.fulfill({ contentType: 'text/javascript', body: `function broken(){throw new Error('Bo has "7" gymnasts')}\n${names.map((n) => `export{broken as ${n}}`).join('\n')}` });
    });
    await page.goto('/fantasy/#/credits');
    await expect(page.getByText("This page didn't load.")).toBeVisible();
};

test('a page that crashes is noted, without the name of who it happened to', async ({ visit, db }) => {
    await db.query('delete from page_crashes');
    const bo = await addPlayer(db, 'Bo');
    const page = await visit('/updates', bo);
    await breakCredits(page);
    await expect.poll(async () => (await db.query('select page, message, test, times from page_crashes')).rows).toEqual([
        { page: 'credits', message: 'Error: Bo has [...] gymnasts', test: true, times: 1 }
    ]);
    // Trying again is still one report.
    await page.getByRole('button', { name: 'Try again' }).click();
    await page.waitForLoadState('networkidle');
    await expect(page.getByText("This page didn't load.")).toBeVisible();
    expect((await db.query('select times from page_crashes')).rows).toEqual([{ times: 1 }]);
    expect((await db.query('select place, version from page_crashes')).rows[0]).toMatchObject({ place: expect.stringMatching(/^Credits-[\w-]+\.js:1:\d+$/), version: expect.stringMatching(/^v0\.3\./) });
});

test('logged out, a crash shows the same page and sends nothing', async ({ visit, db }) => {
    const page = await visit('/updates');
    const asked: string[] = [];
    page.on('request', (r) => asked.push(r.url()));
    await breakCredits(page);
    await page.waitForTimeout(500);
    expect(asked.filter((u) => u.includes('report_page_crash'))).toEqual([]);
});
