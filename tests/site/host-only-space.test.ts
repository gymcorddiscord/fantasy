import type { Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

const shot = async (page: Page, name: string) => void (process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-${name}.png` })));
const from = async (db: any, seconds: number) => new Date(Number((await db.query('select extract(epoch from now()) * 1000 as t')).rows[0].t) + seconds * 1000).toISOString();
const hostOnly = (db: any, league: any) => db.query(`set session_replication_role = replica; update league_members set is_playing = false where id = ${league.host.id}; set session_replication_role = origin`);

/** Empty room inside the dashed box, above its title and under its last button. */
const inside = (page: Page) => page.locator('.lu-empty').evaluate((box) => {
    const b = box.getBoundingClientRect();
    return { top: box.querySelector('h2')!.getBoundingClientRect().top - b.top, bottom: b.bottom - box.lastElementChild!.getBoundingClientRect().bottom };
});
async function snug(page: Page) {
    const room = await inside(page);
    expect(room.top).toBeLessThanOrEqual(26);
    expect(room.bottom).toBeLessThanOrEqual(26);
    await fitsAcross(page);
}

test.describe('before the season', () => {
    test.use({ moment: 'preseason' });

    // A full league has no "Looking for players?" card, so the Autodraft card comes right after the box.
    for (const [teams, name] of [[8, 'room for more'], [2, 'full']] as const) {
        test(`a host who only hosts has no big gaps on the Draft tab: ${name}`, async ({ visit, db }) => {
            const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'autodraft', draft_order: 'snake', random_draft_order: true, max_teams: teams, autodraft_start_at: await from(db, 7 * 86400 + 7 * 3600) });
            await hostOnly(db, league);
            for (const who of ['Jo', 'Lee']) await addTeam(db, league, await addPlayer(db, who));
            const page = await visit(`/leagues/${league.host.id}`, league.host.player);
            const run = page.getByRole('button', { name: 'Run draft now' });
            await expect(run).toBeVisible();
            await expect(page.getByText('Looking for players?')).toHaveCount(teams === 8 ? 1 : 0);
            await shot(page, `host-draft-${teams}`);
            await snug(page);
            // Every part of the page sits the same distance from the next.
            const gaps = await page.locator('.roster-page').evaluate((list) => {
                const parts = [...list.children].map((c) => c.getBoundingClientRect()).filter((r) => r.height);
                return parts.slice(1).map((r, i) => Math.round(r.top - parts[i].bottom));
            });
            expect(gaps).toEqual(teams === 8 ? [20, 20, 20] : [20, 20]);
            expect((await run.boundingBox())!.height).toBeGreaterThanOrEqual(43.9);
        });
    }

    test('the box for a team without gymnasts is as snug', async ({ visit, db }) => {
        const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'autodraft', draft_order: 'snake', random_draft_order: true, max_teams: 8, autodraft_start_at: await from(db, 7 * 86400) });
        const page = await visit(`/leagues/${league.host.id}/lineups`, league.host.player);
        await expect(page.getByRole('heading', { name: 'No team yet' })).toBeVisible();
        await shot(page, 'no-team-yet');
        await snug(page);
    });
});

for (const [tab, name] of [['lineups', 'lineups'], ['analytics', 'analytics'], ['', 'team']] as const) {
    test(`a host who only hosts sees a snug box in the season: ${name}`, async ({ visit, db }) => {
        const league = await addLeague(db, await addPlayer(db, 'Hana'), {});
        await addTeam(db, league, await addPlayer(db, 'Jo'));
        await hostOnly(db, league);
        const page = await visit(`/leagues/${league.host.id}/${tab}`, league.host.player);
        await expect(page.getByRole('heading', { name: "You're hosting, not playing" })).toBeVisible();
        await page.waitForTimeout(500);
        await shot(page, `season-${name}`);
        await snug(page);
    });
}
