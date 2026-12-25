import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, test } from './fixtures';

const SHOTS = process.env.SHOTS;

/** toggles.ts does the checking, in every test. This opens the longest toggles on the narrowest phones and a wide screen. */
for (const moment of ['preseason', 'season'] as const) {
    test.describe(moment, () => {
        test.use({ moment });
        test('toggles fill their bar at every width', async ({ visit, db, isMobile }) => {
            test.slow();
            const live = { draft_style: 'live', draft_order: 'snake', random_draft_order: true, autodraft_start_at: '2027-01-05T01:00:00Z' };
            const league = await addLeague(db, await addPlayer(db, 'Host'), moment === 'preseason' ? live : {});
            await addTeam(db, league, await addPlayer(db, 'Player'));
            const page = await visit('/faq', league.host.player);
            const widths = isMobile ? [320, 360, 390] : [768, 1280];
            const look = async (name: string, option: string) => {
                const toggle = page.getByRole('tab', { name: option, exact: true }).first();
                for (const width of widths) {
                    await page.setViewportSize({ width, height: 800 });
                    await toggle.scrollIntoViewIfNeeded();
                    await page.waitForTimeout(500); // long enough to be looked at twice
                    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${width}.png` });
                }
            };
            const open = async (path: string) => {
                await page.goto(`/fantasy/#/leagues/${league.host.id}/${path}`);
                await page.waitForLoadState('networkidle');
            };
            if (moment === 'preseason') {
                await open('draft');
                await look('lobby', 'Random');
                await open('info?settings=league');
                await page.getByRole('dialog').getByRole('tab', { name: 'Draft', exact: true }).click();
                await look('settings', 'Basics');
                await expect(page.getByRole('dialog').getByRole('tab', { name: 'Set it myself' })).toBeVisible();
            } else {
                await open('trades');
                await look('trades', 'History');
                await page.getByRole('tab', { name: 'History', exact: true }).click();
                await look('history', 'Adds and drops');
                await open('info?settings=league');
                await page.getByRole('dialog').getByRole('tab', { name: 'Trades', exact: true }).click();
                await look('settings-trades', 'Basics');
            }
        });
    });
}
