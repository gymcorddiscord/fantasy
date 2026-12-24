import { addGymnasts, addLeague, addPlayer, putUp } from '../lib/world.mjs';
import { expect, test } from './fixtures';

test.use({ moment: 'season' });

test('Select top puts up the best who can compete, and Undo brings the old picks back', async ({ visit, db, isMobile }) => {
    // The two screen sizes share a database, so each has its own gymnasts to change.
    const [injured, noVault, ...others] = [0, 1, 2, 3, 4, 5, 6].map((i) => (isMobile ? 201 : 211) + i);
    const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 7, up_count: 3, count_score: 2 });
    await addGymnasts(db, host, [injured, noVault, ...others]);
    await db.query(`update gymnasts set injury_status = 'short_term' where id = $1`, [injured]);
    await db.query('update gymnasts set competes_vault = false where id = $1', [noVault]);
    await db.query(`delete from scores where gymnast_id = $1 and event = 'vault' and season_year = 2027`, [noVault]);
    // Week 4 is open. The best on each event, worked out in the database from the weeks played so far.
    const best = async (event: string, skip: number[]) =>
        (await db.query(
            `select gymnast_id::int as id from scores where season_year = 2027 and week_number <= 3 and event = $1 and gymnast_id = any($2) and gymnast_id <> all($3)
              group by 1 order by avg(score) desc, 1 limit 3`, [event, [injured, noVault, ...others], skip])).rows.map((r) => r.id).sort();
    const up = async (event: string) =>
        (await db.query('select gymnast_id::int as id from lineup_selections where league_member_id = $1 and week_number = 4 and event = $2 order by 1', [host.id, event])).rows.map((r) => r.id);
    const topVault = await best('vault', [injured, noVault]);
    await putUp(db, host, 4, 'vault', [others.find((id) => !topVault.includes(id))!, injured]);
    await putUp(db, host, 4, 'bars', [others[4]]);
    const before = { vault: await up('vault'), bars: await up('bars') };

    const page = await visit(`/leagues/${host.id}/lineups`, host.player);
    await page.locator('.lu-toolbar .gds-dropdown__trigger').click();
    await page.getByRole('option', { name: 'Average', exact: true }).click();
    await page.getByRole('button', { name: 'Lineup options' }).click();
    await page.getByRole('menuitem').first().click();
    await expect.poll(() => up('vault')).toEqual(topVault);
    // Phones pick for the open event only, computers for all four.
    expect(await up('bars')).toEqual(isMobile ? before.bars : await best('bars', [injured]));
    await expect(page.getByText(isMobile ? 'Put up your top 3 on vault, by average.' : 'Put up your top 3 on vault, bars, beam, and floor, by average.')).toBeVisible();

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => up('vault')).toEqual(before.vault);
    expect(await up('bars')).toEqual(before.bars);
    await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
});

test('Select top says when it can’t fill every spot, and isn’t offered once a week is locked', async ({ visit, db }) => {
    const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 6, up_count: 5, count_score: 2 });
    await addGymnasts(db, host, [221, 222, 223, 224, 225, 226]);
    await db.query(`update gymnasts set injury_status = 'short_term' where id in (224, 225, 226)`);
    const page = await visit(`/leagues/${host.id}/lineups`, host.player);
    await page.getByRole('button', { name: 'Lineup options' }).click();
    await page.getByRole('menuitem', { name: /^Select top 5 on/ }).click();
    await expect(page.getByText(/^Put up 3 on vault.*The rest are injured/)).toBeVisible();
    await page.goto(`/fantasy/#/leagues/${host.id}/lineups/3`);
    await expect(page.locator('.lu-ribbon__score')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Lineup options' })).toHaveCount(0);
});

test('With a spot for everyone, one choice puts them all up, freshmen without scores and injured gymnasts too', async ({ visit, db }) => {
    const ids = [227, 228, 229];
    const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5, up_count: 5, count_score: 2 });
    await addGymnasts(db, host, ids);
    await db.query(`update gymnasts set injury_status = 'short_term' where id = 228`);
    await db.query('update gymnasts set competes_vault = false, competes_bars = false, competes_beam = false, competes_floor = false, vault_avg = null, bars_avg = null, beam_avg = null, floor_avg = null where id = 229');
    await db.query('delete from scores where gymnast_id = 229');
    const up = async () => Number((await db.query('select count(*) from lineup_selections where league_member_id = $1 and week_number = 4', [host.id])).rows[0].count);

    const page = await visit(`/leagues/${host.id}/lineups`, host.player);
    await page.getByRole('button', { name: 'Lineup options' }).click();
    await page.getByRole('menuitem', { name: 'Put everyone up' }).click();
    await expect(page.getByText('Everyone is up on all four events.')).toBeVisible();
    await expect.poll(up).toBe(12);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(up).toBe(0);
});

test('A short roster in a league where you choose still gets Select top', async ({ visit, db }) => {
    const { host } = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 7, up_count: 3, count_score: 2 });
    await addGymnasts(db, host, [121, 122]);
    const page = await visit(`/leagues/${host.id}/lineups`, host.player);
    await page.getByRole('button', { name: 'Lineup options' }).click();
    await expect(page.getByRole('menuitem', { name: /^Select top 3 on/ })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Put everyone up' })).toHaveCount(0);
});
