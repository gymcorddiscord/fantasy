import { devices } from '@playwright/test';
import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'preseason' });

test('a host starts a live draft league from Create League', async ({ visit, db }, info) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await wizard.getByLabel('League name').fill('Draft Night');
    await wizard.getByLabel('Team name').fill('Host Hawks');
    await wizard.getByRole('button', { name: 'Blue' }).click();
    await wizard.getByRole('button', { name: 'White' }).click();
    for (let i = 0; i < 3; i++) await wizard.getByRole('button', { name: /^Next/ }).click();
    // Autodraft is first and already chosen.
    await expect(wizard.locator('.choice-card__title')).toHaveText(['Autodraft', 'Live draft', 'Slow draft', 'We draft ourselves']);
    await expect(wizard.getByRole('button', { name: /^Autodraft/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(wizard.getByText(/^Autodraft time/)).toBeVisible();
    const lines = await wizard.getByText('More time (up to 12 hours) per pick.').evaluate((e) => e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight));
    expect(Math.round(lines), 'lines in the slow draft card').toBeLessThanOrEqual(2);
    await wizard.getByRole('button', { name: /^Live draft/ }).click();
    await expect(wizard.getByText(/^Live draft time/)).toBeVisible();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-draft-step.png` });
    await wizard.getByRole('button', { name: /^Next/ }).click();
    await wizard.getByRole('button', { name: /^Create/ }).click();
    await expect(page.getByRole('heading', { name: 'Draft Night is ready' })).toBeVisible();
    const { rows } = await db.query('select l.draft_style, m.id from leagues l join league_members m on m.league_id = l.id where l.commissioner_id = $1', [host.id]);
    expect(rows).toMatchObject([{ draft_style: 'live' }]);
    await page.goto(`/fantasy/#/leagues/${rows[0].id}`);
    await page.reload();
    await page.getByRole('link', { name: 'Try a practice draft' }).click();
    await expect(page.getByRole('main')).toContainText(/practice/i);
    await page.goto(`/fantasy/#/leagues/${rows[0].id}/draft`);
    await expect(page.getByRole('region', { name: 'Live draft' })).toBeVisible();
});

test('a host runs the autodraft', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', draft_order: 'snake', autodraft_start_at: '2027-01-02T17:00:00Z' });
    const other = await addTeam(db, league, await addPlayer(db, 'Friend'));
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, 50, 1)', [league.host.id]);
    const page = await visit(`/leagues/${league.host.id}`, league.host.player);
    await page.getByRole('button', { name: 'Run draft now' }).click();
    await page.getByRole('dialog').getByRole('button', { name: /run|draft/i }).last().click();
    await expect.poll(async () => (await roster(db, league.host)).length).toBe(5);
    expect(await roster(db, league.host)).toContain(50);
    expect(await roster(db, other)).toHaveLength(5);
});

test('Run draft now is a quiet link until 10 minutes before the draft', async ({ visit, db, isMobile }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z' });
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    const run = page.getByRole('button', { name: 'Run draft now' });
    await expect(run).toHaveClass('dl-link');
    expect((await run.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await fitsAcross(page);
    // The first card starts as far under the tabs as on other pages.
    if (isMobile) {
        const [main, card] = await Promise.all([page.locator('main').boundingBox(), page.locator('.draft-page > .ac').boundingBox()]);
        expect(card!.y - main!.y).toBe(16);
    }
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-run-later.png` });

    await db.query(`update leagues set autodraft_start_at = now() + interval '8 minutes' where id = $1`, [league.id]);
    await page.reload();
    await expect(page.locator('.ad-countdown')).toContainText(/ [78]m /);
    await expect(run).toHaveClass(/gds-button--secondary/);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-run-soon.png` });
});

test('phones and laptops in one draft: a pause, an undo, a reload and a no-show', async ({ visit, db, browserName }, info) => {
    test.skip(info.project.name !== 'computer', 'uses both sizes itself');
    test.setTimeout(150_000);
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2026-12-28T17:00:00Z', up_count: 2, count_score: 1 });
    const teams = [league.host];
    for (const name of ['Jo', 'Kim', 'Away']) teams.push(await addTeam(db, league, await addPlayer(db, name)));
    const pages = [];
    for (const [i, team] of teams.slice(0, 3).entries()) {
        const page = await visit(`/leagues/${team.id}/draft`, team.player);
        if (i % 2) await page.setViewportSize(devices['iPhone 13'].viewport);
        pages.push(page);
    }
    const [host] = pages;
    await expect(host.getByRole('region', { name: 'Live draft' }).getByText('3 of 4')).toBeVisible();
    await host.getByRole('button', { name: 'Start draft' }).click();
    await host.getByRole('button', { name: 'Start now' }).click();
    // Shorter turns than the site offers, so nobody waits long for the no-show.
    await expect.poll(async () => (await db.query('update live_drafts set seconds = 15 where league_id = $1', [league.id])).rowCount).toBe(1);
    const count = async () => Number((await db.query('select n from live_drafts where league_id = $1', [league.id])).rows[0].n);
    const order = [0, 1, 2, 3, 3, 2, 1, 0, 0, 1, 2, 3, 3, 2, 1, 0, 0, 1, 2, 3];
    for (const [n, seat] of order.entries()) {
        if (seat === 3) {
            // Two missed turns, then the site picks for them without the wait.
            await expect.poll(count, { timeout: 25_000 }).toBeGreaterThan(n);
            continue;
        }
        const page = pages[seat];
        if (n === 9) await page.reload();
        if (n === 5) {
            // The host takes the last pick back, which also pauses the draft, and gives it again.
            await host.getByRole('button', { name: 'Undo last pick' }).click();
            await host.getByRole('button', { name: 'Undo the pick' }).click();
            await expect.poll(count).toBe(n - 1);
            await host.getByRole('button', { name: 'Resume' }).click();
            await expect.poll(count, { timeout: 25_000 }).toBeGreaterThan(n - 1);
        }
        if (n === 8) {
            for (const p of pages) await fitsAcross(p);
            await host.getByRole('button', { name: 'Pause' }).click();
            await expect(pages[1].getByText(/paused/i).first()).toBeVisible();
            await host.getByRole('button', { name: 'Resume' }).click();
        }
        await expect(page.getByRole('region', { name: 'On the clock' }).getByText('Your pick')).toBeVisible();
        await page.getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).first().click();
        await page.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
        await expect.poll(count).toBeGreaterThan(n);
    }
    for (const team of teams) expect(await roster(db, team)).toHaveLength(5);
    for (const page of pages) await expect(page.getByRole('region', { name: 'On the clock' })).toHaveCount(0);
    for (const page of pages) await fitsAcross(page);
    expect((await db.query('select count(distinct gymnast_id)::int as n from roster_gymnasts where league_id = $1', [league.id])).rows).toEqual([{ n: 20 }]);
    expect((await db.query('select autodraft_completed_at is not null as done from leagues where id = $1', [league.id])).rows).toEqual([{ done: true }]);
});

test.describe('after the last day to draft on the site', () => {
    test.use({ moment: 'season' });
    test('Create League starts on drafting ourselves', async ({ visit, db }) => {
        const page = await visit('/join', await addPlayer(db, 'Host'));
        await page.getByRole('button', { name: 'Start a league' }).click();
        const wizard = page.getByRole('dialog');
        await wizard.getByLabel('League name').fill('Late Start');
        await wizard.getByLabel('Team name').fill('Host Hawks');
        await wizard.getByRole('button', { name: 'Blue' }).click();
        await wizard.getByRole('button', { name: 'White' }).click();
        for (let i = 0; i < 3; i++) await wizard.getByRole('button', { name: /^Next/ }).click();
        await expect(wizard.getByRole('button', { name: /^Live draft/ })).toBeDisabled();
        await expect(wizard.getByRole('button', { name: /^We draft ourselves/ })).toHaveAttribute('aria-pressed', 'true');
    });
});
