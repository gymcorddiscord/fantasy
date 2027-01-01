import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
import { expect, test } from './fixtures';

const FIVE = [101, 102, 103, 104, 105];
const EVENTS = ['vault', 'bars', 'beam', 'floor'];
/** It's off until someone turns it on. */
const show = async (page: Page) => {
    await page.getByRole('button', { name: 'Lineup options' }).click();
    await page.getByRole('menuitem', { name: 'Show projected score' }).click();
    await expect(page.locator('.lu-proj')).toBeVisible();
};

test('The projected score is off until someone turns it on, and the browser remembers it', async ({ visit, db }) => {
    const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5, up_count: 3, count_score: 2 });
    await addGymnasts(db, host, FIVE);
    const page = await visit(`/leagues/${host.id}/lineups`, host.player);
    await expect(page.getByRole('checkbox', { name: /, Vault/ }).first()).toBeVisible();
    await expect(page.locator('.lu-proj')).toHaveCount(0);
    await show(page);
    await page.reload();
    await expect(page.locator('.lu-proj')).toBeVisible();
    await page.getByRole('button', { name: 'Lineup options' }).click();
    await page.getByRole('menuitem', { name: 'Hide projected score' }).click();
    await expect(page.locator('.lu-proj')).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('checkbox', { name: /, Vault/ }).first()).toBeVisible();
    await expect(page.locator('.lu-proj')).toHaveCount(0);
});

test('Lineups shows a projected total that follows every change', async ({ visit, db }) => {
    const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5, up_count: 3, count_score: 2 });
    await addGymnasts(db, host, FIVE);
    const page = await visit(`/leagues/${host.id}/lineups`, host.player);
    await show(page);
    const projected = page.locator('.lu-proj');
    const number = async () => Number((await projected.locator('.lu-proj__num').innerText()).split(/\s/)[0]);
    await expect(projected).toContainText('–');
    await expect(projected.locator('.lu-proj__change')).toHaveCSS('opacity', '0');

    const vault = page.getByRole('checkbox', { name: /, Vault/ });
    await vault.first().click();
    await expect(projected.locator('.lu-proj__change')).toHaveCSS('opacity', '1');
    await expect.poll(number).toBeGreaterThan(9);
    const one = await number();
    expect(one).toBeLessThan(10);
    await expect(projected.locator('.lu-proj__change'), 'it goes away by itself').toHaveCSS('opacity', '0', { timeout: 6000 });
    await vault.first().click();
    await expect(projected.locator('.lu-proj__change')).toContainText('−');

    // It goes by the score picked in the menu, and picking one isn't shown as a change to the lineup.
    await vault.first().click();
    await expect.poll(number).toBe(one);
    await expect(projected.locator('.lu-proj__change')).toHaveCSS('opacity', '0', { timeout: 6000 });
    const explained = async (text: string) => {
        await page.getByRole('button', { name: 'About your projected total' }).click();
        await expect(page.getByRole('tooltip')).toContainText(text);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('tooltip')).toHaveCount(0);
    };
    // Most recent is the first choice once Week 1 is in.
    await explained('This is a guess from most recent scores. The site adds up the best 2 on each event');
    const pick = async (name: string) => {
        await page.locator('.lu-toolbar .gds-dropdown__trigger').click();
        await page.getByRole('option', { name, exact: true }).click();
    };
    await pick('Season high');
    await expect.poll(number).toBeGreaterThanOrEqual(one);
    await expect(projected.locator('.lu-proj__change')).toHaveCSS('opacity', '0');
    await explained('This adds up season highs, so most weeks will come in lower.');
    await pick('Average');
    await expect.poll(number).not.toBe(one);
    await explained('This is a guess from averages.');
    await page.locator('.lu-toolbar .gds-dropdown__trigger').click();
    await page.locator('.lu-toolbar').getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('option', { name: 'Most recent', exact: true }).click();
    await expect.poll(number).toBe(one);
});

test('The projected total stays on screen while scrolling, and fits', async ({ visit, db, isMobile }) => {
    const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 20, up_count: 10, count_score: 5 });
    const twenty = Array.from({ length: 20 }, (_, i) => 100 + i);
    await addGymnasts(db, host, twenty);
    for (const e of EVENTS) await putUp(db, host, 4, e, twenty.slice(0, 9));
    const page = await visit(`/leagues/${host.id}/lineups`, host.player);
    await show(page);
    for (const width of isMobile ? [320, 360, 390] : [768, 820, 1024, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        await page.evaluate(() => window.scrollTo(0, 500));
        const box = page.locator('.lu-proj__num');
        await expect(box).toBeInViewport();
        const [change, room] = await Promise.all([page.locator('.lu-proj__change').boundingBox(), page.locator(isMobile ? '.lu-evtabs' : 'th.lu-matrix__name-col').boundingBox()]);
        expect(change!.x + change!.width, `the change fits at ${width}px`).toBeLessThanOrEqual(room!.x + room!.width);
    }
});

test('Only your own open lineup has a projected total', async ({ visit, db }) => {
    const { host, ...league } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5, up_count: 3, count_score: 2 });
    const other = await addTeam(db, league, await addPlayer(db, 'Other'));
    await addGymnasts(db, host, FIVE);
    await addGymnasts(db, other, [110, 111]);
    await putUp(db, host, 3, 'vault', FIVE.slice(0, 3));
    const page = await visit(`/leagues/${host.id}/lineups`, host.player);
    await show(page);
    await page.goto(`/fantasy/#/leagues/${host.id}/lineups/3`);
    await expect(page.locator('.lu-ribbon__state')).toContainText('Lineups are locked');
    await expect(page.locator('.lu-proj')).toHaveCount(0);
    const theirs = page;
    await theirs.goto(`/fantasy/#/leagues/${host.id}/lineups/4?team=${other.id}`);
    await expect(theirs.locator('.lu-hidden-note')).toBeVisible();
    await expect(theirs.locator('.lu-proj')).toHaveCount(0);
});

test.describe('before the season', () => {
    test.use({ moment: 'preseason' });

    test('The projected total says it’s from last season', async ({ visit, db }) => {
        const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5, up_count: 3, count_score: 2 });
        await addGymnasts(db, host, FIVE);
        await putUp(db, host, 1, 'vault', FIVE.slice(0, 3));
        const page = await visit(`/leagues/${host.id}/lineups`, host.player);
        await show(page);
        await page.getByRole('button', { name: 'About your projected total' }).click();
        await expect(page.getByRole('tooltip')).toContainText('from last season’s averages');
    });

    test('With NQS picked, it says who has none', async ({ visit, db }) => {
        const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5, up_count: 3, count_score: 2 });
        const [one, two, none] = [221, 222, 223];
        await db.query('update gymnasts set vault_nqs = 9.8 where id = any($1)', [[one, two]]);
        await addGymnasts(db, host, [one, two, none]);
        await putUp(db, host, 1, 'vault', [one, two, none]);
        const page = await visit(`/leagues/${host.id}/lineups`, host.player);
        await show(page);
        await page.locator('.lu-toolbar .gds-dropdown__trigger').click();
        await page.getByRole('option', { name: 'NQS (last season)', exact: true }).click();
        await expect(page.locator('.lu-proj__num')).toHaveText('19.60');
        await page.getByRole('button', { name: 'About your projected total' }).click();
        await expect(page.getByRole('tooltip')).toContainText('This is a guess from last season’s NQS.');
        await expect(page.getByRole('tooltip')).toContainText('One gymnast you’ve put up is missing an NQS on an event she’s up on, so she adds nothing there.');
    });

    test('A league of freshmen goes by Level 10 highs', async ({ visit, db }) => {
        const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5, up_count: 3, count_score: 2, pool_limit: 'freshmen' });
        // Every fourth gymnast is a freshman.
        const freshmen = [204, 208, 212];
        for (const id of freshmen) await db.query('insert into gymnast_club_highs (gymnast_id, level, vault, source_url) values ($1, $2, $3, $4) on conflict (gymnast_id) do update set level = excluded.level, vault = excluded.vault', [id, id === 212 ? '9' : '10', id === 204 ? 9.95 : 9.9, 'https://example.test']);
        await addGymnasts(db, host, freshmen);
        await putUp(db, host, 1, 'vault', freshmen);
        const page = await visit(`/leagues/${host.id}/lineups`, host.player);
        await show(page);
        await expect(page.locator('.lu-proj__num')).toContainText('19.85');
        await expect(page.locator('.lu-proj__change'), 'loading isn’t a change').toHaveCSS('opacity', '0');
        await page.getByRole('button', { name: 'About your projected total' }).click();
        await expect(page.getByRole('tooltip')).toContainText('Level 10 highs');
        await expect(page.getByRole('tooltip')).toContainText('One gymnast you’ve put up has no Level 10 high, so she isn’t in it.');
    });
});
