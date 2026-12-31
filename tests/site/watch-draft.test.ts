import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'preseason' });

const LIVE = { draft_style: 'live', draft_order: 'snake', random_draft_order: false, roster_size: 5, up_count: 3, count_score: 2 };

/** A league with four teams and a spec link, in the lobby, or with `picks` made. */
async function setUp(db: any, settings: Record<string, unknown> = {}, picks: number | null = null) {
    const league: any = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, ...settings });
    const teams = [league.host];
    for (const name of ['Bo', 'Cy', 'Di']) teams.push(await addTeam(db, league, await addPlayer(db, name)));
    const code = league.id.toString(16).padStart(16, 'a');
    await db.query('insert into draft_watch_links (league_id, code) values ($1, $2)', [league.id, code]);
    if (picks !== null) {
        await db.query(`insert into live_drafts (league_id, phase, team_ids, turn_order, rounds, seconds, n, turn_ends_at, auto_at, started_at) values ($1, 'live', $2, 'snake', 5, 90, $3, now() + interval '80 seconds', now() + interval '80 seconds', now())`, [league.id, teams.map((t) => t.id), picks]);
        for (let n = 0; n < picks; n++) await db.query('insert into live_draft_picks (league_id, n, league_member_id, gymnast_id) values ($1, $2, $3, $4)', [league.id, n, teams[Math.floor(n / 4) % 2 ? 3 - (n % 4) : n % 4].id, n + 1]);
    }
    return { league, teams, code, fan: await addPlayer(db, 'Fan') };
}

test('someone outside the league watches: the board, the pool and every team', async ({ visit, db }) => {
    const { league, teams, code, fan } = await setUp(db, {}, 6);
    const page = await visit(`/watch/${code}`, fan);
    const top = page.getByRole('region', { name: 'On the clock' });
    await expect(top.getByText(`${teams[1].player.name} is up`)).toBeVisible();
    await expect(page.getByText('Spec mode', { exact: true })).toBeVisible();
    await expect(page.getByRole('tab', { selected: true })).toHaveText(/board/i);
    await fitsAcross(page);
    expect(await problems(page, 'Watching: board')).toEqual([]);

    // A new pick shows up by itself.
    const { rows } = await db.query('select first_name, last_name from gymnasts where id = 7');
    await db.query('insert into live_draft_picks (league_id, n, league_member_id, gymnast_id) values ($1, 6, $2, 7)', [league.id, teams[1].id]);
    await db.query('update live_drafts set n = 7 where league_id = $1', [league.id]);
    await expect(top.getByText(`${rows[0].first_name} ${rows[0].last_name}`)).toBeVisible({ timeout: 20_000 });

    // Look at who's free, but nothing to pick with.
    await page.getByRole('tab', { name: 'Draft pool' }).click();
    const first = page.locator('.tr-pick').first();
    await expect(first).toBeVisible();
    await expect(page.locator('.tr-pick__save, .tr-pick__add, .tr-pick__mark')).toHaveCount(0);
    await fitsAcross(page);
    await first.getByRole('button').last().click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('button', { name: /draft/i })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);

    // Every team, with how it's filling up, and then one of them.
    await page.getByRole('tab', { name: 'Teams' }).click();
    const list = page.locator('.wd-list li');
    await expect(list).toHaveCount(4);
    await expect(list.filter({ hasText: teams[1].player.name })).toContainText('2/5 picked');
    await expect(list.first()).toContainText(/VT \d\/3/);
    await fitsAcross(page);
    expect(await problems(page, 'Watching: teams')).toEqual([]);
    await page.getByRole('button', { name: teams[1].player.name }).click();
    await expect(page.locator('.ld-roster li')).toHaveCount(2);

    // Watching isn't being in the draft room.
    expect((await db.query('select count(*)::int as n from live_draft_seats where league_member_id = any($1)', [teams.map((t) => t.id)])).rows[0].n).toBe(0);
});

test('the page before the start turns into the draft, and hard mode hides the scores', async ({ visit, db }) => {
    // The database's clock keeps running, so a fixed time would be long past by the end of a full run, and the page then asks once a minute.
    const soon = (await db.query(`select clock_timestamp() + interval '5 minutes' as at`)).rows[0].at;
    const { league, teams, code, fan } = await setUp(db, { hard_mode: true, name: 'No Peeking', autodraft_start_at: soon });
    const page = await visit(`/watch/${code}`, fan);
    await expect(page.getByRole('heading', { name: 'No Peeking' })).toBeVisible();
    await expect(page.getByText('Spec mode', { exact: true })).toBeVisible();
    await expect(page.getByText(teams[2].player.name)).toBeVisible();
    await fitsAcross(page);
    expect(await problems(page, 'Watching: before the start')).toEqual([]);
    await db.query(`insert into live_drafts (league_id, phase, team_ids, turn_order, rounds, seconds, n, turn_ends_at, auto_at, started_at) values ($1, 'live', $2, 'snake', 5, 90, 0, now() + interval '80 seconds', now() + interval '80 seconds', now())`, [league.id, teams.map((t) => t.id)]);
    await expect(page.getByText(`${teams[0].player.name} is up`)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Scoring potential')).toHaveCount(0);
    await page.getByRole('tab', { name: 'Teams' }).click();
    await expect(page.locator('.wd-list li').first()).toHaveText(/0\/5 picked$/);
});

test('players go to their own draft room, and a link that was turned off says so', async ({ visit, db }) => {
    const { league, teams, code, fan } = await setUp(db, {}, 2);
    const mine = await visit(`/watch/${code}`, teams[1].player);
    await expect(mine).toHaveURL(new RegExp(`/leagues/${teams[1].id}/draft$`));
    await db.query('delete from draft_watch_links where league_id = $1', [league.id]);
    const page = await visit(`/watch/${code}`, fan);
    await expect(page.getByRole('heading', { name: 'This spec link doesn’t work' })).toBeVisible();
    await fitsAcross(page);
    const junk = await visit('/watch/nope', fan);
    await expect(junk.getByRole('heading', { name: 'This spec link doesn’t work' })).toBeVisible();
});

test('logged out, it asks for a login and then opens the draft', async ({ visit, db }) => {
    const { code, fan } = await setUp(db, {}, 1);
    const out = await visit(`/watch/${code}`);
    await expect(out.getByRole('heading', { name: 'Log in to watch this draft' })).toBeVisible();
    await expect(out.getByRole('button', { name: 'Log in with Discord' })).toBeVisible();
    await fitsAcross(out);
    // Discord brings people back to the front page.
    const back = await visit('/updates', fan);
    await back.evaluate((c) => localStorage.setItem('gymcord_pending_watch', c), code);
    await back.goto('/fantasy/');
    await expect(back).toHaveURL(new RegExp(`/watch/${code}$`));
    await expect(back.getByRole('region', { name: 'On the clock' })).toBeVisible();
});

test('the host creates the spec link, shares it and turns it off, and players see that it’s on', async ({ visit, db }) => {
    const league: any = await addLeague(db, await addPlayer(db, 'Hana'), LIVE);
    const bo = await addTeam(db, league, await addPlayer(db, 'Bo'));
    const host = await visit(`/leagues/${league.host.id}`, league.host.player);
    const player = await visit(`/leagues/${bo.id}`, bo.player);
    await expect(player.getByRole('region', { name: 'Live draft' })).toBeVisible();
    await expect(player.getByText(/spec link/)).toHaveCount(0);

    await host.getByRole('button', { name: 'Create a spec link' }).click();
    const box = host.getByRole('dialog', { name: 'Spec link' });
    await box.getByRole('button', { name: 'Create spec link' }).click();
    await expect(box.getByRole('textbox', { name: 'Spec link' })).toHaveValue(/#\/watch\/[0-9a-f]{16}$/);
    await fitsAcross(host);
    expect(await problems(host, 'Spec link')).toEqual([]);
    await expect(player.getByText('Gymcord members with the league host’s spec link can watch this draft.')).toBeVisible({ timeout: 20_000 });
    await expect(player.getByRole('button', { name: /spec link/i })).toHaveCount(0);

    await box.getByRole('button', { name: 'Turn off link' }).click();
    await box.getByRole('button', { name: 'Turn off', exact: true }).click();
    await expect(box.getByRole('button', { name: 'Create spec link' })).toBeVisible();
    expect((await db.query('select count(*)::int as n from draft_watch_links where league_id = $1', [league.id])).rows[0].n).toBe(0);
});

test('the host gets the spec link from the More menu on any page, until the draft is over', async ({ visit, db }, info) => {
    const league: any = await addLeague(db, await addPlayer(db, 'Hana'), LIVE);
    const bo = await addTeam(db, league, await addPlayer(db, 'Bo'));
    const host = await visit(`/leagues/${league.host.id}/info`, league.host.player);
    const more = host.getByRole('button', { name: 'More', exact: true });
    const item = host.getByRole('menuitem', { name: 'Get a spec link' });
    await more.click();
    await expect(item).toBeVisible();
    await fitsAcross(host);
    await host.screenshot({ path: info.outputPath('menu.png') });
    await item.click();
    const box = host.getByRole('dialog', { name: 'Spec link' });
    await box.getByRole('button', { name: 'Create spec link' }).click();
    await expect(box.getByRole('textbox', { name: 'Spec link' })).toHaveValue(/#\/watch\/[0-9a-f]{16}$/);
    await fitsAcross(host);
    expect(await problems(host, 'Spec link from the More menu')).toEqual([]);
    // Nothing on top of it: on phones it fills the screen, also where the header was.
    const close = box.getByRole('button', { name: /close/i });
    expect(await close.evaluate((e) => {
        const r = e.getBoundingClientRect();
        return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    })).toBe(true);
    await host.screenshot({ path: info.outputPath('dialog.png') });
    await host.keyboard.press('Escape');
    await expect(box).toHaveCount(0);
    // The same link again, not a new one.
    const { code } = (await db.query('select code from draft_watch_links where league_id = $1', [league.id])).rows[0];
    await more.click();
    await item.click();
    await expect(box.getByRole('textbox', { name: 'Spec link' })).toHaveValue(new RegExp(`/watch/${code}$`));

    const player = await visit(`/leagues/${bo.id}/info`, bo.player);
    await player.getByRole('button', { name: 'More', exact: true }).click();
    await expect(player.getByRole('menuitem', { name: 'League info' })).toBeVisible();
    await expect(player.getByRole('menuitem', { name: /spec link/i })).toHaveCount(0);

    // Not once the draft is over, and never for an autodraft.
    await db.query('update leagues set autodraft_completed_at = now() where id = $1', [league.id]);
    const auto: any = await addLeague(db, league.host.player, { ...LIVE, draft_style: 'autodraft' });
    for (const team of [league.host, auto.host]) {
        const page = await visit(`/leagues/${team.id}/info`, league.host.player);
        await page.getByRole('button', { name: 'More', exact: true }).click();
        await expect(page.getByRole('menuitem', { name: 'Copy league invite link' })).toBeVisible();
        await expect(page.getByRole('menuitem', { name: /spec link/i })).toHaveCount(0);
    }
});
