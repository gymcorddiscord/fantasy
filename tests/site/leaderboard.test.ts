import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

test('the page opens on the teams, and the tip above them can be closed for good', async ({ visit, db, isMobile }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'));
    const rival = await addTeam(db, league, await addPlayer(db, 'Rival'), 'Rivals');
    await addGymnasts(db, league.host, [11, 12, 13]);
    await addGymnasts(db, rival, [21, 22, 23]);
    for (const week of [1, 2, 3]) {
        await putUp(db, league.host, week, 'vault', [11, 12]);
        await putUp(db, rival, week, 'vault', [21, 22]);
    }
    const page = await visit(`/leagues/${league.host.id}/leaderboard`, league.host.player);
    const first = page.getByRole('link', { name: isMobile ? /Rivals/ : /View lineup/ });
    await expect(first).toBeVisible();
    await expect(page.getByRole('region', { name: /summary/ }), 'no card above the teams').toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Choose week' }), 'the header picks the week').toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 }), 'only screen readers get the title: the header has the league').toHaveText(/^Leaderboard, /);
    await expect(page.getByRole('main'), 'the settings are on League info').not.toContainText('6 up');
    await fitsAcross(page);

    const tip = page.getByText('Tap a team to see its lineup.');
    if (!isMobile) return expect(tip).toHaveCount(0);
    await page.getByRole('button', { name: 'Close this tip' }).click();
    await expect(tip).toHaveCount(0);
    const saved = async () => (await db.query('select seen_tips from profiles where id = $1', [league.host.player.id])).rows[0].seen_tips;
    await expect.poll(saved, 'closing it is saved on the account').toContain('team-lineup-hint');
    await page.reload();
    await expect(first).toBeVisible();
    await expect(tip).toHaveCount(0);

    const otherDevice = await visit(`/leagues/${league.host.id}/leaderboard`, league.host.player);
    await expect(otherDevice.getByRole('link', { name: /Rivals/ })).toBeVisible();
    await expect(otherDevice.getByText('Tap a team to see its lineup.')).toHaveCount(0);
});
