import { addLeague, addPlayer } from '../lib/world.mjs';
import { expect, test } from './fixtures';

const SHOTS = process.env.SHOTS;
test.use({ moment: 'preseason' });

/** columns.ts does the checking, in every test. This opens the draft list's Add gymnasts on the narrowest phones, where each row once had columns of its own. */
test('scores sit under VT, UB, BB and FX at every width', async ({ visit, db, isMobile }) => {
    test.slow();
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z' });
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, 1, 1), ($1, 4, 2), ($1, 9, 3)', [league.host.id]);
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    const look = async (name: string) => {
        for (const width of isMobile ? [320, 340, 360, 380, 390, 430] : [768, 900, 1280]) {
            await page.setViewportSize({ width, height: 700 });
            await page.waitForTimeout(500); // long enough to be looked at twice
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${width}.png` });
        }
        // A short window scrolls the whole pop-up, so its list has no scroll bar of its own.
        if (!isMobile) for (const height of [600, 480]) {
            await page.setViewportSize({ width: 1280, height });
            await page.waitForTimeout(500);
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-short-${height}.png` });
        }
    };
    await look('tab');
    // Everyone made up competes on all four events, so three of the last ones get gaps, the way specialists have: two with only BB and FX, one with only UB and FX. Phone and computer run at the same time, so each has its own three.
    const first = isMobile ? 281 : 291;
    const gaps = "update gymnasts set competes_vault = $1, competes_bars = $1 or id = $2 + 1, is_all_around = $1, vault_avg = case when $1 then season_average end, bars_avg = case when $1 or id = $2 + 1 then season_average end, competes_beam = $1 or id <> $2 + 1, beam_avg = case when $1 or id <> $2 + 1 then season_average end where id between $2::int and $2 + 2";
    await db.query(gaps, [false, first]);
    try {
        await page.reload();
        await page.getByRole('button', { name: 'Add gymnasts' }).click();
        await page.getByRole('button', { name: 'Skip' }).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByPlaceholder(/search/i).last().fill('Orchard');
        const beam = dialog.locator('.dl-find .tr-pick').filter({ hasText: isMobile ? 'Ada Orchard' : 'Kit Orchard' }).locator('.tr-g__ev');
        await expect(beam).toHaveCount(2);
        await beam.first().scrollIntoViewIfNeeded();
        await look('add');
    } finally {
        await db.query(gaps, [true, first]);
    }
});

test.describe('in the season', () => {
    test.use({ moment: 'season' });
    test('scores in a trade list sit under their events, also in a short window', async ({ visit, db, isMobile }) => {
        test.skip(isMobile, 'only a computer has a scroll bar that takes room');
        const league = await addLeague(db, await addPlayer(db, 'Host'), { trade_mode: 'waiver' });
        const page = await visit(`/leagues/${league.host.id}/trades`, league.host.player);
        await page.getByRole('button', { name: 'Add trades' }).first().click();
        await expect(page.getByRole('dialog').locator('.tr-fa .tr-g__evs').first()).toBeVisible();
        for (const height of [900, 600, 480]) {
            await page.setViewportSize({ width: 1280, height });
            await page.waitForTimeout(500);
        }
    });
});
