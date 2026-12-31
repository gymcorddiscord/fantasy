import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, popupsClosed, test } from './fixtures';

const AWAY = { draft_style: 'previously_drafted', name: 'Holiday Wheelie League' };
const wheel = (page: Page) => page.getByRole('region', { name: 'Wheel' });
const spinRow = async (db: any, member: number) =>
    (await db.query(`select s.*, t.short_name, g.first_name || ' ' || g.last_name as who from trade_spins s join ncaa_teams t on t.id = s.ncaa_team_id left join gymnasts g on g.id = s.gymnast_id where league_member_id = $1 order by s.id desc limit 1`, [member])).rows[0];

async function team(db: any, settings = {}) {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { ...AWAY, ...settings });
    const mine = await addTeam(db, league, await addPlayer(db, 'Player'), 'My Team');
    await addGymnasts(db, mine, [11, 12, 13, 14, 15]);
    return { league, mine };
}

test.describe('during the season', () => {
    test.use({ moment: 'season' });

    test('a school wheel: spin once, then list gymnasts from that school', async ({ visit, db }, info) => {
        const shot = (page: Page, n: string) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-school-${n}.png` });
        const { mine } = await team(db, { trade_wheel: 'school' });
        const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
        const dialog = page.getByRole('dialog');
        await expect(page.getByText('You get one spin until waivers run.')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Add trades' })).toHaveCount(0);
        await fitsAcross(page);
        await shot(page, '1-start');
        await page.getByRole('button', { name: 'Spin the wheel' }).click();
        await expect(wheel(page)).toBeVisible();
        expect(await problems(page, 'Trade wheel')).toEqual([]);
        await shot(page, '2-wheel');
        const button = wheel(page).locator('.sw__spin');
        await expect(button).toBeInViewport({ ratio: 0.98 });
        await expect(wheel(page).locator('canvas')).toBeInViewport({ ratio: 0.98 });
        const box = (await button.boundingBox())!;
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await expect(wheel(page)).toHaveAttribute('data-state', 'holding');
        await page.waitForTimeout(1500);
        expect(await spinRow(db, mine.id)).toBeUndefined();
        await shot(page, '2b-holding');
        await page.mouse.up();
        await expect(wheel(page)).toHaveAttribute('data-state', 'landed', { timeout: 15_000 });
        expect((await spinRow(db, mine.id)).hold).toBeGreaterThan(1000);
        await shot(page, '2c-landed');
        await expect(dialog.getByRole('heading', { name: /^You spun / })).toBeVisible({ timeout: 15_000 });
        const { short_name } = await spinRow(db, mine.id);
        await expect(dialog.getByRole('heading', { name: `You spun ${short_name}` })).toBeVisible();
        expect(await problems(page, 'Trade wheel landed')).toEqual([]);
        await fitsAcross(page);
        await shot(page, '3-landed');

        // Closing it and coming back changes nothing.
        await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
        await popupsClosed(page);
        await page.reload();
        await expect(page.getByText(`You spun ${short_name}`)).toBeVisible();
        await shot(page, '4-spun');
        await page.getByRole('button', { name: 'Pick gymnasts' }).click();
        const rows = dialog.locator('.tr-pick:visible');
        await expect(rows.first()).toBeVisible();
        await shot(page, '5-pick');
        await rows.first().locator('.tr-pick__hit').click({ position: { x: 8, y: 20 } });
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        await dialog.locator('.tr-pick:visible').first().locator('.tr-pick__hit').click({ position: { x: 8, y: 20 } });
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        await dialog.getByRole('button', { name: 'Submit list' }).click();
        await expect(page.locator('.tr-claim')).toHaveCount(1);
        const { rows: saved } = await db.query('select t.short_name from waiver_claims c join gymnasts g on g.id = c.add_gymnast_id join ncaa_teams t on t.id = g.ncaa_team_id where c.league_member_id = $1', [mine.id]);
        expect(saved).toEqual([{ short_name }]);
    });

    test('a gymnast wheel: only who to drop is left to choose', async ({ visit, db }, info) => {
        const shot = (page: Page, n: string) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-gymnast-${n}.png` });
        const { mine } = await team(db, { trade_wheel: 'gymnast' });
        const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
        const dialog = page.getByRole('dialog');
        await page.getByRole('button', { name: 'Spin the wheel' }).click();
        await wheel(page).getByRole('button', { name: 'Spin' }).click();
        await expect(dialog.getByRole('heading', { name: /^You spun / })).toBeVisible({ timeout: 15_000 });
        const { who } = await spinRow(db, mine.id);
        await shot(page, '1-landed');
        await dialog.getByRole('button', { name: 'Add her' }).click();
        await expect(dialog.getByRole('heading', { name: `Who would you drop for ${who}?` })).toBeVisible();
        await expect(dialog.getByRole('button', { name: 'Back', exact: true })).toHaveCount(0);
        await fitsAcross(page);
        await shot(page, '2-drop');
        await dialog.locator('.tr-pick:visible').first().locator('.tr-pick__hit').click({ position: { x: 8, y: 20 } });
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        await dialog.getByRole('button', { name: 'Submit list' }).click();
        await expect(page.locator('.tr-claim')).toContainText(who);
        await expect(page.getByText('She’s on your list.', { exact: false })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Add her' })).toHaveCount(0);
        await shot(page, '3-listed');
    });

    test('host-approved trades: spin, ask, and the spin is used once the host says yes', async ({ visit, db }, info) => {
        const { league, mine } = await team(db, { trade_wheel: 'gymnast', trade_mode: 'no_trades' });
        const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
        const dialog = page.getByRole('dialog');
        await page.getByRole('button', { name: 'Spin the wheel' }).click();
        await wheel(page).getByRole('button', { name: 'Spin' }).click();
        await dialog.getByRole('button', { name: 'Ask for her' }).click({ timeout: 15_000 });
        await dialog.locator('.tr-pick:visible').first().locator('.tr-pick__hit').click({ position: { x: 8, y: 20 } });
        await dialog.getByLabel(/^Why/).fill('Injured');
        await dialog.getByRole('button', { name: 'Send to league host' }).click();
        await expect(page.locator('.tq-item')).toHaveCount(1);
        const host = await visit(`/leagues/${league.host.id}/trades?tab=host`, league.host.player);
        await host.getByRole('button', { name: 'Approve' }).click();
        await host.getByRole('dialog').getByRole('button', { name: 'Approve trade' }).click();
        await expect(host.getByText('No requests waiting for you.')).toBeVisible();
        await page.reload();
        await expect(page.getByText(/You already got a gymnast with this spin\. You can spin again after lineups lock/)).toBeVisible();
        await expect(page.getByRole('button', { name: /Spin the wheel|Ask for her/ })).toHaveCount(0);
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-used.png` });
    });

    test('the links in the pinned rules open your own Trades page', async ({ visit, db }) => {
        const { league, mine } = await team(db, { trade_wheel: 'gymnast', manual_injury_trades: true, season_ending_only: true });
        const page = await visit(`/league/${league.id}/trades`, mine.player);
        await expect(page).toHaveURL(new RegExp(`/leagues/${mine.id}/trades$`));
        await expect(page.getByRole('button', { name: 'Spin the wheel' })).toBeVisible();
        const injury = await visit(`/league/${league.id}/trades?tab=requests`, mine.player);
        await expect(injury).toHaveURL(new RegExp(`/leagues/${mine.id}/trades\\?tab=requests$`));
        await expect(injury.getByRole('heading', { name: 'Replace an injured gymnast' })).toBeVisible();
        await expect(injury.getByRole('button', { name: 'Spin the wheel' })).toBeVisible();

        // Logging in first doesn't lose the way there.
        const out = await visit(`/league/${league.id}/trades?tab=requests`);
        await out.route('**/auth/v1/authorize**', (r) => r.fulfill({ status: 204 }));
        await out.getByRole('button', { name: 'Log in with Discord' }).click();
        const saved = await out.evaluate(() => localStorage.getItem('gymcord_pending_league'));
        expect(saved).toBe(`${league.id}/trades?tab=requests`);
        await page.evaluate((to) => localStorage.setItem('gymcord_pending_league', to!), saved);
        await page.evaluate(() => (window.location.hash = '#/'));
        await expect(page).toHaveURL(new RegExp(`/leagues/${mine.id}/trades\\?tab=requests$`));
    });

    test('leagues without a wheel stay the way they were', async ({ visit, db }) => {
        const { mine } = await team(db);
        const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
        await expect(page.getByRole('button', { name: 'Add trades' })).toBeVisible();
        await expect(page.getByText(/spin/i)).toHaveCount(0);
    });
});

test.describe('the setting', () => {
    test.use({ moment: 'preseason' });

    test('a host turns the wheel on, and it shows on League info and in History', async ({ visit, db }, info) => {
        const { league } = await team(db);
        const page = await visit(`/leagues/${league.host.id}/info`, league.host.player);
        const dialog = page.getByRole('dialog');
        await page.getByRole('button', { name: 'Edit league settings' }).click();
        await dialog.getByRole('tab', { name: 'Trades', exact: true }).click();
        await expect(dialog.getByRole('radio', { name: 'Pick anyone in the draft pool' })).toBeChecked();
        await dialog.getByRole('radio', { name: /^Spin for a school/ }).click();
        await expect(dialog.getByText('Each team gets one spin per waiver run, and it’s final.')).toBeVisible();
        expect(await problems(page, 'Trade wheel setting')).toEqual([]);
        await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-setting.png` });
        await dialog.getByRole('button', { name: /^Save/ }).click();
        await expect(page.getByText(/To add someone, spin the wheel for a school/)).toBeVisible();
        expect((await db.query('select trade_wheel from leagues where id = $1', [league.id])).rows[0].trade_wheel).toBe('school');
        await page.goto(page.url().replace(/#.*/, `#/leagues/${league.host.id}/trades?tab=history`));
        await expect(page.getByText('The league host made teams spin for a school to add a gymnast.')).toBeVisible();
    });

    test('a host picks aliases instead, and goes on to add them', async ({ visit, db }, info) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'), { ...AWAY, trade_wheel: 'school', pool_limit: 'freshmen' });
        const freshmen = (await db.query(`select id from gymnasts where active and class_year = 'FR' order by id limit 3`)).rows.map((r: any) => r.id);
        expect(freshmen).toHaveLength(3);
        await addGymnasts(db, league.host, freshmen);
        const page = await visit(`/leagues/${league.host.id}/trades`, league.host.player);
        await expect(page.getByRole('tab', { name: 'History' })).toBeVisible();
        await page.goto(page.url().replace(/#.*/, `#/leagues/${league.host.id}/info`));
        const dialog = page.getByRole('dialog');
        const shot = async (n: string) => {
            await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
            if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-${n}.png` });
        };
        const trades = async () => {
            await page.getByRole('button', { name: 'Edit league settings' }).click();
            await dialog.getByRole('tab', { name: 'Trades', exact: true }).click();
        };
        await trades();
        await dialog.getByRole('radio', { name: /^Pick an alias/ }).click();
        await expect(dialog.getByRole('radio', { name: /^Spin for a school/ })).not.toBeChecked();
        await expect(dialog.getByText(/This removes your draft pool limit \(Freshmen/)).toBeVisible();
        expect(await problems(page, 'Alias trades setting')).toEqual([]);
        await fitsAcross(page);
        await shot('alias-1-setting');
        // Hidden with No trades, and then not saved either.
        await dialog.getByRole('checkbox', { name: 'No trades' }).click();
        await expect(dialog.getByRole('button', { name: 'Save and add aliases' })).toHaveCount(0);
        await dialog.getByRole('button', { name: 'Save changes' }).click();
        await expect(dialog).toHaveCount(0);
        expect((await db.query('select trade_mode, alias_mode, pool_limit from leagues where id = $1', [league.id])).rows[0]).toEqual({ trade_mode: 'none', alias_mode: null, pool_limit: 'freshmen' });
        await popupsClosed(page);
        await trades();
        await dialog.getByRole('checkbox', { name: 'Waiver wire' }).click();
        await dialog.getByRole('radio', { name: /^Pick an alias/ }).click();
        await dialog.getByRole('button', { name: 'Save and add aliases' }).click();
        await expect(page).toHaveURL(new RegExp(`/leagues/${league.host.id}/aliases`));
        await expect(dialog).toHaveCount(0);
        expect((await db.query('select trade_wheel, alias_mode, pool_limit from leagues where id = $1', [league.id])).rows[0]).toEqual({ trade_wheel: null, alias_mode: 'site', pool_limit: null });
        await shot('alias-2-page');

        // Back doesn't open the pop-up again.
        await popupsClosed(page);
        await page.goBack();
        await expect(page.getByRole('tab', { name: 'History' })).toBeVisible();
        await expect(dialog).toHaveCount(0);
        await page.goto(page.url().replace(/#.*/, `#/leagues/${league.host.id}/info`));
        await expect(page.getByRole('button', { name: 'Edit league settings' })).toBeVisible();
        await expect(dialog).toHaveCount(0);
        await expect(page.getByText(/go by an alias\. You find out who it is/)).toBeVisible();
        await trades();
        await expect(dialog.getByText('Teams can’t add anyone new until you add aliases.')).toBeVisible();
        await expect(dialog.getByRole('button', { name: 'Add aliases', exact: true })).toBeEnabled();
        await shot('alias-3-on');
        await dialog.getByRole('radio', { name: 'Pick anyone in the draft pool' }).click();
        await expect(dialog.getByText(/Undrafted gymnasts go by their own names again/)).toBeVisible();
        await shot('alias-4-off');
        await dialog.getByRole('button', { name: 'Save changes' }).click();
        await expect(dialog).toHaveCount(0);
        expect((await db.query('select alias_mode from leagues where id = $1', [league.id])).rows[0].alias_mode).toBeNull();
    });

    test('aliases wait until every team has gymnasts', async ({ visit, db }) => {
        const { league } = await team(db);
        const page = await visit(`/leagues/${league.host.id}/info`, league.host.player);
        const dialog = page.getByRole('dialog');
        await page.getByRole('button', { name: 'Edit league settings' }).click();
        await dialog.getByRole('tab', { name: 'Trades', exact: true }).click();
        await dialog.getByRole('radio', { name: /^Pick an alias/ }).click();
        // The database says no on purpose here. A 409 is what the tests take for that.
        await page.route('**/rpc/update_league_settings', async (r) => r.fulfill({ response: await r.fetch(), status: 409 }));
        await dialog.getByRole('button', { name: 'Save and add aliases' }).click();
        await expect(dialog.getByRole('alert')).toHaveText(/Add everyone.s gymnasts first, then turn aliases on/);
    });

    test('leagues that draft on the site don’t have it', async ({ visit, db }) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft' });
        const page = await visit(`/leagues/${league.host.id}/info`, league.host.player);
        await page.getByRole('button', { name: 'Edit league settings' }).click();
        await page.getByRole('dialog').getByRole('tab', { name: 'Trades', exact: true }).click();
        await expect(page.getByRole('radiogroup', { name: 'How teams add a gymnast' })).toHaveCount(0);
    });
});
