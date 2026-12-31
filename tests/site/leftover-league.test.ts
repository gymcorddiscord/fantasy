import { addGymnasts, addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

const SHOTS = process.env.SHOTS;
const LEFT = { pool_limit: 'leftovers' };
type Db = Parameters<typeof addPlayer>[0];
const nameOf = async (db: Db, id: number): Promise<string> => (await db.query("select first_name || ' ' || last_name as n from gymnasts where id = $1", [id])).rows[0].n;

/** Another league where the host has gymnasts 1 to 5 and the player has 6 to 10. */
async function people(db: Db) {
    const host = await addPlayer(db, 'Host');
    const player = await addPlayer(db, 'Player');
    const other = await addLeague(db, host, { draft_style: 'previously_drafted' });
    const theirs = await addTeam(db, other, player);
    await addGymnasts(db, other.host, [1, 2, 3, 4, 5]);
    await addGymnasts(db, theirs, [6, 7, 8, 9, 10]);
    return { host, player };
}

test.describe('before the season', () => {
    test.use({ moment: 'preseason' });

    test('a host turns it on, and everyone can read it', async ({ visit, db }, info) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z' });
        const page = await visit(`/leagues/${league.host.id}/info?settings=league`, league.host.player);
        const settings = page.getByRole('dialog');
        await settings.getByRole('tab', { name: 'Draft', exact: true }).click();
        await settings.locator('summary', { hasText: 'Gymnasts' }).click();
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-0-off.png` });
        await settings.getByLabel('Leftover league').check();
        await expect(settings.getByText('Players can only draft from gymnasts they don’t already have on their other Gymcord Fantasy teams.')).toBeVisible();
        await settings.getByRole('link', { name: 'Request it in feedback' }).scrollIntoViewIfNeeded();
        await fitsAcross(page);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-1-settings.png` });
        await settings.getByRole('button', { name: 'Save changes' }).click();
        await expect(page.getByText('Leftover league: anyone who isn’t on your other teams. Waivers and trades follow this too.')).toBeVisible();
        const joiner = await visit(`/join/${league.join_code}`, await addPlayer(db, 'Second'));
        await expect(joiner.getByText('Leftover league: anyone who isn’t on your other teams')).toBeVisible();
        if (SHOTS) await joiner.screenshot({ path: `${SHOTS}/${info.project.name}-2-join.png`, fullPage: true });
    });

    test('a live draft leaves out your other teams, but still shows who else got them', async ({ visit, db }, info) => {
        const { host, player } = await people(db);
        const league = await addLeague(db, host, { ...LEFT, draft_style: 'live', draft_order: 'fixed', random_draft_order: false, autodraft_start_at: '2027-01-05T01:00:00Z' });
        const second = await addTeam(db, league, player);
        await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, 1, 1), ($1, 6, 2)', [league.host.id]);
        const page = await visit(`/leagues/${league.host.id}/draft`, host);
        await page.getByRole('button', { name: /^Start/ }).click();
        await page.getByRole('button', { name: 'Start now' }).click();
        const pool = page.locator('.tr-fa');
        await expect(pool.getByText('Leftover league: gymnasts on your other teams are hidden.')).toBeVisible();
        const [mine, theirs] = [await nameOf(db, 1), await nameOf(db, 6)];
        await pool.getByPlaceholder(/search/i).fill(mine);
        await expect(pool.getByRole('button', { name: `Draft ${mine}` })).toHaveCount(0);
        await pool.getByPlaceholder(/search/i).fill(theirs);
        await pool.getByRole('button', { name: `Draft ${theirs}` }).click();
        await page.locator('.ld-pickbar').getByRole('button', { name: /^Draft / }).click();
        await expect.poll(() => roster(db, league.host)).toEqual([6]);

        // The other player can take her, and the host sees the pick by name.
        const room = await visit(`/leagues/${second.id}/draft`, player);
        await room.locator('.tr-fa').getByPlaceholder(/search/i).fill(mine);
        await room.locator('.tr-fa').getByRole('button', { name: `Draft ${mine}` }).click();
        await room.locator('.ld-pickbar').getByRole('button', { name: /^Draft / }).click();
        await expect.poll(() => roster(db, second)).toEqual([1]);
        await expect(page.locator('.ld-top').getByText(mine)).toBeVisible();
        await pool.getByPlaceholder(/search/i).fill('');
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-3-live.png` });
    });

    test('changing your list in the draft room keeps the ones it hides', async ({ visit, db }) => {
        const { host, player } = await people(db);
        const league = await addLeague(db, host, { ...LEFT, draft_style: 'live', draft_order: 'fixed', random_draft_order: false, autodraft_start_at: '2027-01-05T01:00:00Z' });
        await addTeam(db, league, player);
        await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, 1, 1), ($1, 6, 2), ($1, 7, 3)', [league.host.id]);
        const page = await visit(`/leagues/${league.host.id}/draft`, host);
        await page.getByRole('button', { name: /^Start/ }).click();
        await page.getByRole('button', { name: 'Start now' }).click();
        await page.getByRole('button', { name: /^Draft list/ }).or(page.getByRole('tab', { name: /^Draft list/ })).first().click();
        const list = page.locator('.ld-listpanel');
        await expect(list).toContainText(await nameOf(db, 6));
        await expect(list).not.toContainText(await nameOf(db, 1));
        await list.getByRole('button', { name: `Number 1, ${await nameOf(db, 6)}. Type a new spot.` }).click();
        const spot = list.getByRole('textbox', { name: `New spot for ${await nameOf(db, 6)}, 1 to 2` });
        await spot.fill('2');
        await spot.press('Enter');
        const saved = async () => (await db.query('select gymnast_id::int as g from draft_list_entries where league_member_id = $1 order by rank', [league.host.id])).rows.map((r) => r.g);
        await expect.poll(async () => (await saved()).filter((g) => g !== 1)).toEqual([7, 6]);
        expect(await saved()).toContain(1);
    });

    test('the draft list says who is left out', async ({ visit, db }, info) => {
        const { host } = await people(db);
        const league = await addLeague(db, host, { ...LEFT, draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z' });
        await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, 1, 1), ($1, 6, 2)', [league.host.id]);
        const page = await visit(`/leagues/${league.host.id}`, host);
        await expect(page.getByText('1 gymnast on your list is hidden because you have her on another team, so the draft skips her.')).toBeVisible();
        await expect(page.locator('.dls__list')).toContainText(await nameOf(db, 6));
        await expect(page.locator('.dls__list')).not.toContainText(await nameOf(db, 1));
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-4-list.png` });
    });
});

test.describe('during the season', () => {
    test.use({ moment: 'season' });

    test('trade lists leave out your other teams, and host moves go by the team’s player', async ({ visit, db }, info) => {
        const { host, player } = await people(db);
        const league = await addLeague(db, host, { ...LEFT, draft_style: 'previously_drafted', trade_mode: 'waiver', roster_size: 5 });
        const second = await addTeam(db, league, player);
        await addGymnasts(db, league.host, [11, 12]);
        await addGymnasts(db, second, [13, 14]);
        const [mine, theirs] = [await nameOf(db, 1), await nameOf(db, 6)];
        const page = await visit(`/leagues/${league.host.id}/trades`, host);
        await page.getByRole('button', { name: 'Add trades' }).click();
        const wanted = page.getByRole('dialog');
        await expect(wanted.getByText('gymnasts on your other teams are hidden')).toBeVisible();
        await wanted.getByPlaceholder(/search/i).fill(mine);
        await expect(wanted.getByText(/No match in the draft pool/)).toBeVisible();
        await wanted.getByPlaceholder(/search/i).fill(theirs);
        await expect(wanted.getByRole('button', { name: new RegExp(`${theirs}$`) }).first()).toBeVisible();

        const hosting = await visit(`/leagues/${league.host.id}/trades?tab=host`, host);
        await hosting.getByRole('button', { name: 'Make a move' }).click();
        const move = hosting.getByRole('dialog');
        await move.locator('.gds-dropdown__trigger').first().click();
        await move.locator('.gds-dropdown').first().getByText(second.name).click();
        await move.getByRole('button', { name: /^2 Add/ }).click();
        await expect(move.getByText('gymnasts on this player’s other teams are hidden')).toBeVisible();
        if (SHOTS) await hosting.screenshot({ path: `${SHOTS}/${info.project.name}-5-host.png` });
        await move.getByPlaceholder(/search/i).fill(theirs);
        await expect(move.getByText(/No match in the draft pool/)).toBeVisible();
        await move.getByPlaceholder(/search/i).fill(mine);
        await expect(move.getByRole('button', { name: new RegExp(`${mine}$`) }).first()).toBeVisible();
    });
});
