import { GYMCORD_RANKING, gymcordList } from '../../frontend/src/lib/gymcordList';
import { addLeague, addPlayer } from '../lib/world.mjs';
import { expect, test } from './fixtures';

test.use({ moment: 'preseason' });

test('starting with the Gymcord list saves its healthy gymnasts in order', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z' });
    const { rows } = await db.query("select id::int from gymnasts where active and injury_status = 'healthy' and id = any($1)", [GYMCORD_RANKING]);
    const healthy = new Set(rows.map((r: { id: number }) => r.id));
    const expected = gymcordList((id) => healthy.has(id));
    expect(expected.length).toBeGreaterThan(5);

    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    await page.getByRole('button', { name: 'Gymcord list', exact: true }).click();
    const saved = async () => (await db.query('select gymnast_id::int as id from draft_list_entries where league_member_id = $1 order by rank', [league.host.id])).rows.map((r: { id: number }) => r.id);
    await expect.poll(saved).toEqual(expected);
    // Everyone's on the list now, so there's nothing left to add.
    await expect(page.getByRole('button', { name: /Gymcord list/ })).toHaveCount(0);
});
