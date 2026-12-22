import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { expect, test } from './fixtures';

test.use({ moment: 'preseason' });

test('two people draft together, start to finish', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2026-12-28T17:00:00Z', up_count: 2, count_score: 1 });
    const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    const hana = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    const jo = await visit(`/leagues/${other.id}/draft`, other.player);
    await expect(jo.getByRole('button', { name: 'Start the draft' })).toHaveCount(0);
    await expect(hana.getByText('2 of 2 players are here')).toBeVisible();
    await hana.getByRole('button', { name: 'Start the draft' }).click();

    const picked = async () => Number((await db.query('select n from live_drafts where league_id = $1', [league.id])).rows[0].n);
    // Snake order for two teams, five rounds.
    for (const [n, seat] of [0, 1, 1, 0, 0, 1, 1, 0, 0, 1].entries()) {
        const page = seat ? jo : hana;
        await expect(page.getByRole('region', { name: 'On the clock' }).getByText('Your pick')).toBeVisible();
        await page.getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).first().click();
        await page.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
        await expect.poll(picked).toBe(n + 1);
    }
    for (const page of [hana, jo]) await expect(page.getByText(/draft (is )?(done|complete|over)|your team/i).first()).toBeVisible();
    expect(await roster(db, league.host)).toHaveLength(5);
    expect(await roster(db, other)).toHaveLength(5);
});
