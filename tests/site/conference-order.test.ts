import type { Locator } from '@playwright/test';
import { addPlayer } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'preseason' });

const SHOTS = process.env.SHOTS;
const NAMES = ['WIAC', 'MAC', 'ACC', 'EAGL', 'Big 12', 'Pac-12', 'Big Ten', 'GEC', 'SEC', 'NCGA', 'MIC', 'MWC'];
/** The list as it reads from top to bottom, with "line" where the line is. */
const readOut = (list: Locator) => list.evaluate((el) => [...el.querySelectorAll('label, hr')].map((x) => (x.tagName === 'HR' ? 'line' : x.textContent!.trim())));

test('conferences: the four picked most, a line, then A to Z, in draft limits and filters', async ({ visit, db }, info) => {
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    // Real conference names, on this page only: other tests share the schools.
    const given = new Map<string, string>();
    const rename = (x: any): any => {
        if (Array.isArray(x)) return x.map(rename);
        if (!x || typeof x !== 'object') return x;
        const out = Object.fromEntries(Object.entries(x).map(([k, v]) => [k, rename(v)]));
        if (typeof out.slug !== 'string' || !('conference' in out)) return out;
        if (!given.has(out.slug)) given.set(out.slug, NAMES[given.size % NAMES.length]);
        return { ...out, conference: given.get(out.slug) };
    };
    await page.route('**/rest/v1/gymnasts?*', async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, json: rename(await response.json()) });
    });
    await page.reload();
    await page.getByRole('button', { name: /^More filters/ }).click();
    const menu = page.getByRole('group', { name: 'More filters' });
    await menu.getByRole('button', { name: 'School or conference All' }).click();
    const filter = page.getByRole('group', { name: 'Conferences' });
    await expect(filter.getByRole('checkbox', { name: 'SEC' })).toBeVisible();
    const there = [...new Set(given.values())];
    const top = ['SEC', 'Big Ten', 'Big 12', 'ACC'].filter((c) => there.includes(c));
    const rest = there.filter((c) => !top.includes(c)).sort();
    expect(top.length).toBeGreaterThan(1);
    await expect.poll(() => readOut(filter)).toEqual([...top, 'line', ...rest]);
    await expect(filter.getByRole('separator')).toHaveCount(1);
    await fitsAcross(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-filter.png` });

    await page.goto(page.url().replace(/#.*/, '#/create'));
    const wizard = page.getByRole('dialog');
    await wizard.getByLabel('League name').fill('Rookie Club');
    await wizard.getByLabel('Team name').fill('Host Hawks');
    await wizard.getByRole('button', { name: 'Blue' }).click();
    await wizard.getByRole('button', { name: 'White' }).click();
    const next = wizard.getByRole('button', { name: /^Next/ });
    await next.click();
    await next.click();
    await next.click();
    await wizard.getByRole('button', { name: /^Autodraft/ }).click();
    await wizard.getByText('Who can be drafted').click();
    await wizard.getByRole('checkbox', { name: /^Only some schools/ }).click();
    await page.locator('.pp').getByRole('tab', { name: 'Conference' }).click();
    const limits = page.getByRole('group', { name: 'Conferences' });
    await expect.poll(() => readOut(limits)).toEqual([...top, 'line', ...rest]);
    // The button names them in the same order, whichever was ticked first.
    await limits.getByLabel(top[1]).check();
    await limits.getByLabel(top[0]).check();
    await expect(wizard.getByRole('button', { name: `${top[0]} and ${top[1]}` })).toBeVisible();
    await limits.getByLabel(rest[0]).scrollIntoViewIfNeeded();
    await fitsAcross(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-limits.png` });
});
