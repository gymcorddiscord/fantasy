import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

const RULE = 'A new gymnast has to come from the same school as the one she replaces. If nobody from there is left, you can add anyone.';
const shots = (page: Page, project: string) => async (n: string) => {
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${project}-${n}.png` });
};

/** A slow wheelie league like the real ones, drafted, with five gymnasts from five schools on My Team. */
async function team(db: any, settings = {}, drafted = true) {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', draft_wheel: 'school', name: 'Same School League', ...settings });
    const mine = await addTeam(db, league, await addPlayer(db, 'Player'), 'My Team');
    const { rows } = await db.query(`select min(g.id)::int as id, g.ncaa_team_id::int as school, t.short_name as name from gymnasts g join ncaa_teams t on t.id = g.ncaa_team_id
        where g.active and g.injury_status = 'healthy' group by 2, 3 having count(*) >= 4 order by 2 limit 6`);
    await db.query(`select set_config('gymcord.live_draft', 'on', false)`);
    await addGymnasts(db, mine, rows.slice(0, 5).map((r: any) => r.id));
    await db.query(`select set_config('gymcord.live_draft', '', false)`);
    if (drafted) await db.query('update leagues set autodraft_completed_at = now() where id = $1', [league.id]);
    return { league, mine, schools: rows };
}
const schoolOf = async (db: any, column: string, member: number) =>
    (await db.query(`select g.ncaa_team_id::int as s from waiver_claims c join gymnasts g on g.id = c.${column} where c.league_member_id = $1`, [member])).rows.map((r: any) => r.s);
const hit = (row: ReturnType<Page['locator']>) => row.locator('.tr-pick__hit').click({ position: { x: 8, y: 20 } });

test.describe('during the season', () => {
    test.use({ moment: 'season' });

    test('the trade list only has gymnasts from your schools, and who each one can replace', async ({ visit, db }, info) => {
        const { mine, schools } = await team(db);
        const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
        const shot = shots(page, info.project.name);
        const dialog = page.getByRole('dialog');
        await expect(page.getByRole('button', { name: 'Add trades' })).toBeVisible();
        await expect(page.getByText(/spin/i)).toHaveCount(0);
        await shot('1-trades');
        await page.getByRole('button', { name: 'Add trades' }).click();
        await expect(dialog.getByText(RULE)).toBeVisible();
        const rows = dialog.locator('.tr-pick:visible');
        await expect(rows.first()).toBeVisible();
        await dialog.getByPlaceholder('Search by name or school').fill(schools[5].name);
        await expect(rows).toHaveCount(0);
        await dialog.getByPlaceholder('Search by name or school').fill(schools[1].name);
        await expect(rows.first()).toBeVisible();
        await shot('2-pick');
        await fitsAcross(page);
        await hit(rows.first());
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        await expect(dialog.getByText('Only showing gymnasts your picks can replace.')).toBeVisible();
        await expect(rows).toHaveCount(1);
        await shot('3-drop');
        await hit(rows.first());
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        await dialog.getByRole('button', { name: 'Submit list' }).click();
        await expect(page.locator('.tr-claim')).toHaveCount(1);
        expect(await schoolOf(db, 'add_gymnast_id', mine.id)).toEqual([schools[1].school]);
        expect(await schoolOf(db, 'drop_gymnast_id', mine.id)).toEqual([schools[1].school]);
    });

    test('an open spot only takes someone from the school of whoever left it', async ({ visit, db }, info) => {
        const { mine, schools } = await team(db);
        await db.query('delete from roster_gymnasts where league_member_id = $1 and gymnast_id = $2', [mine.id, schools[2].id]);
        const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
        const dialog = page.getByRole('dialog');
        const rows = dialog.locator('.tr-pick:visible');
        await page.getByRole('button', { name: 'Add trades' }).click();
        const search = dialog.getByPlaceholder('Search by name or school');
        await search.fill(schools[5].name);
        await expect(rows).toHaveCount(0);
        await search.fill(schools[2].name);
        await hit(rows.first());
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        // Nobody else on the team is from there, so the open spot is all there is.
        await expect(rows).toHaveCount(1);
        await expect(rows.first()).toContainText('open');
        await shots(page, info.project.name)('6-open-spot');
        await rows.first().click();
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        await dialog.getByRole('button', { name: 'Submit list' }).click();
        await expect(page.locator('.tr-claim')).toHaveCount(1);
        expect(await schoolOf(db, 'add_gymnast_id', mine.id)).toEqual([schools[2].school]);
    });

    test('asking the host only offers gymnasts from the same school to drop', async ({ visit, db }, info) => {
        const { mine, schools } = await team(db, { trade_mode: 'no_trades' });
        const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
        const dialog = page.getByRole('dialog');
        await page.getByRole('button', { name: 'Request a trade' }).click();
        await expect(dialog.getByText(RULE)).toBeVisible();
        await dialog.getByPlaceholder('Search by name or school').fill(schools[1].name);
        const rows = dialog.locator('.tr-pick:visible');
        await hit(rows.first());
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        await expect(dialog.getByText('Only showing gymnasts your picks can replace.')).toBeVisible();
        await expect(rows).toHaveCount(1);
        await expect(rows).toContainText(schools[1].name);
        await shots(page, info.project.name)('4-request');
        await hit(rows.first());
        await dialog.getByLabel(/^Why/).fill('Injured');
        await dialog.getByRole('button', { name: 'Send to league host' }).click();
        await expect(page.locator('.tq-item')).toHaveCount(1);
    });

    test('League info says it', async ({ visit, db }, info) => {
        const { league } = await team(db);
        const page = await visit(`/leagues/${league.host.id}/info`, league.host.player);
        await expect(page.getByText(RULE).first()).toBeVisible();
        await page.getByText(RULE).first().scrollIntoViewIfNeeded();
        await shots(page, info.project.name)('5-info');
    });
});

test.describe('before Week 1', () => {
    test.use({ moment: 'preseason' });

    test('a host whose league drafted elsewhere can choose it', async ({ visit, db }, info) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'previously_drafted', name: 'Elsewhere League' });
        await addGymnasts(db, await addTeam(db, league, await addPlayer(db, 'Player'), 'My Team'), [11, 12, 13, 14, 15]);
        const page = await visit(`/leagues/${league.host.id}/info`, league.host.player);
        const dialog = page.getByRole('dialog');
        await page.getByRole('button', { name: 'Edit league settings' }).click();
        await dialog.getByRole('tab', { name: 'Trades', exact: true }).click();
        await dialog.getByRole('radio', { name: /^Pick someone from the same school/ }).click();
        await expect(dialog.getByText('If nobody from there is left, teams can add anyone.')).toBeVisible();
        await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
        await shots(page, info.project.name)('7-setting');
        await dialog.getByRole('button', { name: /^Save/ }).click();
        await expect(page.getByText(RULE).first()).toBeVisible();
        expect((await db.query('select trade_wheel from leagues where id = $1', [league.id])).rows[0].trade_wheel).toBe('school');
        await page.goto(page.url().replace(/#.*/, `#/leagues/${league.host.id}/trades?tab=history`));
        await expect(page.getByText('The league host made new gymnasts come from the same school as the ones they replace.')).toBeVisible();
    });
});
