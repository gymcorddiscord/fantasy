import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

/** Taps a download button and reads the file. None of the made-up names have commas. */
async function download(page: Page, name: string, role: 'button' | 'menuitem' = 'button') {
    const waiting = page.waitForEvent('download');
    await page.getByRole(role, { name }).click();
    const file = await waiting;
    const [head, ...rows] = (await readFile(await file.path(), 'utf8')).replace('\uFEFF', '').trimEnd().split('\r\n').map((r) => r.split(','));
    return { fileName: file.suggestedFilename(), head, rows };
}

test('Gymnast stats downloads the whole list, as filtered and sorted', async ({ visit, db }) => {
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    const count = async () => Number((await page.locator('.results-count').innerText()).match(/^\d+/)![0]);
    const button = 'Download as a spreadsheet';
    const menu = () => page.getByRole('button', { name: 'More options' }).click();
    await menu();
    const all = await download(page, button, 'menuitem');
    expect(all.fileName).toMatch(/^gymnast-stats-2026-\d{4}-\d\d-\d\d\.csv$/);
    expect(all.head.slice(0, 2)).toEqual(['Name', 'School']);
    expect(all.head).toEqual(expect.arrayContaining(['VT NQS', 'FX Season high', 'AA Average', 'Total 9.9+ scores']));
    expect(all.head.join()).not.toContain('training');
    expect(all.rows).toHaveLength(await count());
    await expect(page.getByText(`Saved ${all.rows.length} gymnasts as a spreadsheet`)).toBeVisible();
    await fitsAcross(page);

    const school = all.rows[0][1];
    await page.getByRole('searchbox', { name: 'Search gymnasts or schools' }).fill(school);
    await expect.poll(count).toBeLessThan(all.rows.length);
    await menu();
    const some = await download(page, button, 'menuitem');
    expect(some.rows).toHaveLength(await count());
    const shown = await page.locator('.gt-g__open').allInnerTexts();
    expect(some.rows.slice(0, shown.length).map((r) => r[0])).toEqual(shown.map((n) => n.trim()));

    await page.getByRole('searchbox', { name: 'Search gymnasts or schools' }).fill('zzyzx');
    await menu();
    await expect(page.getByRole('menuitem', { name: button })).toBeDisabled();
});

test('Trades downloads the draft pool without anyone on a team', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5, up_count: 3, count_score: 2 });
    const rival = await addTeam(db, league, await addPlayer(db, 'Rival'), 'Rival Team');
    await addGymnasts(db, league.host, [11, 12, 13]);
    const page = await visit(`/leagues/${league.host.id}/trades`, league.host.player);
    const button = 'Download the draft pool';
    await expect(page.getByRole('button', { name: button })).toBeVisible();
    // Taken after the page opened, so it has to look again.
    await addGymnasts(db, rival, [14]);
    const { rows: [{ free }] } = await db.query('select count(*)::int as free from gymnasts where active and id not in (11, 12, 13, 14)');
    const { rows: [her] } = await db.query(`select first_name || ' ' || last_name as name from gymnasts where id = 14`);
    const file = await download(page, button);
    expect(file.fileName).toContain('draft-pool');
    expect(file.rows).toHaveLength(free);
    const { rows: [{ same }] } = await db.query(`select count(*)::int as same from gymnasts where active and id not in (11, 12, 13, 14) and first_name || ' ' || last_name = $1`, [her.name]);
    expect(file.rows.filter((r) => r[0] === her.name)).toHaveLength(same);
    await fitsAcross(page);
});

test('the More menu downloads your roster from any league page, only names and schools, in your own order', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { roster_size: 5, up_count: 3, count_score: 2 });
    const rival = await addTeam(db, league, await addPlayer(db, 'Rival'), 'Rival Team');
    const none = await addTeam(db, league, await addPlayer(db, 'Empty'), 'Empty Team');
    await addGymnasts(db, league.host, [13, 11, 12]);
    await addGymnasts(db, rival, [14]);
    const { rows } = await db.query(`select g.first_name || ' ' || g.last_name as name, t.short_name as school from gymnasts g join ncaa_teams t on t.id = g.ncaa_team_id where g.id in (11, 12, 13) order by array_position(array[13, 11, 12], g.id::int)`);
    const more = (p: Page) => p.getByRole('button', { name: 'More', exact: true }).click();
    const page = await visit(`/leagues/${league.host.id}/leaderboard`, league.host.player);
    await more(page);
    const file = await download(page, 'Download roster', 'menuitem');
    expect(file.fileName).toMatch(/^host-team-roster-\d{4}-\d\d-\d\d\.csv$/);
    expect(file.head).toEqual(['Name', 'School']);
    expect(file.rows).toEqual(rows.map((r) => [r.name, r.school]));
    await expect(page.getByText('Saved 3 gymnasts as a spreadsheet')).toBeVisible();
    await fitsAcross(page);

    // Another team's lineup still gives you your own, and Lineups has it only here.
    await page.goto(`/fantasy/#/leagues/${league.host.id}/lineups?team=${rival.id}`);
    await more(page);
    expect((await download(page, 'Download roster', 'menuitem')).rows).toEqual(file.rows);

    // Nothing to save yet.
    const empty = await visit(`/leagues/${none.id}/trades`, none.player);
    await more(empty);
    await empty.getByRole('menuitem', { name: 'Download roster' }).click();
    await expect(empty.getByText('Your roster is empty')).toBeVisible();
});

test.describe('before the draft', () => {
    test.use({ moment: 'preseason' });
    test('the draft list downloads in your order', async ({ visit, db }) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', draft_order: 'snake', autodraft_start_at: '2027-01-08T23:00:00Z' });
        await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, 9, 1), ($1, 1, 2), ($1, 4, 3)', [league.host.id]);
        const { rows } = await db.query(`select first_name || ' ' || last_name as name from gymnasts where id in (9, 1, 4) order by array_position(array[9, 1, 4], id::int)`);
        const page = await visit(`/leagues/${league.host.id}`, league.host.player);
        const file = await download(page, 'Download as a spreadsheet');
        expect(file.fileName).toMatch(/^my-draft-list-/);
        expect(file.head.slice(0, 3)).toEqual(['Rank', 'Name', 'School']);
        expect(file.rows.map((r) => r.slice(0, 2))).toEqual(rows.map((r, i) => [String(i + 1), r.name]));
        await fitsAcross(page);
    });
});
