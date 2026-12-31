import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, test } from './fixtures';
import { finish, pickDraft, toPage } from './wizard';

/** Everyone spins for their own theme on every turn. In the made-up pool, gymnast n is a freshman, sophomore, junior or senior when n % 4 is 0, 1, 2 or 3. */
const FIVE = [{ t: 'class:SR', n: 'Seniors' }, { t: 'class:JR', n: 'Juniors' }, { t: 'freshmen', n: 'Freshmen' }, { t: 'class:SO', n: 'Sophomores' }, {}] as { t?: string; n?: string }[];
const LIVE = { draft_style: 'live', draft_order: 'snake', random_draft_order: false, roster_size: 5, up_count: 2, count_score: 1, autodraft_start_at: '2026-12-28T17:00:00Z', themes_own: true, round_themes: JSON.stringify(FIVE) };
const camera = (info: any, group: string) => async (page: Page, name: string, fullPage = false) => {
    if (!process.env.SHOTS) return;
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-own-${group}-${name}.png`, fullPage });
};
const top = (page: Page) => page.getByRole('region', { name: 'On the clock' });
const draftFirst = async (page: Page) => {
    await page.getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).first().click();
    await page.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
};

test.describe('before the season', () => {
    test.use({ moment: 'preseason' });

    test('a host chooses it when creating a league and can change it in League settings', async ({ visit, db }, info) => {
        test.setTimeout(90_000);
        const shot = camera(info, 'create');
        const host = await addPlayer(db, 'Host');
        const page = await visit('/join', host);
        await page.route('**/functions/v1/discord-league', (r) => r.fulfill({ json: { ok: true } }));
        await page.getByRole('button', { name: 'Start a league' }).click();
        const wizard = page.getByRole('dialog');
        await pickDraft(wizard, 'Live draft');
        await toPage(wizard, 'How do players pick?');
        await wizard.getByRole('radio', { name: 'Spin for a theme, then pick a gymnast' }).click();
        await expect(wizard.getByRole('checkbox', { name: /round’s theme/ })).toHaveCount(0);
        await shot(page, 'wheel');
        expect(await problems(page, 'How do players pick')).toEqual([]);
        await toPage(wizard, 'Which themes are on the wheel?');
        await expect(wizard.getByRole('button', { name: /^Next/ })).toBeDisabled();
        await wizard.getByRole('button', { name: 'Fill them in for me' }).click();
        await expect(wizard.getByText(/of 20 themes are for anyone|20 themes/)).toBeVisible();
        await shot(page, 'themes');
        const name = `Own Club ${info.project.name}`;
        await toPage(wizard, 'Check your league', { league: name });
        await expect(wizard.getByRole('button', { name: /^Picking/ })).toContainText('Spin a wheel for a theme');
        await shot(page, 'check');
        await finish(wizard, page, name);
        const saved = async () => (await db.query('select id, themes_own, themes_spun, draft_wheel, pool_limit from leagues where name = $1', [name])).rows[0];
        expect(await saved()).toMatchObject({ themes_own: true, themes_spun: false, draft_wheel: null, pool_limit: 'division:I' });

        const { rows } = await db.query('select id from league_members where league_id = $1', [(await saved()).id]);
        const about = await visit(`/leagues/${rows[0].id}/info`, host);
        await about.route('**/functions/v1/discord-league', (r) => r.fulfill({ json: { ok: true } }));
        await expect(about.getByText(/Every team gets each theme once/).first()).toBeVisible();
        await about.getByRole('button', { name: /League settings|Edit/ }).first().click();
        const settings = about.getByRole('dialog');
        await settings.getByRole('button', { name: /^Draft/ }).or(settings.getByRole('tab', { name: /^Draft/ })).first().click();
        await settings.locator('summary', { hasText: 'How players pick' }).click();
        await expect(settings.getByRole('radio', { name: /Spin for a theme on every turn/ })).toBeChecked();
        await shot(about, 'settings');
        await settings.getByRole('radio', { name: /round’s theme/ }).click();
        await settings.getByRole('button', { name: /^Save/ }).click();
        await expect.poll(saved).toMatchObject({ themes_own: false, themes_spun: true });
    });

    test('two people draft: each spins for their own theme and gets every one once', async ({ visit, db }, info) => {
        test.setTimeout(180_000);
        const shot = camera(info, 'room');
        const league = await addLeague(db, await addPlayer(db, 'Hana'), LIVE);
        const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
        const order = async () => (await db.query('select theme_order from live_drafts where league_id = $1', [league.id])).rows[0].theme_order as number[];
        const hana = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
        const jo = await visit(`/leagues/${other.id}/draft`, other.player);
        await expect(jo.getByText('Spin a wheel for a theme').first()).toBeVisible();
        await shot(jo, 'lobby');
        await fitsAcross(jo);
        await expect(hana.getByRole('region', { name: 'Live draft' }).getByText('2 of 2')).toBeVisible();
        await hana.getByRole('button', { name: 'Start draft' }).click();
        const pages = [hana, jo, jo, hana, hana, jo, jo, hana, hana, jo];
        for (const [n, page] of pages.entries()) {
            const wait = page === hana ? jo : hana;
            if (n < 8) {
                await expect(top(page).getByText('Your spin', { exact: true })).toBeVisible({ timeout: 20_000 });
                await expect(top(page).getByText(`${5 - Math.floor(n / 2)} themes left on your wheel`).first()).toBeVisible();
                if (n === 0) {
                    await shot(page, 'spin');
                    await fitsAcross(page);
                    expect(await problems(page, 'Own theme wheel')).toEqual([]);
                    // Whoever waits keeps the whole draft pool.
                    await expect(top(wait).getByText('5 themes left on your wheel').first()).toBeVisible();
                    await expect(wait.getByText(/^Showing who fits/)).toHaveCount(0);
                    await shot(wait, 'waiting');
                }
                await page.getByRole('region', { name: 'Wheel' }).getByRole('button', { name: 'Spin' }).click();
                await expect(top(page).getByText(/^You spun /)).toBeVisible({ timeout: 20_000 });
            } else await expect(top(page).getByText(/^Last theme: /)).toBeVisible({ timeout: 20_000 });
            const row = (await order())[n];
            await expect(top(page).getByText(`${n < 8 ? 'You spun' : 'Last theme:'} ${FIVE[row].n ?? 'Anyone'}`)).toBeVisible();
            await expect(page.getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).first()).toBeVisible({ timeout: 20_000 });
            if (n === 0) {
                await expect(top(wait).getByText(FIVE[row].n ?? 'Anyone')).toBeVisible({ timeout: 20_000 });
                await shot(wait, 'other-spun');
            }
            if (n === 0 || n === 7 || n === 8) {
                await shot(page, `pick-${n}`);
                await fitsAcross(page);
                await top(page).getByRole('button', { name: /Your themes/ }).click();
                await expect(page.getByRole('heading', { name: 'Your themes' })).toBeVisible();
                await expect(page.locator('.rt__list > li')).toHaveCount(5);
                await expect(page.getByRole('heading', { name: 'Still on your wheel' })).toHaveCount(n === 8 ? 0 : 1);
                await shot(page, `themes-${n}`);
                expect(await problems(page, 'Your themes')).toEqual([]);
                await page.keyboard.press('Escape');
            }
            await draftFirst(page);
            await expect.poll(async () => Number((await db.query('select count(*) from live_draft_picks where league_id = $1', [league.id])).rows[0].count)).toBe(n + 1);
        }
        for (const m of [league.host.id, other.id]) {
            const got = (await db.query('select r.round, g.class_year c from roster_gymnasts r join gymnasts g on g.id = r.gymnast_id where league_member_id = $1 order by 1', [m])).rows;
            expect(got.map((x: any) => x.round)).toEqual([1, 2, 3, 4, 5]);
            expect(got.slice(0, 4).map((x: any) => x.c)).toEqual(['SR', 'JR', 'FR', 'SO']);
        }
    });

    test('with 20 themes, every list of them scrolls to the last one', async ({ visit, db }, info) => {
        test.setTimeout(90_000);
        const names = Array.from({ length: 20 }, (_, i) => `Theme ${i + 1}`);
        const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, roster_size: 20, up_count: 5, round_themes: JSON.stringify(names.map((n, i) => ({ t: ['class:SR', 'class:JR', 'freshmen', 'class:SO'][i % 4], n }))) });
        await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
        const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
        /** Moves the list the way a finger or a mouse wheel does. scrollIntoView would also move a list that people can't. */
        const lastOne = async (where: string) => {
            const rows = page.locator('.rt__list > li');
            await expect(rows).toHaveCount(20);
            await expect(rows.last()).not.toBeInViewport();
            const box = (await page.locator('.rt__sheet').boundingBox())!;
            await page.mouse.move(box.x + box.width / 2, 300);
            await expect(async () => {
                await page.mouse.wheel(0, 400);
                await expect(rows.last()).toBeInViewport({ ratio: 1, timeout: 300 });
            }).toPass({ timeout: 5000 });
            await expect(page.getByRole('button', { name: 'Close' })).toBeInViewport();
            await camera(info, 'long')(page, where);
            expect(await problems(page, where)).toEqual([]);
            await page.keyboard.press('Escape');
            await expect(rows).toHaveCount(0);
        };
        await page.getByRole('button', { name: 'Start draft' }).click();
        await page.getByRole('button', { name: 'Start now' }).click();
        await expect(top(page).getByText('Your spin', { exact: true })).toBeVisible({ timeout: 20_000 });
        await top(page).getByRole('button', { name: /Your themes/ }).click();
        await lastOne('room');
        await page.goto(`/fantasy/#/leagues/${league.host.id}/info`);
        await page.getByRole('button', { name: 'See the themes' }).first().click();
        await lastOne('info');
    });

    test('a slow draft with two people, one page at a time', async ({ visit, db }, info) => {
        test.setTimeout(120_000);
        const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, slow_draft: true, draft_order: 'fixed' });
        const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
        await db.query("update leagues set autodraft_start_at = clock_timestamp() + interval '1 hour' where id = $1", [league.id]);
        const hana = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
        await hana.route('**/functions/v1/discord-league', (r) => r.fulfill({ json: { ok: true } }));
        await hana.getByRole('button', { name: 'Start early' }).click();
        await hana.getByRole('button', { name: 'Start now' }).click();
        await expect(top(hana).getByText('Your spin', { exact: true })).toBeVisible({ timeout: 20_000 });
        await hana.getByRole('region', { name: 'Wheel' }).getByRole('button', { name: 'Spin' }).click();
        await expect(top(hana).getByText(/^You spun /)).toBeVisible({ timeout: 20_000 });
        // The spin is still there after closing the page.
        await hana.reload();
        await expect(top(hana).getByText(/^You spun /)).toBeVisible({ timeout: 20_000 });
        await draftFirst(hana);
        const jo = await visit(`/leagues/${other.id}/draft`, other.player);
        await jo.route('**/functions/v1/discord-league', (r) => r.fulfill({ json: { ok: true } }));
        await expect(top(jo).getByText('Your spin', { exact: true })).toBeVisible({ timeout: 20_000 });
        await camera(info, 'slow')(jo, 'spin');
        await jo.getByRole('region', { name: 'Wheel' }).getByRole('button', { name: 'Spin' }).click();
        await expect(top(jo).getByText(/^You spun /)).toBeVisible({ timeout: 20_000 });
        await expect(jo.getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).first()).toBeVisible({ timeout: 20_000 });
        await draftFirst(jo);
        await expect.poll(async () => (await db.query('select cardinality(theme_order) c, n from live_drafts where league_id = $1', [league.id])).rows[0]).toEqual({ c: 2, n: 2 });
    });

    test('practice works to the end, and the guide explains it', async ({ visit, db }, info) => {
        test.setTimeout(120_000);
        const shot = camera(info, 'practice');
        const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, autodraft_start_at: '2026-12-29T17:00:00Z' });
        await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
        const page = await visit(`/leagues/${league.host.id}/draft/practice`, league.host.player);
        await expect(page.getByText(/Every team gets each theme once/)).toBeVisible();
        await shot(page, 'lobby');
        await page.getByRole('button', { name: /^Start/ }).click();
        for (let turn = 0; turn < 5; turn++) {
            const spin = page.getByRole('region', { name: 'Wheel' }).getByRole('button', { name: 'Spin' });
            const say = top(page).getByText(turn < 4 ? 'Your spin' : /^Last theme: /, { exact: true });
            // The other teams spin too, so skip ahead to your turn.
            const skip = page.getByRole('button', { name: /^Skip/ });
            if (await skip.isVisible().catch(() => false)) await skip.click().catch(() => {});
            await expect(say).toBeVisible({ timeout: 60_000 });
            if (turn < 4) await spin.click();
            await expect(top(page).getByText(/^(Last theme:|You spun) /)).toBeVisible({ timeout: 20_000 });
            await expect(page.getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).first()).toBeVisible({ timeout: 20_000 });
            await draftFirst(page);
        }
        const list = await visit(`/leagues/${league.host.id}/draft-list`, league.host.player);
        await expect(list.getByText(/You’ll spin for a theme on every turn/).first()).toBeVisible();
        await list.getByRole('button', { name: 'How it works' }).first().click();
        await expect(list.getByRole('dialog').getByText('It’s a wheelie draft')).toBeVisible();
        await shot(list, 'guide');
    });
});

test.describe('during the season', () => {
    test.use({ moment: 'season' });
    test('trades go by the theme, without a round', async ({ visit, db }, info) => {
        const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, autodraft_completed_at: '2026-12-28T18:00:00Z', trade_mode: 'waiver' });
        await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
        await addGymnasts(db, league.host, [3, 6, 8, 5, 7]);
        const page = await visit(`/leagues/${league.host.id}/trades`, league.host.player);
        await page.getByRole('button', { name: 'Add trades' }).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog.getByText('her replacement has to fit the same theme')).toBeVisible();
        const name = (await db.query("select first_name || ' ' || last_name as n from gymnasts where id = 15")).rows[0].n as string;
        await dialog.getByPlaceholder(/search/i).fill(name);
        await dialog.locator('.tr-pick:visible', { hasText: name }).locator('.tr-pick__hit').click({ position: { x: 8, y: 20 } });
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        // The senior, and whoever has the spot for anyone.
        await expect(dialog.locator('.tr-pick:visible')).toHaveCount(2);
        await expect(dialog.getByText('Theme: Seniors')).toBeVisible();
        await camera(info, 'trade')(page, 'drop');
    });
});
