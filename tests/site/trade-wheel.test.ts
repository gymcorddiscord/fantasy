import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, popupsClosed, test } from './fixtures';

const AWAY = { draft_style: 'previously_drafted', name: 'Holiday Wheelie League' };
const wheel = (page: Page) => page.getByRole('region', { name: 'Wheel' });
const spinRow = async (db: any, member: number) =>
    (await db.query(`select s.*, g.first_name || ' ' || g.last_name as who from trade_spins s join ncaa_teams t on t.id = s.ncaa_team_id left join gymnasts g on g.id = s.gymnast_id where league_member_id = $1 order by s.id desc limit 1`, [member])).rows[0];

async function team(db: any, settings = {}) {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { ...AWAY, ...settings });
    const mine = await addTeam(db, league, await addPlayer(db, 'Player'), 'My Team');
    await addGymnasts(db, mine, [11, 12, 13, 14, 15]);
    return { league, mine };
}

test.describe('during the season', () => {
    test.use({ moment: 'season' });

    /** Picks the first gymnast on the list to go. Returns her name. */
    const dropFirst = async (page: Page) => {
        const row = page.getByRole('dialog').locator('.tr-pick--split').first();
        const name = (await row.locator('.tr-pick__hit').getAttribute('aria-label'))!.replace('Drop ', '');
        await row.locator('.tr-pick__hit').click({ position: { x: 8, y: 20 } });
        return name;
    };
    const shot = (page: Page, info: any, n: string) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-${n}.png` });

    test('a gymnast wheel: pick who goes, spin, and that\u2019s the trade', async ({ visit, db }, info) => {
        const { mine } = await team(db, { trade_wheel: 'gymnast', roster_size: 5 });
        const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
        const dialog = page.getByRole('dialog');
        await expect(page.getByText('You have to keep who you spin', { exact: false })).toBeVisible();
        await shot(page, info, 'waivers-1-start');
        await page.getByRole('button', { name: 'Spin the wheel' }).click();
        await expect(dialog.getByRole('heading', { name: 'Who would you drop?' })).toBeVisible();
        await expect(dialog.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
        await expect(dialog.getByText('Nobody. I have an open spot')).toHaveCount(0);
        const gone = await dropFirst(page);
        expect(await problems(page, 'Who to drop before a spin')).toEqual([]);
        await fitsAcross(page);
        await shot(page, info, 'waivers-2-drop');
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        await expect(dialog.getByText(`You have to keep who you spin, and you can’t undo the trade. ${gone} leaves your team for her when waivers run.`, { exact: false })).toBeVisible();
        await expect(wheel(page)).toBeVisible();
        expect(await problems(page, 'Trade wheel')).toEqual([]);
        const button = wheel(page).locator('.sw__spin');
        await expect(button).toBeInViewport({ ratio: 0.98 });
        await expect(wheel(page).locator('canvas')).toBeInViewport({ ratio: 0.98 });
        await shot(page, info, 'waivers-3-wheel');
        // Going back is fine until the wheel turns.
        await dialog.getByRole('button', { name: 'Back', exact: true }).click();
        await expect(dialog.getByRole('button', { name: `Drop ${gone}` })).toHaveAttribute('aria-pressed', 'true');
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        const box = (await button.boundingBox())!;
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await expect(wheel(page)).toHaveAttribute('data-state', 'holding');
        await page.waitForTimeout(1500);
        expect(await spinRow(db, mine.id)).toBeUndefined();
        await page.mouse.up();
        await expect(dialog.getByRole('button', { name: 'Back', exact: true })).toHaveCount(0);
        await expect(dialog.getByRole('heading', { name: /^You spun / })).toBeVisible({ timeout: 15_000 });
        const { who, hold } = await spinRow(db, mine.id);
        expect(hold).toBeGreaterThan(1000);
        await expect(dialog.getByText(`she joins your team and ${gone} leaves.`, { exact: false })).toBeVisible();
        expect(await problems(page, 'Trade wheel landed')).toEqual([]);
        await shot(page, info, 'waivers-4-landed');
        await dialog.getByRole('button', { name: 'Done' }).click();
        await popupsClosed(page);
        for (const again of [false, true]) {
            if (again) await page.reload();
            await expect(page.locator('.tr-claim')).toContainText(who);
            await expect(page.locator('.tr-claim')).toContainText(gone);
            await expect(page.getByText('so you can\u2019t change it', { exact: false })).toBeVisible();
            await expect(page.getByRole('button', { name: /^(Spin|Add|Change drop|Remove|Move)/ })).toHaveCount(0);
        }
        await fitsAcross(page);
        await shot(page, info, 'waivers-5-after');
    });

    test('closing it while the wheel turns still makes the trade, and a gymnast who\u2019s gone means another spin', async ({ visit, db }) => {
        const { league, mine } = await team(db, { trade_wheel: 'gymnast', roster_size: 6 });
        const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
        const dialog = page.getByRole('dialog');
        await page.getByRole('button', { name: 'Spin the wheel' }).click();
        await dialog.getByText('Nobody. I have an open spot').click();
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        await expect(dialog.getByText('She fills your open spot when waivers run.', { exact: false })).toBeVisible();
        await wheel(page).getByRole('button', { name: 'Spin' }).click();
        await expect.poll(() => spinRow(db, mine.id)).toBeTruthy();
        await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
        const { who, gymnast_id } = await spinRow(db, mine.id);
        await expect(page.locator('.tr-claim')).toContainText(who);
        await addGymnasts(db, league.host, [gymnast_id]);
        await page.reload();
        await expect(page.getByText('She isn\u2019t available anymore, so you can spin again.')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Spin again' })).toBeVisible();
    });

    test('host-approved trades: who and why, spin, and the host gets it', async ({ visit, db }, info) => {
        const { league, mine } = await team(db, { trade_wheel: 'gymnast', trade_mode: 'no_trades' });
        const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
        const dialog = page.getByRole('dialog');
        await expect(page.getByRole('button', { name: 'Spin the wheel' })).toBeVisible();
        await shot(page, info, 'host-1-start');
        await page.getByRole('button', { name: 'Spin the wheel' }).click();
        await expect(dialog.getByRole('heading', { name: 'Who would you drop, and why?' })).toBeVisible();
        await dropFirst(page);
        await expect(dialog.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
        await dialog.getByLabel(/^Why/).fill('Injured');
        await fitsAcross(page);
        await shot(page, info, 'host-2-drop');
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        await wheel(page).getByRole('button', { name: 'Spin' }).click();
        await expect(dialog.getByText('Your league host got your request.', { exact: false })).toBeVisible({ timeout: 15_000 });
        await shot(page, info, 'host-4-landed');
        await dialog.getByRole('button', { name: 'Done' }).click();
        await expect(page.locator('.tq-item')).toHaveCount(1);
        await expect(page.getByText('so you can\u2019t withdraw your request', { exact: false })).toBeVisible();
        await expect(page.getByRole('button', { name: /Spin|Withdraw/ })).toHaveCount(0);
        await popupsClosed(page);
        await shot(page, info, 'host-5-after');
        const host = await visit(`/leagues/${league.host.id}/trades?tab=host`, league.host.player);
        await host.getByRole('button', { name: 'Decline' }).click();
        await expect(host.getByRole('dialog').getByText('They can\u2019t spin again until lineups lock.', { exact: false })).toBeVisible();
        if (process.env.SHOTS) await host.waitForTimeout(400); // the pop-up fades in
        await shot(host, info, 'host-6-decline');
        await host.getByRole('dialog').getByRole('button', { name: 'Decline' }).click();
        await expect(host.getByText('No requests waiting for you.')).toBeVisible();
        await page.reload();
        await expect(page.getByText(/Your league host said no, so she isn\u2019t joining your team\. You can spin again after lineups lock/)).toBeVisible();
        await expect(page.getByRole('button', { name: /Spin/ })).toHaveCount(0);
        await shot(page, info, 'host-7-no');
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

test.describe('before Week 1 locks', () => {
    test.use({ moment: 'preseason' });

    test('a league that drafted here can spin to replace an injured gymnast', async ({ visit, db }, info) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', draft_wheel: 'gymnast', manual_injury_trades: true, name: 'Wheelie League' });
        const mine = await addTeam(db, league, await addPlayer(db, 'Player'), 'My Team');
        const [{ id: hurt, name }] = (await db.query(`select id, first_name || ' ' || last_name as name from gymnasts where active and injury_status = 'healthy' order by id limit 1`)).rows;
        await db.query(`select set_config('gymcord.live_draft', 'on', false)`);
        await addGymnasts(db, mine, [hurt]);
        await db.query(`select set_config('gymcord.live_draft', '', false)`);
        await db.query('update leagues set autodraft_completed_at = now() where id = $1', [league.id]);
        await db.query(`update gymnasts set injury_status = 'long_term' where id = $1`, [hurt]);
        try {
            const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
            const dialog = page.getByRole('dialog');
            await expect(page.getByRole('heading', { name: 'Replace an injured gymnast' })).toBeVisible();
            await expect(page.getByText('one spin until Week 1 locks', { exact: false })).toBeVisible();
            if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-early-1.png` });
            await page.getByRole('button', { name: 'Spin the wheel' }).click();
            await expect(dialog.locator('.tr-pick')).toHaveCount(1);
            await dialog.getByRole('button', { name: `Drop ${name}` }).click({ position: { x: 8, y: 20 } });
            await dialog.getByLabel(/^Why/).fill('Achilles');
            await dialog.getByRole('button', { name: 'Next', exact: true }).click();
            await wheel(page).getByRole('button', { name: 'Spin' }).click();
            await dialog.getByRole('button', { name: 'Done' }).click({ timeout: 15_000 });
            await expect(page.getByText(/You can spin again after Week 1 locks/)).toBeVisible();
            await expect(page.locator('.tq-item')).toContainText(name);
        } finally {
            await db.query(`update gymnasts set injury_status = 'healthy' where id = $1`, [hurt]);
        }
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
        await dialog.getByRole('radio', { name: 'Spin for a gymnast' }).click();
        await expect(dialog.getByText('Teams pick who they’d drop, then spin, and they have to keep who they spin. Each team gets one spin per waiver run.')).toBeVisible();
        expect(await problems(page, 'Trade wheel setting')).toEqual([]);
        await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-setting.png` });
        await dialog.getByRole('button', { name: /^Save/ }).click();
        await expect(page.getByText(/To add someone, pick who you’d drop, then spin the wheel/)).toBeVisible();
        expect((await db.query('select trade_wheel from leagues where id = $1', [league.id])).rows[0].trade_wheel).toBe('gymnast');
        await page.goto(page.url().replace(/#.*/, `#/leagues/${league.host.id}/trades?tab=history`));
        await expect(page.getByText('The league host made teams spin for the gymnasts they add.')).toBeVisible();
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
        await expect(dialog.getByRole('radio', { name: 'Spin for a gymnast' })).not.toBeChecked();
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
        await dialog.getByRole('checkbox', { name: 'Waiver wire', exact: true }).click();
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
