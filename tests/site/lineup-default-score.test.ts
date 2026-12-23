import { addGymnasts, addLeague, addPlayer } from '../lib/world.mjs';
import { expect, test } from './fixtures';

const shown = '.lu-toolbar .gds-dropdown__trigger';

test.describe('after Week 1', () => {
    test.use({ moment: 'season' });

    test('Lineups starts on the most recent score, and keeps what someone picks', async ({ visit, db }) => {
        const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5, up_count: 3, count_score: 2 });
        await addGymnasts(db, host, [201, 202, 203]);
        const page = await visit(`/leagues/${host.id}/lineups`, host.player);
        await expect(page.locator(shown)).toHaveText('Most recent');
        await page.locator(shown).click();
        await page.getByRole('option', { name: 'Average', exact: true }).click();
        await page.reload();
        await expect(page.locator(shown)).toHaveText('Average');
    });
});

test.describe('before Week 1', () => {
    test.use({ moment: 'preseason' });

    test('Lineups starts on the average', async ({ visit, db }) => {
        const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5, up_count: 3, count_score: 2 });
        await addGymnasts(db, host, [201, 202, 203]);
        const page = await visit(`/leagues/${host.id}/lineups`, host.player);
        await expect(page.locator(shown)).toHaveText('Average');
    });
});
