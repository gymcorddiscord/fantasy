import { addGymnasts, addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

const SHOTS = process.env.SHOTS;
test.use({ moment: 'preseason' });

test('a host fills open spots with placeholders', async ({ visit, db }, info) => {
    const shot = async (page: any, name: string) => SHOTS && page.screenshot({ path: `${SHOTS}/${info.project.name}-${name}.png` });
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'previously_drafted', trade_mode: 'none', roster_size: 6 });
    const short = await addTeam(db, league, await addPlayer(db, 'Sam'), 'Beam Team');
    const other = await addTeam(db, league, await addPlayer(db, 'Alex'), 'Vault Vixens');
    await addGymnasts(db, league.host, [1, 2, 3, 4, 5, 6]);
    await addGymnasts(db, short, [11, 12, 13, 14]);
    await addGymnasts(db, other, [21, 22, 23, 24, 25]);

    const before = await visit(`/leagues/${short.id}`, short.player);
    await expect(before.getByRole('heading', { name: '4 of 6 gymnasts' })).toBeVisible();
    await expect(before.getByRole('button', { name: 'Add gymnasts' })).toBeVisible();

    const page = await visit(`/leagues/${league.host.id}/info?settings=league`, league.host.player);
    const settings = page.getByRole('dialog');
    await settings.getByRole('tab', { name: 'Draft', exact: true }).click();
    await settings.getByLabel(/Our draft is finished/).check();
    await expect(settings.getByText('Placeholders: Beam Team 2, Vault Vixens 1.')).toBeVisible();
    await fitsAcross(page);
    await shot(page, '1-settings');
    await settings.getByRole('button', { name: 'Save changes' }).click();
    const rule = page.getByText('a placeholder takes her spot');
    await expect(rule).toBeVisible();
    await rule.scrollIntoViewIfNeeded();
    await shot(page, '2-info');

    const mine = await visit(`/leagues/${short.id}`, short.player);
    await expect(mine.getByRole('heading', { name: '6 of 6 gymnasts' })).toBeVisible();
    await expect(mine.getByText('You have 2 placeholders')).toBeVisible();
    await expect(mine.getByRole('listitem').filter({ hasText: /^Placeholder$/ })).toHaveCount(2);
    await expect(mine.getByRole('button', { name: 'Add gymnasts' })).toHaveCount(0);
    await expect(mine.getByRole('button', { name: /^Remove/ })).toHaveCount(0);
    await fitsAcross(mine);
    await shot(mine, '3-roster');
    await mine.goto(`/fantasy/#/leagues/${short.id}/trades`);
    await expect(mine.getByText('Rosters are locked for the season.')).toBeVisible();
    await mine.getByRole('tab', { name: 'History' }).click();
    await expect(mine.getByText(/filled open spots with placeholders and locked rosters/)).toBeVisible();
    expect(await roster(db, short)).toEqual([11, 12, 13, 14]);
    await mine.goto(`/fantasy/#/leagues/${short.id}/lineups`);
    const row = mine.locator('.lu-row--placeholder');
    await expect(row).toContainText('Placeholder × 2');
    await expect(row.getByRole('button')).toHaveCount(0);
    await row.scrollIntoViewIfNeeded();
    await fitsAcross(mine);
    await shot(mine, '4-lineups');

    // A pick makes a team after all: the host adds her, and she takes a placeholder's spot.
    const host = await visit(`/leagues/${league.host.id}/trades?tab=host`, league.host.player);
    await expect(host.getByRole('button', { name: 'Make a move' })).toBeVisible();
    await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: league.host.player.id, role: 'authenticated' })]);
    await db.query('select commissioner_roster_move($1, $2, $3)', [league.id, JSON.stringify([{ gymnast_id: 15, from_member_id: null, to_member_id: short.id }]), 'Made a team']);
    await mine.goto(`/fantasy/#/leagues/${short.id}`);
    await expect(mine.getByRole('listitem').filter({ hasText: /^Placeholder$/ })).toHaveCount(1);
    await expect(mine.getByRole('heading', { name: '6 of 6 gymnasts' })).toBeVisible();

    const joiner = await visit(`/join/${league.join_code}`, await addPlayer(db, 'Late'));
    await expect(joiner.getByText(/The draft is finished. Ask the league host/)).toBeVisible();
});
