import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

const EVENTS = ['vault', 'bars', 'beam', 'floor'];

/** The seed's freshmen (every fourth gymnast) have college scores. Real ones don't, so this page gets them without, and with club highs. */
async function realFreshmen(page: Page) {
    const strip = (x: any): void => {
        if (Array.isArray(x)) return x.forEach(strip);
        if (!x || typeof x !== 'object') return;
        if ('vault_avg' in x && x.id % 4 === 0) for (const k of Object.keys(x)) if (/_(avg|nqs)$|^season_average$/.test(k)) x[k] = null;
            else if (/^competes_|^is_all_around$/.test(k)) x[k] = false;
        Object.values(x).forEach(strip);
    };
    await page.route(/rest\/v1\/(?!gymnast_)[a-z_]+\?/, async (route) => {
        const response = await route.fetch();
        const json = await response.json().catch(() => null);
        if (!Array.isArray(json)) return route.fulfill({ response });
        strip(json);
        await route.fulfill({ response, json });
    });
    const high = (gymnast_id: number, level: string, score: number) => ({ gymnast_id, level, aa: score * 4 - 0.5, ...Object.fromEntries(EVENTS.map((e) => [e, score])), source_url: 'x' });
    await page.route('**/rest/v1/gymnast_club_highs?*', (route) => route.fulfill({ json: [high(4, '10', 9.8), high(8, '10', 9.9), high(12, '9', 9.95), high(20, '10', 9.5)] }));
}

test.use({ moment: 'preseason' });

test('a freshman league shares and shows scoring potential by Level 10 high', async ({ visit, db, isMobile }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'previously_drafted', up_count: 3, count_score: 3, pool_limit: 'freshmen' });
    await addGymnasts(db, league.host, [4, 8, 12]);
    await addGymnasts(db, await addTeam(db, league, await addPlayer(db, 'Rival'), 'Rival Team'), [20]);
    const page = await visit(`/leagues/${league.host.id}`, league.host.player);
    await realFreshmen(page);
    await page.reload();
    // 2 of 3 on each event: the third one's best scores are from Level 9.
    const potential = page.getByRole('button', { name: 'Scoring potential 78.80' });
    await expect(potential).toBeVisible();
    if (isMobile) await potential.click();
    await expect(page.locator('.sp').getByText('Level 10 high', { exact: true })).toBeVisible();
    await expect(page.locator('.sp').getByText('2/3')).toHaveCount(4);
    await fitsAcross(page);

    // The roster shows them too, and sorts by them.
    const rows = page.locator('.dls__list > li');
    await expect(rows.first()).toContainText('9.800');
    await expect(rows.nth(2)).toContainText('Level 9 high');
    await page.getByRole('button', { name: 'VT, sort by vault' }).click();
    await expect(rows.first()).toContainText('9.900');

    await page.getByRole('button', { name: 'Share team stats' }).click();
    const share = page.getByRole('dialog', { name: 'Share team stats' });
    await expect(share.getByRole('img', { name: 'Host Team: scoring potential by Level 10 high 78.80, 1st in the league.' })).toBeVisible();
    // Nothing to choose while it's the only kind of score.
    await expect(share.getByRole('button', { name: 'Average' })).toHaveCount(0);
    await expect(share.getByRole('switch', { name: 'League ranks' })).toBeVisible();
    await fitsAcross(page);
});

test('a freshman league’s live draft goes by Level 10 high, to the end', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', draft_order: 'snake', random_draft_order: false, autodraft_start_at: '2026-12-28T17:00:00Z', up_count: 1, count_score: 1, pool_limit: 'freshmen' });
    const rival = await addTeam(db, league, await addPlayer(db, 'Rival'), 'Rival Team');
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    await realFreshmen(page);
    await page.reload();
    await page.getByRole('button', { name: 'Start draft' }).click();
    await page.getByRole('button', { name: 'Start now' }).click();
    const other = await visit(`/leagues/${rival.id}/draft`, rival.player);
    const picked = async () => Number((await db.query('select n from live_drafts where league_id = $1', [league.id])).rows[0].n);
    const team = page.locator('.sp');
    const hope = page.getByRole('button', { name: 'Draft Hope Archer' });
    // Snake order, five rounds.
    for (const [n, seat] of [0, 1, 1, 0, 0, 1, 1, 0, 0, 1].entries()) {
        const at = seat ? other : page;
        await expect(at.getByRole('region', { name: 'On the clock' }).getByText('Your pick')).toBeVisible();
        await (n === 0 ? hope : at.getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).first()).click();
        await at.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
        await expect.poll(picked).toBe(n + 1);
        if (n > 0) continue;
        // Your counts sit under the tabs, except beside a team's own, and the tabs don't move for it.
        const counts = page.locator('.ld-mine');
        const tabsAt = async () => Math.round((await page.locator('.ld-tabs').boundingBox())!.y);
        await page.getByRole('tab', { name: /^Draft list/ }).click();
        await expect(counts.getByText('1/1')).toHaveCount(4);
        const before = await tabsAt();
        await page.getByRole('tab', { name: /^Team/ }).or(page.getByRole('button', { name: /^Team/ })).first().click();
        await expect(team.getByText('39.60')).toBeVisible();
        await expect(team.getByText('Level 10 high', { exact: true })).toBeVisible();
        await expect(team.getByText('1/1')).toHaveCount(4);
        await expect(counts).toHaveCount(0);
        expect(await tabsAt()).toBe(before);
        await fitsAcross(page);
        const pool = page.getByRole('tab', { name: 'Draft pool' }).or(page.getByRole('button', { name: 'Draft pool' })).first();
        if (await pool.isVisible()) await pool.click();
    }
    const report = page.locator('.rep');
    await expect(report.getByText('39.60')).toBeVisible();
    await expect(report.getByText('Level 10 high', { exact: true })).toBeVisible();
    await fitsAcross(page);
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Share team stats' }).getByRole('img', { name: /scoring potential by Level 10 high 39\.60/ })).toBeVisible();
});
