import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, popupsClosed, test } from './fixtures';

const shot = (page: any, name: string, info: any) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-${name}.png`, fullPage: !name.startsWith('d-') });

/** Ann (gymnasts 1 to 4) and Bea (5 to 8, and 9 who joined this week) are partners in a league hosted by someone else. */
async function pair(db: any, settings: object = {}) {
    const l = await addLeague(db, await addPlayer(db, 'Host'), { format: 'duel', ...settings });
    const ann = await addTeam(db, l, await addPlayer(db, 'Ann'));
    const bea = await addTeam(db, l, await addPlayer(db, 'Bea'));
    await addGymnasts(db, ann, [1, 2, 3, 4]);
    await addGymnasts(db, bea, [5, 6, 7, 8]);
    await db.query(`update roster_gymnasts set created_at = '2027-01-02' where league_id = $1`, [l.id]);
    await addGymnasts(db, bea, [9]);
    await db.query('delete from league_transactions where league_id = $1', [l.id]);
    await db.query(`select set_config('gymcord.groups', 'on', false)`);
    await db.query('update league_members set group_no = 1 where id in ($1, $2)', [ann.id, bea.id]);
    await db.query(`select set_config('gymcord.groups', '', false)`);
    return { l, ann, bea };
}
const nameOf = async (db: any, id: number) => (await db.query(`select first_name || ' ' || last_name as n from gymnasts where id = $1`, [id])).rows[0].n as string;
const tab = (page: any, name: string | RegExp) => page.locator('.tr-tabs').getByRole('tab', { name, exact: typeof name === 'string' });

test('one partner asks, the other says yes, and both teams change', async ({ visit, db }, info) => {
    const { ann, bea } = await pair(db);
    await putUp(db, ann, 4, 'vault', [2]);
    const [mine, theirs, fresh] = [await nameOf(db, 2), await nameOf(db, 6), await nameOf(db, 9)];

    const a = await visit(`/leagues/${ann.id}/trades`, ann.player);
    await tab(a, 'Partner').click();
    await expect(a.getByRole('heading', { name: `Swap with ${bea.player.name}` })).toBeVisible();
    await fitsAcross(a);
    await shot(a, 'start', info);
    await a.getByRole('button', { name: 'Pick the gymnasts' }).click();
    const d = a.getByRole('dialog');
    await expect(d.getByRole('button', { name: `Pick ${theirs}` })).toBeVisible();
    await expect(d.getByRole('button', { name: `Pick ${fresh}` })).toHaveCount(0);
    await expect(d.getByText(`${fresh} joined this week, so she can’t be swapped until Week 4 locks.`)).toBeVisible();
    await expect(d.getByRole('button', { name: 'Next' })).toBeDisabled();
    await d.getByRole('button', { name: `Pick ${theirs}` }).click();
    await shot(a, 'd-get', info);
    await d.getByRole('button', { name: 'Next' }).click();
    await d.getByRole('button', { name: `Pick ${mine}` }).click();
    await shot(a, 'd-give', info);
    expect(await problems(a, 'picking')).toEqual([]);
    await d.getByRole('button', { name: `Ask ${bea.player.name}` }).click();
    await expect(a.getByRole('heading', { name: `Waiting for ${bea.player.name}` })).toBeVisible();
    await fitsAcross(a);
    await shot(a, 'sent', info);

    const b = await visit(`/leagues/${bea.id}/trades`, bea.player);
    await tab(b, 'Partner (1)').click();
    await expect(b.getByRole('heading', { name: `${ann.player.name} wants to swap` })).toBeVisible();
    await fitsAcross(b);
    await shot(b, 'swap-asked', info);
    expect(await problems(b, 'asked')).toEqual([]);
    await b.getByRole('button', { name: 'Swap them' }).click();
    await shot(b, 'd-confirm', info);
    await b.getByRole('dialog').getByRole('button', { name: 'Yes, swap them' }).click();
    await expect(b.getByRole('heading', { name: 'You two swapped this week' })).toBeVisible();
    await expect(b.getByText(`You got ${mine} and gave up ${theirs}.`)).toBeVisible();
    await fitsAcross(b);
    await shot(b, 'done', info);
    await expect(tab(b, 'Partner')).toBeVisible();
    await tab(b, 'History').click();
    await expect(b.locator('.tr-tx')).toHaveCount(1);
    await expect(b.locator('.tr-tx').getByText('Partner swap')).toHaveCount(1);
    await shot(b, 'history', info);
    expect((await db.query('select league_member_id::int as m from roster_gymnasts where gymnast_id in (2, 6) and league_id = $1 order by gymnast_id', [ann.leagueId])).rows.map((r) => r.m)).toEqual([bea.id, ann.id]);
});

test('a no lets them ask again, and taking it back works', async ({ visit, db }, info) => {
    const { ann, bea } = await pair(db);
    const ask = (give: number, get: number) => db.query('insert into partner_swaps (league_id, from_member_id, to_member_id, give_id, get_id, season_year, week_number) values ($1, $2, $3, $4, $5, 2027, 4)', [ann.leagueId, ann.id, bea.id, give, get]);
    await ask(1, 5);
    const b = await visit(`/leagues/${bea.id}/trades`, bea.player);
    await tab(b, 'Partner (1)').click();
    await b.getByRole('button', { name: 'No thanks' }).click();
    await expect(b.getByRole('heading', { name: `Swap with ${ann.player.name}` })).toBeVisible();
    const a = await visit(`/leagues/${ann.id}/trades`, ann.player);
    await tab(a, 'Partner').click();
    await expect(a.getByText(`${bea.player.name} said no to ${await nameOf(db, 5)} for ${await nameOf(db, 1)}.`)).toBeVisible();
    await shot(a, 'declined', info);
    await ask(3, 7);
    await popupsClosed(a);
    await a.reload();
    await tab(a, 'Partner').click();
    await a.getByRole('button', { name: 'Withdraw' }).click();
    await expect(a.getByRole('button', { name: 'Pick the gymnasts' })).toBeVisible();
    await expect(a.getByText('said no')).toHaveCount(0);
});

test('the host can turn it off in League settings, and the rules say so', async ({ visit, db }, info) => {
    const { l, ann } = await pair(db);
    const a = await visit(`/leagues/${ann.id}/trades`, ann.player);
    await expect(tab(a, /^Partner/)).toBeVisible();

    const page = await visit(`/leagues/${l.host.id}/info`, l.host.player);
    const rule = page.getByText('After Week 1 locks, partners can swap one gymnast for another, once a week.');
    await expect(rule).toBeVisible();
    await shot(page, 'info', info);
    await page.getByRole('button', { name: 'Edit league settings' }).click();
    const d = page.getByRole('dialog');
    await d.getByRole('tab', { name: 'Trades', exact: true }).click();
    const box = d.getByRole('checkbox', { name: /^Let partners swap one gymnast for another/ });
    await expect(box).toBeChecked();
    await d.getByRole('checkbox', { name: 'No trades' }).check();
    await expect(box).toHaveCount(0);
    await d.getByRole('checkbox', { name: 'Waiver wire', exact: true }).check();
    await box.scrollIntoViewIfNeeded();
    await shot(page, 'd-setting', info);
    await box.uncheck();
    await d.getByRole('button', { name: 'Save changes' }).click();
    await expect(d).toHaveCount(0);
    await expect(rule).toHaveCount(0);
    await a.reload();
    await expect(tab(a, 'History')).toBeVisible();
    await expect(tab(a, /^Partner/)).toHaveCount(0);
    expect((await db.query('select partner_swaps from leagues where id = $1', [l.id])).rows[0].partner_swaps).toBe(false);
});

test.describe('before the season', () => {
    test.use({ moment: 'preseason' });
    test('the Partner tab says when swaps open', async ({ visit, db }, info) => {
        const { ann } = await pair(db);
        const a = await visit(`/leagues/${ann.id}/trades`, ann.player);
        await tab(a, 'Partner').click();
        await expect(a.getByRole('heading', { name: 'Partner swaps open after Week 1 locks' })).toBeVisible();
        await fitsAcross(a);
        await shot(a, 'preseason', info);
    });
});
