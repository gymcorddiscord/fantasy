import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'preseason' });

const shot = async (page: import('@playwright/test').Page, name: string) => void (process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-${name}.png` })));
const fill = (db: any, member: number, n: number) => db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) select $1, id, row_number() over (order by id) from (select id from gymnasts where active order by id limit $2) g', [member, n]);

test('an autodraft suggests how long a draft list should be, until it is that long', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'autodraft', roster_size: 5, max_teams: 8, autodraft_start_at: '2027-01-05T01:00:00Z' });
    const jo = await addTeam(db, league, await addPlayer(db, 'Jo'));
    // 8 teams of 5 draft 40: half of that and 5 more is 25, rounded up.
    const goal = 'With up to 8 teams, a list of about 30 gymnasts should be enough.';
    const empty = await visit(`/leagues/${jo.id}`, jo.player);
    await expect(empty.getByText(goal)).toBeVisible();
    await fitsAcross(empty);
    await shot(empty, 'goal-empty');

    await fill(db, jo.id, 12);
    const some = await visit(`/leagues/${jo.id}`, jo.player);
    await expect(some.locator('.dls__count')).toHaveText('12');
    await expect(some.getByText(goal)).toBeVisible();
    await fitsAcross(some);
    await shot(some, 'goal-some');
    await some.getByRole('button', { name: 'Add gymnasts' }).click();
    // On phones the pop-up is only for adding, and the note is on the page under it.
    await expect(some.getByRole('dialog').getByText(goal)).toHaveCount(test.info().project.name === 'phone' ? 0 : 1);
    await shot(some, 'goal-pop-up');

    await db.query('delete from draft_list_entries where league_member_id = $1', [jo.id]);
    await fill(db, jo.id, 30);
    const long = await visit(`/leagues/${jo.id}`, jo.player);
    await expect(long.locator('.dls__count')).toHaveText('30');
    await expect(long.getByText('should be enough')).toHaveCount(0);
});

test('a live draft has no such note', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'live', max_teams: 8, autodraft_start_at: '2027-01-05T01:00:00Z' });
    const page = await visit(`/leagues/${league.host.id}`, league.host.player);
    await expect(page.getByRole('button', { name: 'Pick my own' })).toBeVisible();
    await expect(page.getByText('should be enough')).toHaveCount(0);
});
