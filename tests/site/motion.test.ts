import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
import { expect, seeTips, test } from './fixtures';

/** Notes every movement from the next page load on, by CSS name or by what moved. */
async function watchMoves(page: Page, address = page.url()) {
    await page.addInitScript(() => {
        const moves: string[] = ((window as any).moves = []);
        addEventListener('animationstart', (e) => moves.push(e.animationName), true);
        const animate = Element.prototype.animate;
        Element.prototype.animate = function (...args) {
            moves.push(this.classList[0] ?? this.tagName.toLowerCase());
            return animate.apply(this, args);
        };
    });
    await page.goto('/fantasy/favicon.png');
    await page.goto(address);
}
const moves = (page: Page, name: string) => page.evaluate((n) => (window as any).moves.filter((m: string) => m === n).length, name);

/** The rival is behind through Week 2 and ahead after Week 3. */
async function overtaken(db: any) {
    const league = await addLeague(db, await addPlayer(db, 'Host'));
    const rival = await addTeam(db, league, await addPlayer(db, 'Rival'), 'Rivals');
    await addGymnasts(db, league.host, [11, 12, 13]);
    await addGymnasts(db, rival, [21, 22, 23]);
    await putUp(db, league.host, 2, 'vault', [11, 12]);
    await putUp(db, rival, 2, 'vault', [21]);
    for (const event of ['vault', 'bars']) await putUp(db, rival, 3, event, [21, 22]);
    return league;
}

test('the Leaderboard glides to its new places once after a week’s scores, and never again', async ({ visit, db, isMobile }) => {
    const league = await overtaken(db);
    const { id, player } = league.host;
    const row = isMobile ? 'li' : 'tr';
    const page = await visit('/updates', player);
    await watchMoves(page, `/fantasy/#/leagues/${id}/leaderboard`);
    const rows = page.locator('.lb [data-from]');
    await expect(rows.first()).toContainText('Rivals');
    expect(await rows.evaluateAll((all) => all.map((r) => (r as HTMLElement).dataset.from))).toEqual(['2', '1']);
    expect(await moves(page, isMobile ? 'li' : 'tr') + (await moves(page, 'lb-row--you'))).toBe(2);
    await expect(page.locator('.lb-gliding'), 'nothing is left behind').toHaveCount(0);
    expect(await rows.evaluateAll((all) => all.filter((r) => (r as HTMLElement).style.zIndex).length)).toBe(0);
    await expect.poll(async () => (await db.query('select seen_tips from profiles where id = $1', [player.id])).rows[0].seen_tips).toContain(`standings:${id}-3`);

    await page.reload();
    await expect(rows.first()).toContainText('Rivals');
    await page.waitForTimeout(500);
    expect(await moves(page, row) + (await moves(page, 'lb-row--you'))).toBe(0);
});

test('the glide starts from the old places even when the font comes late', async ({ visit, db }) => {
    const league = await overtaken(db);
    const page = await visit('/updates', league.host.player);
    await page.context().route('**/*.woff2', async (route) => {
        await new Promise((r) => setTimeout(r, 1500));
        await route.continue();
    });
    // Stops each row where it starts.
    await page.addInitScript(() => {
        const animate = Element.prototype.animate;
        Element.prototype.animate = function (...args) {
            const a = animate.apply(this, args);
            a.pause();
            return a;
        };
    });
    await page.goto('/fantasy/favicon.png');
    await page.goto(`/fantasy/#/leagues/${league.host.id}/leaderboard`);
    const rows = page.locator('.lb-gliding [data-from]');
    await expect(rows).toHaveCount(2);
    await page.evaluate(() => document.fonts.ready.then(() => new Promise((r) => setTimeout(r, 100))));
    const tops = () => rows.evaluateAll((all) => all.map((r) => Math.round(r.getBoundingClientRect().top)));
    const start = await tops();
    await page.evaluate(() => document.getAnimations().forEach((a) => (a.currentTime = 899)));
    const end = await tops();
    for (const [i, top] of start.entries()) expect(Math.abs(top - end[1 - i]), 'the two rows trade places').toBeLessThanOrEqual(1);
});

test('an older week doesn’t move', async ({ visit, db }) => {
    const league = await overtaken(db);
    const page = await visit('/updates', league.host.player);
    await watchMoves(page, `/fantasy/#/leagues/${league.host.id}/leaderboard?week=2`);
    await expect(page.locator('.lb [data-from]').first()).toContainText('Host Team');
    await expect(page.locator('.lb-gliding')).toHaveCount(0);
});

test('a check draws itself on a tap, not when the page opens, and a full event pulses', async ({ visit, db }) => {
    const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5, up_count: 3, count_score: 2 });
    await addGymnasts(db, host, [101, 102, 103, 104]);
    await putUp(db, host, 4, 'vault', [101]);
    const page = await visit('/updates', host.player);
    await watchMoves(page, `/fantasy/#/leagues/${host.id}/lineups`);
    const vault = page.getByRole('checkbox', { name: /, Vault/ });
    await expect(vault).toHaveCount(4);
    expect(await moves(page, 'lu-draw')).toBe(0);
    const open = page.getByRole('checkbox', { name: /, Vault/, checked: false });
    await open.first().click();
    await expect(open).toHaveCount(2);
    await expect.poll(() => moves(page, 'lu-draw')).toBe(1);
    expect(await moves(page, 'lu-filled')).toBe(0);
    await open.first().click();
    await expect.poll(() => moves(page, 'lu-filled')).toBe(1);
    await expect.poll(() => moves(page, 'lu-draw')).toBe(2);
});

test('checks don’t draw again when a phone switches events', async ({ visit, db, isMobile }) => {
    test.skip(!isMobile, 'computers show every event at once');
    const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5, up_count: 3, count_score: 2 });
    await addGymnasts(db, host, [101, 102, 103]);
    await putUp(db, host, 4, 'bars', [101, 102]);
    const page = await visit('/updates', host.player);
    await watchMoves(page, `/fantasy/#/leagues/${host.id}/lineups`);
    await page.locator('.lu-evtab', { hasText: 'Bars' }).click();
    await expect(page.getByRole('checkbox', { name: /, Bars/, checked: true })).toHaveCount(2);
    await page.waitForTimeout(300);
    expect(await moves(page, 'lu-draw')).toBe(0);
});

test('a gymnast’s stats ease in and their lines draw', async ({ visit, db, isMobile }) => {
    const { host } = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'previously_drafted' });
    await addGymnasts(db, host, [105]);
    const { rows } = await db.query(`select first_name || ' ' || last_name as name from gymnasts where id = 105`);
    const page = await visit('/updates', host.player);
    await watchMoves(page, `/fantasy/#/leagues/${host.id}/lineups`);
    await page.getByRole('button', { name: rows[0].name }).first().click();
    await expect(page.locator('.strend__draw').first()).toBeVisible();
    await expect.poll(() => moves(page, 'strend-draw')).toBe(4);
    expect(await moves(page, 'gds-dialog-backdrop')).toBe(1);
    expect(await moves(page, 'gds-dialog'), 'only a full-screen pop-up slides').toBe(isMobile ? 1 : 0);
});

test.describe('live draft', () => {
    test.use({ moment: 'preseason' });
    test('your pick settles into your team, and picks already made don’t move', async ({ visit, db, isMobile }) => {
        const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'live', draft_order: 'snake', random_draft_order: false, autodraft_start_at: '2026-12-28T17:00:00Z', up_count: 2, count_score: 1 });
        await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
        const page = await visit('/updates', league.host.player);
        await seeTips(db, league.host.player, ['draft-deadline:2027', 'host-news:2026-12', 'draft-list-guide', 'draft-list-order', 'live-draft-guide', 'switcher-tour']);
        await watchMoves(page, `/fantasy/#/leagues/${league.host.id}/draft`);
        await page.getByRole('button', { name: 'Start draft' }).click();
        await page.getByRole('button', { name: 'Start now' }).click();
        await expect(page.getByRole('region', { name: 'On the clock' }).getByText('Your pick')).toBeVisible();
        if (!isMobile) await page.getByRole('tab', { name: 'Team', exact: true }).click();
        await page.getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).first().click();
        await page.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
        await expect(page.locator('.ld-news.ld-settle')).toBeVisible();
        if (!isMobile) return expect(page.locator('.ld-roster li.ld-settle')).toHaveCount(1);
        await page.getByRole('tab', { name: 'Team', exact: true }).click();
        await expect(page.locator('.ld-roster li')).toHaveCount(1);
        await expect(page.locator('.ld-roster li.ld-settle')).toHaveCount(0);
    });
});

test.describe('with less motion', () => {
    test.use({ contextOptions: { reducedMotion: 'reduce' } });
    test('nothing moves', async ({ visit, db }) => {
        const league = await overtaken(db);
        const page = await visit('/updates', league.host.player);
        await watchMoves(page, `/fantasy/#/leagues/${league.host.id}/leaderboard`);
        await expect(page.locator('.lb [data-from]').first()).toContainText('Rivals');
        await page.goto(`/fantasy/#/leagues/${league.host.id}/lineups`);
        await page.getByRole('checkbox', { name: /, Vault/ }).first().click();
        await page.locator('.lu-name__full, .lu-name__text').first().click();
        await expect(page.getByRole('dialog')).toBeVisible();
        const seen: string[] = await page.evaluate(() => (window as any).moves);
        expect(seen.filter((m) => /^(lu-draw|lu-filled|strend-draw|ld-settle|gds-dialog|gds-dialog-backdrop|li|tr|lb-row--you)$/.test(m))).toEqual([]);
    });
});
