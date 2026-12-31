import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, test } from './fixtures';
import { finish, heading, next, pickDraft, toPage } from './wizard';

/** In the made-up pool, gymnast n is a freshman, sophomore, junior or senior when n % 4 is 0, 1, 2 or 3, and at school 1 + (n - 1) % 10. */
const FIVE = [{ t: 'class:SR', n: 'Seniors' }, { t: 'conference:Conference 1+class:JR', n: 'Conference 1 juniors' }, {}, { t: 'school:Amberly', n: 'Amberly' }, { t: 'freshmen', n: 'Freshmen' }];
const LIVE = { draft_style: 'live', draft_order: 'snake', random_draft_order: false, roster_size: 5, up_count: 2, count_score: 1, autodraft_start_at: '2026-12-28T17:00:00Z', round_themes: JSON.stringify(FIVE) };
const camera = (info: any, group: string) => async (page: Page, name: string, fullPage = false) => {
    if (!process.env.SHOTS) return;
    await page.waitForTimeout(500); // pop-ups fade in
    await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-${group}-${name}.png`, fullPage });
};
const top = (page: Page) => page.getByRole('region', { name: 'On the clock' });

test.describe('before the season', () => {
    test.use({ moment: 'preseason' });

    test('a host gives each round a theme, puts them in order, and changes them in League settings', async ({ visit, db }, info) => {
        test.setTimeout(90_000);
        const shot = camera(info, 'create');
        const host = await addPlayer(db, 'Host');
        const page = await visit('/join', host);
        await page.route('**/functions/v1/discord-league', (r) => r.fulfill({ json: { ok: true } }));
        await page.getByRole('button', { name: 'Start a league' }).click();
        const wizard = page.getByRole('dialog');
        await pickDraft(wizard, 'Live draft');
        await toPage(wizard, 'How do players pick?');
        await wizard.getByRole('radio', { name: 'Spin for a school, then pick a gymnast' }).click();
        // A wheel for the themes goes with it, and then the draft pool says so.
        const wheel = wizard.getByRole('checkbox', { name: /round’s theme/ });
        await wheel.check();
        await toPage(wizard, 'Who can be drafted?');
        const themes = wizard.locator('summary', { hasText: 'A theme for each round' });
        await expect(themes).toContainText('A wheel picks');
        await wizard.locator('summary', { hasText: 'Gymnasts' }).click();
        await expect(wizard.getByRole('radio', { name: /^Aliases/ })).toBeDisabled();
        await themes.click();
        await expect(wizard.getByRole('radiogroup', { name: 'A theme for each round' })).toHaveCount(0);
        await wizard.getByRole('button', { name: 'Change how players pick' }).click();
        await wheel.uncheck();
        await toPage(wizard, 'Who can be drafted?');
        await wizard.locator('summary', { hasText: 'A theme for each round' }).click();
        await wizard.getByRole('radio', { name: /^You pick a theme for each round/ }).click();
        await shot(page, 'pool');
        await toPage(wizard, /theme/i);
        await expect(wizard.locator('.rt__list > li')).toHaveCount(20);
        await expect(wizard.getByRole('button', { name: /^Next/ })).toBeDisabled();
        await shot(page, 'empty');
        await wizard.locator('.rt__row').nth(0).click();
        const picker = page.locator('.rt__pick');
        await expect(picker.getByText('Anyone in the draft pool')).toBeVisible();
        await shot(page, 'picker');
        expect(await problems(page, 'Picking a theme')).toEqual([]);
        await picker.getByRole('checkbox', { name: /Conference 1/ }).or(picker.getByRole('button', { name: /^Conference 1/ })).first().click();
        await picker.getByRole('tab', { name: 'Type' }).or(picker.getByRole('button', { name: 'Type', exact: true })).first().click();
        await picker.getByText('Seniors', { exact: true }).click();
        await shot(page, 'picked');
        await picker.getByText('Gymnasts', { exact: true }).last().click();
        await picker.getByRole('button', { name: 'Done' }).click();
        await expect(wizard.locator('.rt__row').nth(0)).toContainText('Conference 1 seniors');
        // A second quick tap doesn't clear what the first one filled in.
        await wizard.getByRole('button', { name: 'Fill them in for me' }).dblclick();
        await expect(wizard.locator('.rt__row').nth(0)).toContainText('Conference 1 seniors');
        await page.evaluate(() => getSelection()?.removeAllRanges());
        await shot(page, 'filled');
        expect(await problems(page, 'Theme rounds')).toEqual([]);
        await wizard.getByRole('button', { name: 'Clear all' }).click();
        await expect(wizard.getByText('Cleared the themes.')).toBeVisible();
        await expect(wizard.getByRole('button', { name: /^Next/ })).toBeDisabled();
        await wizard.getByRole('button', { name: 'Undo' }).click();
        await expect(wizard.locator('.rt__row').nth(0)).toContainText('Conference 1 seniors');
        // The arrow keys on the dots move a round, the same as dragging them.
        const second = (await wizard.locator('.rt__name').nth(1).textContent())!;
        await wizard.locator('[data-grip="0"]').focus();
        await page.keyboard.press('ArrowDown');
        await expect(wizard.locator('.rt__row').nth(1)).toContainText('Conference 1 seniors');
        await expect(wizard.locator('.rt__name').nth(0)).toHaveText(second);
        await expect(wizard.locator('[data-grip="1"]')).toBeFocused();
        const name = `Theme Club ${info.project.name}`;
        await toPage(wizard, 'Check your league', { league: name });
        await expect(wizard.getByRole('button', { name: /^Themes/ })).toContainText('You pick a theme for each round');
        await finish(wizard, page, name);
        const saved = async () => (await db.query('select id, round_themes, themes_spun from leagues where name = $1', [name])).rows[0];
        const { id, round_themes, themes_spun } = await saved();
        expect(themes_spun).toBe(false);
        expect(round_themes).toHaveLength(20);
        expect(round_themes[1]).toEqual({ t: 'conference:Conference 1+class:SR', n: 'Conference 1 seniors', w: 'gymnast' });

        const { rows } = await db.query('select id from league_members where league_id = $1', [id]);
        const about = await visit(`/leagues/${rows[0].id}/info`, host);
        await about.route('**/functions/v1/discord-league', (r) => r.fulfill({ json: { ok: true } }));
        await about.getByRole('button', { name: 'See the themes' }).first().click();
        await expect(about.getByText('Conference 1 seniors')).toBeVisible();
        await shot(about, 'info-themes');
        await fitsAcross(about);
        await about.keyboard.press('Escape');
        await about.getByRole('button', { name: /League settings|Edit/ }).first().click();
        const settings = about.getByRole('dialog');
        await expect(settings).toBeVisible();
        await shot(about, 'settings');
        const tab = settings.getByRole('button', { name: /^Draft/ }).or(settings.getByRole('tab', { name: /^Draft/ })).first();
        await tab.click();
        await settings.locator('summary', { hasText: 'A theme for each round' }).click();
        // One of each is under Limits, but not next to a wheel.
        await settings.locator('summary', { hasText: 'Limits' }).click();
        await expect(settings.getByRole('radio', { name: /Every team has one of each/ })).toBeDisabled();
        await expect(settings.getByRole('radiogroup', { name: 'Limits' }).getByText('Doesn’t work with a wheel for schools or gymnasts')).toBeVisible();
        await settings.locator('summary', { hasText: 'How players pick' }).click();
        await settings.getByRole('radio', { name: /round’s theme/ }).click();
        await expect(settings.getByRole('radiogroup', { name: 'A theme for each round' })).toHaveCount(0);
        await shot(about, 'settings-draft');
        await settings.getByRole('button', { name: /^Save/ }).click();
        await expect.poll(async () => (await saved()).themes_spun).toBe(true);
    });

    test('with a wheel for the themes, the turn order is always rotating', async ({ visit, db }, info) => {
        const shot = camera(info, 'rotating');
        const host = await addPlayer(db, 'Host');
        let page = await visit('/join', host);
        await page.getByRole('button', { name: 'Start a league' }).click();
        const wizard = page.getByRole('dialog');
        await pickDraft(wizard, 'Live draft');
        await toPage(wizard, 'How do players pick?');
        await wizard.getByRole('checkbox', { name: /round’s theme/ }).check();
        await expect(wizard.getByText('Each round starts with a different person, and that person spins the theme.')).toBeVisible();
        await shot(page, 'spin');
        const order = wizard.locator('summary', { hasText: 'Pick order' });
        await expect(order).toContainText('Rotating');
        await order.click();
        await expect(wizard.getByText('Drafts with a theme wheel always use this order')).toBeVisible();
        await expect(wizard.getByRole('button', { name: /^Snake/ })).toHaveCount(0);
        await shot(page, 'order');
        expect(await problems(page, 'Pick order')).toEqual([]);
        await toPage(wizard, 'Which themes are on the wheel?');
        await wizard.getByRole('button', { name: 'Fill them in for me' }).click();
        await toPage(wizard, /^When/);
        await expect(order).toHaveCount(0);

        const league = await addLeague(db, host, { ...LIVE, themes_spun: true });
        await addTeam(db, league, await addPlayer(db, 'Bo'));
        page = await visit(`/league/${league.id}/draft`, host);
        await expect(page.getByText('Drafts with a theme wheel always use this order')).toBeVisible();
        await page.getByText('Drafts with a theme wheel always use this order').scrollIntoViewIfNeeded();
        await shot(page, 'draft-tab');
        await fitsAcross(page);
    });

    test('themes in order: the draft pool, the list of rounds and the picks all follow them', async ({ visit, db }, info) => {
        const shot = camera(info, 'room');
        const league = await addLeague(db, await addPlayer(db, 'Hana'), LIVE);
        const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
        for (const [i, g] of [6, 7, 11].entries()) await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, $2, $3)', [other.id, g, i + 1]);
        const hana = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
        const jo = await visit(`/leagues/${other.id}/draft`, other.player);
        await expect(jo.getByText('See the themes').first()).toBeVisible();
        await shot(jo, 'lobby');
        await fitsAcross(jo);
        await expect(hana.getByRole('region', { name: 'Live draft' }).getByText('2 of 2')).toBeVisible();
        await hana.getByRole('button', { name: 'Start draft' }).click();
        await expect(top(hana).getByText('Seniors')).toBeVisible();
        await expect(top(hana).getByText('Next: Conference 1 juniors')).toBeVisible();
        await shot(hana, 'mine');
        await fitsAcross(hana);
        expect(await problems(hana, 'Theme round')).toEqual([]);
        const classes = async (page: Page) => (await db.query(`select distinct class_year as c from gymnasts where first_name || ' ' || last_name = any ($1) order by 1`, [await page.locator('.tr-fa .tr-pick .tr-g__who').allTextContents()])).rows.map((r: any) => r.c);
        expect(await classes(hana)).toEqual(['SR']);
        // Jo is waiting, and can look at everyone too.
        await expect.poll(() => classes(jo)).toEqual(['SR']);
        await expect(jo.getByText('Showing who fits: Seniors')).toBeVisible();
        await jo.getByRole('button', { name: 'Show everyone' }).click();
        await expect(jo.getByRole('button', { name: 'Show this round' })).toBeVisible();
        expect((await classes(jo)).length).toBeGreaterThan(1);
        await jo.getByRole('button', { name: 'Show this round' }).click();
        await shot(jo, 'waiting');
        await top(hana).getByRole('button', { name: /Seniors/ }).click();
        await expect(hana.getByText('Freshmen', { exact: true })).toBeVisible();
        await shot(hana, 'rounds');
        await hana.keyboard.press('Escape');
        await hana.getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).first().click();
        await hana.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
        await expect(top(jo).getByText(/Your (pick|turn)/i).first()).toBeVisible({ timeout: 20_000 });
        await shot(jo, 'other');
        await jo.getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).first().click();
        await jo.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
        await expect(top(jo).getByText('Conference 1 juniors', { exact: true })).toBeVisible({ timeout: 20_000 });
        await shot(jo, 'round2');
        await expect.poll(async () => (await db.query('select g.class_year from live_draft_picks p join gymnasts g on g.id = p.gymnast_id where league_id = $1', [league.id])).rows.map((r: any) => r.class_year)).toEqual(['SR', 'SR']);
    });

    test('a wheel for the theme, and then one for a school', async ({ visit, db }, info) => {
        const shot = camera(info, 'spun');
        const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, themes_spun: true, draft_wheel: 'school' });
        const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
        const hana = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
        const jo = await visit(`/leagues/${other.id}/draft`, other.player);
        await expect(hana.getByRole('region', { name: 'Live draft' }).getByText('2 of 2')).toBeVisible();
        await hana.getByRole('button', { name: 'Start draft' }).click();
        const wheel = hana.getByRole('region', { name: 'Wheel' });
        await expect(wheel).toBeVisible();
        await shot(hana, 'before');
        await fitsAcross(hana);
        expect(await problems(hana, 'Theme wheel')).toEqual([]);
        await wheel.getByRole('button', { name: 'Spin' }).click();
        await shot(jo, 'other');
        await expect.poll(async () => (await db.query('select theme_order from live_drafts where league_id = $1', [league.id])).rows[0].theme_order.length).toBe(1);
        const row = (await db.query('select theme_order from live_drafts where league_id = $1', [league.id])).rows[0].theme_order[0];
        await expect(top(hana).getByText((FIVE[row] as any).n ?? 'Anyone', { exact: true })).toBeVisible({ timeout: 20_000 });
        await expect(wheel.getByRole('button', { name: 'Spin' })).toBeVisible({ timeout: 20_000 });
        await shot(hana, 'school');
        await expect(top(jo).getByText((FIVE[row] as any).n ?? 'Anyone', { exact: true })).toBeVisible({ timeout: 20_000 });
        await wheel.getByRole('button', { name: 'Spin' }).click();
        await expect(top(hana).getByText(/^You spun /)).toBeVisible({ timeout: 20_000 });
        await expect(hana.getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).first()).toBeVisible({ timeout: 20_000 });
        await shot(hana, 'pick');
        await top(hana).getByRole('button', { name: /All themes/ }).click();
        await expect(hana.getByRole('heading', { name: 'Themes left' })).toBeVisible();
        await shot(hana, 'themes');
    });

    test('practice has the themes, and the guide explains them', async ({ visit, db }, info) => {
        const shot = camera(info, 'practice');
        const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, themes_spun: true, autodraft_start_at: '2026-12-29T17:00:00Z' });
        await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
        const page = await visit(`/leagues/${league.host.id}/draft/practice`, league.host.player);
        await page.getByRole('button', { name: /^Start/ }).click();
        await expect(page.locator('.rt-line').or(page.getByRole('region', { name: 'Wheel' })).first()).toBeVisible({ timeout: 30_000 });
        await shot(page, 'start');
        await fitsAcross(page);
        const list = await visit(`/leagues/${league.host.id}/draft-list`, league.host.player);
        await expect(list.getByText(/Every round has its own theme/).first()).toBeVisible();
        await shot(list, 'tab', true);
        await list.getByRole('button', { name: 'How it works' }).first().click();
        await expect(list.getByRole('dialog').getByText('It’s a draft with theme rounds')).toBeVisible();
        await shot(list, 'guide');
    });
});

test.describe('during the season', () => {
    test.use({ moment: 'season' });

    test('a trade list only has gymnasts who fit the round', async ({ visit, db }, info) => {
        const shot = camera(info, 'trade');
        const league = await addLeague(db, await addPlayer(db, 'Hana'), { roster_size: 5, up_count: 2, count_score: 1, draft_style: 'autodraft', autodraft_start_at: '2026-12-28T17:00:00Z', autodraft_completed_at: '2026-12-28T18:00:00Z', trade_mode: 'waiver', round_themes: JSON.stringify([{ t: 'class:SR', n: 'Seniors' }, { t: 'class:JR', n: 'Juniors' }, { t: 'school:Amberly', n: 'Amberly' }, { t: 'freshmen', n: 'Freshmen' }, { t: 'class:SR', n: 'Seniors' }]) });
        await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
        await addGymnasts(db, league.host, [3, 6, 1, 8, 7]);
        const page = await visit(`/leagues/${league.host.id}/trades`, league.host.player);
        await page.getByRole('button', { name: 'Add trades' }).click();
        const dialog = page.getByRole('dialog');
        const name = async (id: number) => (await db.query("select first_name || ' ' || last_name as n from gymnasts where id = $1", [id])).rows[0].n as string;
        const pick = (n: string) => dialog.locator('.tr-pick:visible', { hasText: n }).locator('.tr-pick__hit').click({ position: { x: 8, y: 20 } });
        await expect(dialog.getByText('takes over her round and has to fit its theme')).toBeVisible();
        // A sophomore who isn't at Amberly fits nothing here.
        await dialog.getByPlaceholder(/search/i).fill(await name(5));
        await expect(dialog.getByText(/No match in the draft pool/)).toBeVisible();
        await dialog.getByPlaceholder(/search/i).fill('');
        await shot(page, 'want');
        await dialog.getByPlaceholder(/search/i).fill(await name(15));
        await pick(await name(15));
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        // Only the two senior rounds.
        await expect(dialog.locator('.tr-pick:visible')).toHaveCount(2);
        await expect(dialog.getByText('Round 1: Seniors')).toBeVisible();
        await shot(page, 'drop');
        await fitsAcross(page);
        await pick(await name(3));
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        await dialog.getByRole('button', { name: 'Submit list' }).click();
        await expect.poll(async () => (await db.query('select add_gymnast_id::int as a, drop_gymnast_id::int as d from waiver_claims where league_member_id = $1', [league.host.id])).rows).toEqual([{ a: 15, d: 3 }]);

        await page.getByText('Host', { exact: true }).last().click();
        await page.getByRole('button', { name: /Make a (roster )?move/ }).first().click();
        await expect(dialog.getByText('Round 2: Juniors')).toBeVisible();
        await shot(page, 'host');
        await pick(await name(6));
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        await dialog.getByPlaceholder(/search/i).fill(await name(11));
        await expect(dialog.getByText(/No match in the draft pool/)).toBeVisible();
        await dialog.getByPlaceholder(/search/i).fill(await name(10));
        await pick(await name(10));
        await shot(page, 'host-add');
    });
});

test.describe('the order of the pages', () => {
    test.use({ moment: 'preseason' });

    test('a bigger team after the themes: the host looks at them again before finishing', async ({ visit, db }) => {
        await db.query('update discord_settings set live_on = true, test_on = true');
        const page = await visit('/join', await addPlayer(db, 'Hana'));
        await page.getByRole('button', { name: 'Start a league' }).click();
        const wizard = page.getByRole('dialog');
        await pickDraft(wizard, 'Live draft');
        await toPage(wizard, 'How do players pick?');
        // The pick order is here, not with the draft time.
        await wizard.locator('summary', { hasText: 'Pick order' }).click();
        await wizard.getByRole('button', { name: /^Fixed/ }).click();
        await toPage(wizard, 'Who can be drafted?');
        await wizard.locator('summary', { hasText: 'A theme for each round' }).click();
        await wizard.getByRole('radio', { name: /^You pick a theme/ }).click();
        await next(wizard);
        await heading(wizard, 'Pick a theme for each round');
        await wizard.getByRole('button', { name: 'Fill them in for me' }).click();
        await toPage(wizard, 'How do teams score?');
        await wizard.getByText('Set your own numbers').click();
        const size = wizard.getByRole('textbox', { name: 'Gymnasts per team' });
        await size.fill('22');
        await size.blur();
        await expect(wizard.getByText(/there are 22 rounds now/)).toBeVisible();
        await toPage(wizard, 'When is the live draft?');
        await expect(wizard.locator('summary', { hasText: 'Pick order' })).toHaveCount(0);
        await toPage(wizard, 'Do you have all your players?');
        await next(wizard);
        await heading(wizard, 'Pick a theme for each round');
        await expect(wizard.locator('.rt__list > li')).toHaveCount(22);
        await next(wizard);
        await heading(wizard, 'Check your league');
        await expect(wizard.getByRole('button', { name: /^Picking/ })).toContainText('Fixed, random order');
    });
});
