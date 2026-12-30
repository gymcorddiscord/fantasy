import { addGymnasts, addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, test } from './fixtures';

/** Pictures of each screen, when SHOTS names a folder. */
const SHOTS = process.env.SHOTS;
test.use({ moment: 'preseason' });

const nameOf = async (db: any, id: number) => (await db.query("select first_name || ' ' || last_name as n from gymnasts where id = $1", [id])).rows[0].n as string;

/** A league that has drafted: the host has 1 to 5, and the rival 11 to 15. 3 and 13 are hurt. */
async function world(db: any, settings: Record<string, unknown> = {}) {
    await db.query('update injury_draft_settings set first_season = 2027 where first_season <> 2027');
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', autodraft_completed_at: '2026-12-20T17:00:00Z', ...settings });
    const rival = await addTeam(db, league, await addPlayer(db, 'Rival'), 'Rival Team');
    // Gymnasts of its own, taken out of the draft pool at once, so other tests never see them.
    await db.query('begin');
    const ids = (
        await db.query(
            `insert into gymnasts (first_name, last_name, ncaa_team_id, class_year, injury_status, injury_note, competes_vault, competes_floor, vault_avg, floor_avg)
             select split_part(name, ' ', 1), split_part(name, ' ', 2), n, 'JR', case n when 3 then 'short_term' when 8 then 'long_term' else 'healthy' end, case n when 3 then 'Knee' when 8 then 'Achilles' end, true, true, 9.8, 9.85
               from unnest($1::text[]) with ordinality x(name, n) returning id::int`,
            [['Sena Park', 'Jo Castell', 'Tessa Marlow', 'Mai Tran', 'Ada Whitcombe', 'Kaia Voss', 'Freya Lind', 'Imani Okafor', 'Lucia Reyes-Hartwell', 'Nora Bishop']]
        )
    ).rows.map((r: any) => r.id);
    await addGymnasts(db, league.host, ids.slice(0, 5));
    await addGymnasts(db, rival, ids.slice(5));
    await db.query('update gymnasts set active = false where id = any ($1)', [ids]);
    if (!settings.draft_style) for (const [i, t] of [league.host, rival].entries()) await db.query('update league_members set draft_position = $1 where id = $2', [i + 1, t.id]);
    await db.query('commit');
    return { league, host: league.host, rival, hurt: [ids[2], ids[7]], ids };
}
const openIt = (db: any, league: any, listed: { id: number; team: number }[], order: number[]) =>
    db.query(
        `with d as (insert into injury_drafts (league_id, season_year, run_at, team_ids) values ($1, 2027, '2027-01-05T01:00:00Z', $2) returning id)
         insert into injury_draft_gymnasts (injury_draft_id, league_id, league_member_id, gymnast_id, on_list, marked) select d.id, $1, t, g, true, true from d, unnest($3::bigint[], $4::bigint[]) x(g, t)`,
        [league.id, order, listed.map((l) => l.id), listed.map((l) => l.team)]
    );

test('the host sets it up from the site’s injuries, adds someone, changes it and cancels it', async ({ visit, db }, info) => {
    const { league, host, hurt, ids } = await world(db);
    const [mine, theirs, extra] = [await nameOf(db, hurt[0]), await nameOf(db, hurt[1]), await nameOf(db, ids[0])];
    const page = await visit(`/leagues/${host.id}/trades?tab=host`, host.player);
    const shot = async (n: string) => SHOTS && page.screenshot({ path: `${SHOTS}/${info.project.name}-injury-${n}.png` });
    await expect(page.getByRole('heading', { name: 'Preseason injury draft' })).toBeVisible();
    await shot('host');
    await page.getByRole('button', { name: 'Set up' }).click();
    const dialog = page.getByRole('dialog');
    const tick = (name: string) => dialog.getByRole('button', { name: `${name} can be dropped` });
    await expect(tick(mine)).toHaveAttribute('aria-pressed', 'true');
    await expect(tick(theirs)).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.getByText('1 Injury list (2)')).toBeVisible();
    expect(await problems(page, 'setup')).toEqual([]);
    await shot('list');

    // Any mix of the three: only long term, then short term too, then a name on top.
    const kind = (name: RegExp) => dialog.getByRole('checkbox', { name });
    await kind(/^Short term/).click();
    await expect(tick(mine)).toHaveCount(0);
    await expect(dialog.getByText('1 Injury list (1)')).toBeVisible();
    await kind(/^Long term/).click();
    await expect(dialog.getByText('Check at least one kind of injury, or add gymnasts by name.')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Next' })).toBeDisabled();
    await kind(/^Short term/).click();
    await expect(tick(mine)).toHaveAttribute('aria-pressed', 'true');
    await kind(/by name$/).click();
    const box = dialog.getByLabel('Gymnast names, one per line');
    await expect(box).toHaveValue('');
    await box.fill(`${extra}\nWren Adairquist`);
    await expect(dialog.getByText('Nobody in this league has Wren Adairquist. Check the spelling or remove the name.')).toBeVisible();
    await expect(tick(extra)).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.getByText('Not marked injured')).toBeVisible();
    await shot('own');
    await dialog.getByRole('button', { name: 'Next' }).click();
    await expect(dialog.getByText('Mon, Jan 4').or(dialog.getByText('Jan 5')).first()).toBeVisible();
    await shot('run');
    await dialog.getByText('Pick order').click();
    await expect(dialog.getByText('Teams pick in reverse draft order')).toBeVisible();
    await expect(dialog.locator('.ls-order__name').first()).toHaveText('Rival Team');
    await dialog.getByRole('button', { name: 'Open to the league' }).click();
    await expect(page.getByText('2 gymnasts can be dropped. No trades yet.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Make a move' })).toBeDisabled();
    await shot('open');
    await fitsAcross(page);

    // Changing it: the ones who are on the list are ticked, and so is the choice to leave someone off.
    await page.getByRole('button', { name: 'Edit' }).click();
    await expect(tick(extra)).toHaveAttribute('aria-pressed', 'true');
    await expect(kind(/^Short term/)).toBeChecked();
    await expect(kind(/^Long term/)).not.toBeChecked();
    await expect(box).toHaveValue(extra);
    await expect(tick(theirs)).toHaveCount(0);
    await kind(/^Long term/).click();
    await expect(tick(theirs)).toHaveAttribute('aria-pressed', 'true');
    await kind(/^Long term/).click();
    await tick(extra).click();
    await dialog.getByRole('button', { name: 'Next' }).click();
    await dialog.getByText('Pick order').click();
    const first = await dialog.locator('.ls-order__name').first().textContent();
    await dialog.getByRole('button', { name: `Move ${first} down` }).click();
    await expect(dialog.getByText('Teams pick in reverse draft order')).toHaveCount(0);
    await shot('edit');
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('1 gymnast can be dropped')).toBeVisible();
    await page.getByRole('button', { name: 'History' }).or(page.getByText('History', { exact: true })).first().click();
    await expect(page.getByText(`Taken off the injury list: ${extra}. The pick order is new.`)).toBeVisible();
    await page.getByText('Host', { exact: true }).first().click();
    await page.getByRole('button', { name: 'Cancel it' }).click();
    await dialog.getByRole('button', { name: 'Cancel injury draft' }).click();
    await expect(page.getByRole('button', { name: 'Set up' })).toBeVisible();
    expect((await db.query('select status from injury_drafts where league_id = $1', [league.id])).rows).toEqual([{ status: 'cancelled' }]);
});

for (const is_playing of [true, false])
    test(`a note on Lineups tells the host about it until they close it (${is_playing ? 'playing' : 'only hosting'})`, async ({ visit, db }, info) => {
        const { host, rival, hurt } = await world(db);
        if (!is_playing) await db.query(`set session_replication_role = replica; update league_members set is_playing = false where id = ${host.id}; set session_replication_role = origin`);
        // Only once someone in the league is out long term. A short injury isn't enough.
        await db.query("update gymnasts set injury_status = 'short_term' where id = $1", [hurt[1]]);
        const page = await visit(`/leagues/${host.id}/lineups`, host.player);
        const note = page.getByRole('heading', { name: 'Preseason injury draft' });
        await expect(page.getByText('Trades', { exact: true }).first()).toBeVisible();
        await page.waitForLoadState('networkidle');
        await expect(note).toHaveCount(0);
        await db.query("update gymnasts set injury_status = 'long_term' where id = $1", [hurt[1]]);
        await page.reload();
        await expect(note).toBeVisible();
        await expect(note).toHaveCount(1);
        if (SHOTS && is_playing) await page.screenshot({ path: `${SHOTS}/${info.project.name}-injury-note.png` });
        // The names of gymnasts on a bye week are gray on purpose, and not part of this.
        expect((await problems(page, 'host note')).filter((p) => !p.includes('data-gymnast-id'))).toEqual([]);
        await fitsAcross(page);
        await page.getByRole('link', { name: 'Set it up' }).click();
        await expect(page.getByRole('button', { name: 'Set up' })).toBeVisible();
        await page.goBack();
        const saved = page.waitForResponse(/mark_tips_seen/);
        await page.getByRole('button', { name: 'Close this note' }).click();
        await expect(note).toHaveCount(0);
        await saved;
        await page.reload();
        await expect(page.getByText('Trades', { exact: true }).first()).toBeVisible();
        await page.waitForLoadState('networkidle');
        await expect(note).toHaveCount(0);
        // Not for the other players.
        const theirs = await visit(`/leagues/${rival.id}/lineups`, rival.player);
        await expect(theirs.getByText('Trades', { exact: true }).first()).toBeVisible();
        await theirs.waitForLoadState('networkidle');
        await expect(theirs.getByRole('heading', { name: 'Preseason injury draft' })).toHaveCount(0);
    });

for (const trade_mode of ['waiver', 'none'])
    test(`players line up trades with backups, and see how they went (trades: ${trade_mode})`, async ({ visit, db }, info) => {
        const { league, host, rival, hurt } = await world(db, { trade_mode });
        await openIt(db, league, [{ id: hurt[0], team: host.id }, { id: hurt[1], team: rival.id }], [host.id, rival.id]);
        const [a, b, theirs] = [await nameOf(db, 1), await nameOf(db, 2), await nameOf(db, hurt[1])];
        const page = await visit(`/leagues/${rival.id}`, rival.player);
        const shot = async (n: string) => SHOTS && trade_mode === 'waiver' && page.screenshot({ path: `${SHOTS}/${info.project.name}-injury-${n}.png` });
        await expect(page.getByRole('heading', { name: 'The injury draft is open' })).toBeVisible();
        await expect(page.getByText('You can replace 1 injured gymnast from the draft pool.')).toBeVisible();
        await shot('lineups');
        await page.getByRole('link', { name: 'Go to your trade list' }).click();
        await expect(page.getByText(`You can replace ${theirs} from the draft pool.`)).toBeVisible();
        await expect(page.getByText('You\'re 2nd in line')).toBeVisible();
        await shot('empty');

        const dialog = page.getByRole('dialog');
        const choose = async (name: string) => {
            await dialog.getByPlaceholder(/search/i).fill(name);
            await dialog.locator('.tr-pick:visible', { hasText: name }).locator('.tr-pick__hit').click({ position: { x: 8, y: 20 } });
        };
        await page.getByRole('button', { name: 'Add trades' }).click();
        await expect(dialog.getByText('You have 1 injured gymnast to replace. Try to pick 2 or more')).toBeVisible();
        await page.waitForTimeout(400); // the pop-up has faded in
        await shot('add');
        await choose(a);
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        // Only the one on the list, and no open spot.
        await expect(dialog.locator('.tr-pick:visible')).toHaveCount(1);
        await dialog.locator('.tr-pick:visible .tr-pick__hit').click({ position: { x: 8, y: 20 } });
        await shot('drop');
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        await shot('order');
        await dialog.getByRole('button', { name: 'Submit list' }).click();

        await expect(page.getByText(`You only have one pick for ${theirs}. If another team gets ${a}, you keep Imani.`)).toBeVisible();
        await shot('nudge');
        await page.getByRole('button', { name: 'Add a backup' }).click();
        await expect(dialog.getByText(`Pick a backup or two for ${theirs}.`)).toBeVisible();
        await choose(b);
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        await expect(dialog.locator('.tr-pick:visible.tr-pick--on')).toHaveCount(1); // already chosen to go
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        await dialog.getByRole('button', { name: 'Submit list' }).click();
        await expect(page.locator('.tr-claim')).toHaveCount(2);
        await expect(page.getByText('You only have one pick')).toHaveCount(0);
        await page.getByText('Injury list', { exact: true }).click();
        await expect(page.locator('.ij-list').getByText(theirs)).toBeVisible();
        await shot('player');
        expect(await problems(page, 'injury draft')).toEqual([]);
        await fitsAcross(page);

        // The host's team is first in line and takes her first choice.
        await db.query('insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank) values ($1, $2, 1, $3, 1)', [league.id, host.id, hurt[0]]);
        await db.query("update injury_drafts set run_at = now() - interval '1 minute' where league_id = $1", [league.id]);
        await db.query('select run_injury_draft(id) from injury_drafts where league_id = $1', [league.id]);
        expect(await roster(db, rival)).toContain(2);
        await page.reload();
        await expect(page.getByRole('heading', { name: 'The injury draft is done' })).toBeVisible();
        await expect(page.getByText('1 gymnast joined your team.')).toBeVisible();
        await expect(page.getByText('She went to Host Team')).toBeVisible();
        await shot('done');
        await page.getByText('History', { exact: true }).first().click();
        await expect(page.locator('.tr-tx', { hasText: 'Injury draft' })).toHaveCount(2);
        await shot('history');
    });

test('rosters can’t change while it’s open in a league that drafted elsewhere', async ({ visit, db }) => {
    const { league, host, rival, hurt } = await world(db, { draft_style: 'previously_drafted', autodraft_completed_at: null, roster_size: 8 });
    const page = await visit(`/leagues/${rival.id}`, rival.player);
    const add = page.getByRole('button', { name: 'Add gymnasts' });
    await expect(add).toBeVisible();
    await openIt(db, league, [{ id: hurt[0], team: host.id }], [host.id, rival.id]);
    await page.reload();
    await expect(page.getByText(/Nobody can add or drop gymnasts until it runs/)).toBeVisible();
    await expect(add).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Remove/ })).toHaveCount(0);
    await page.getByRole('link', { name: 'Go to Trades' }).click();
    await expect(page.getByText('None of your gymnasts are on the injury list')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add trades' })).toHaveCount(0);
});
