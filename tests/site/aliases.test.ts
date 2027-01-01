import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, test } from './fixtures';
import { finish, pickDraft, toPage } from './wizard';

const SHOTS = process.env.SHOTS;
const NAMES = ['Pikachu', 'Eevee', 'Snorlax', 'Mewtwo', 'Ditto', 'Onix', 'Abra', 'Seel', 'Jynx', 'Gengar', 'Lapras', 'Vulpix'];
const ROW = /^(Pikachu|Eevee|Snorlax|Mewtwo|Ditto|Onix)/;
const NOTE = 'Each alias stands for a gymnast. You’ll find out who when the draft ends.';
const as = async (db: any, who: any, sql: string, args: unknown[]) => {
    await db.query('begin');
    await db.query("select set_config('request.jwt.claims', $1, true), set_config('role', 'authenticated', true)", [JSON.stringify({ sub: who.id, role: 'authenticated' })]);
    const r = await db.query(sql, args);
    await db.query('commit');
    return r.rows;
};
const nameOf = async (db: any, id: number) => (await db.query("select first_name || ' ' || last_name as n from gymnasts where id = $1", [id])).rows[0].n as string;

/** The host gives up their team. */
async function onlyHost(db: any, league: any) {
    await db.query('delete from league_members where id = $1', [league.host.id]);
    league.host.id = (await db.query("insert into league_members (league_id, user_id, team_name, is_playing) values ($1, $2, 'Host', false) returning id::int", [league.id, league.host.player.id])).rows[0].id;
}

/** A live draft league with twelve aliases for gymnasts 1 to 12. With 'host', the host has no team. */
async function setUp(db: any, mode: 'host' | 'site', settings = {}) {
    const host = await addPlayer(db, 'Hana');
    const league = await addLeague(db, host, { draft_style: 'live', draft_order: 'snake', random_draft_order: false, autodraft_start_at: '2026-12-28T17:00:00Z', up_count: 2, count_score: 1, max_teams: 2, ...settings });
    if (mode === 'host') await onlyHost(db, league);
    await as(db, host, 'select update_league_settings($1, $2)', [league.id, JSON.stringify({ alias_mode: mode })]);
    const one = mode === 'host' ? await addTeam(db, league, await addPlayer(db, 'Ana'), 'Ana Team') : league.host;
    const two = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    await as(db, host, 'select save_aliases($1, $2)', [league.id, JSON.stringify(mode === 'host' ? { add: NAMES.map((name, i) => ({ name, gymnast_id: i + 1 })) } : { add: NAMES.map((name) => ({ name })), gymnasts: Array.from({ length: NAMES.length + 10 }, (_, i) => i + 1) })]);
    return { league, host, one, two };
}
const shoot = (page: Page, project: string) => async (n: string, fullPage = false) => {
    await fitsAcross(page);
    if (SHOTS) await page.waitForTimeout(400), await page.screenshot({ path: `${SHOTS}/${project}-${n}.png`, fullPage });
};

test.describe('before the draft', () => {
    test.use({ moment: 'preseason' });

    test('a host turns aliases on, then adds them one by one and from a list', async ({ visit, db }, info) => {
        const host = await addPlayer(db, 'Host');
        const page = await visit('/join', host);
        const shot = shoot(page, info.project.name);
        await page.getByRole('button', { name: 'Start a league' }).click();
        const wizard = page.getByRole('dialog');
        const box = wizard.getByRole('radio', { name: /^Aliases/ });
        await pickDraft(wizard, 'We already drafted');
        await toPage(wizard, 'Did your draft have any rules?');
        await wizard.locator('summary', { hasText: 'Gymnasts' }).click();
        await expect(box).toHaveCount(0);
        for (let i = 0; i < 2; i++) await wizard.getByRole('button', { name: /Back/ }).click();
        await pickDraft(wizard, 'Live draft');
        await wizard.getByRole('checkbox', { name: /^Hard mode/ }).check();
        await toPage(wizard, 'Who can be drafted?');
        await wizard.locator('summary', { hasText: 'Gymnasts' }).click();
        await box.check();
        await expect(wizard.getByText(/Hard mode is off/)).toBeVisible();
        for (const topic of ['Limits', 'A theme for each round']) await expect(wizard.locator('summary', { hasText: topic })).toHaveCount(0);
        await shot('01-create');
        await toPage(wizard, 'Your team', { league: 'Pokemon League' });
        await expect(wizard.getByText(/match the aliases to gymnasts at random/)).toBeVisible();
        await shot('02-team');
        await wizard.getByRole('checkbox', { name: /playing in this league/ }).uncheck();
        await expect(wizard.getByText(/match the aliases to gymnasts yourself/)).toBeVisible();
        await finish(wizard, page, 'Pokemon League');
        const { id, member } = (await db.query("select l.id, m.id as member from leagues l join league_members m on m.league_id = l.id where l.commissioner_id = $1 and l.alias_mode = 'host' and l.pool_limit is null", [host.id])).rows[0];

        await page.goto(`/fantasy/#/leagues/${member}`);
        await page.reload();
        await shot('03-draft-tab-host', true);
        await page.getByRole('link', { name: 'Add aliases' }).click();
        await expect(page.getByRole('heading', { name: 'Aliases', level: 1 })).toBeVisible();
        await shot('04-aliases-empty', true);
        await page.getByRole('button', { name: 'Add an alias' }).click();
        const popUp = page.getByRole('dialog');
        await popUp.getByLabel('Alias').fill('Pikachu');
        await popUp.getByPlaceholder('Search for the gymnast').fill('Ada Archer');
        await shot('05-add');
        await popUp.getByRole('button', { name: /Ada Archer/ }).first().click();
        await popUp.getByRole('button', { name: 'Add alias' }).click();
        await expect(popUp.getByLabel('Alias')).toHaveValue('');
        await popUp.getByLabel('Alias').fill('Eevee');
        await popUp.getByPlaceholder('Search for the gymnast').fill('Ada Archer');
        await expect(popUp.getByRole('button', { name: /Already Pikachu/ })).toBeDisabled();
        await popUp.getByRole('button', { name: 'Done' }).click();

        const [three, four] = [await nameOf(db, 3), await nameOf(db, 4)];
        await page.getByRole('button', { name: 'Paste a list' }).click();
        await popUp.getByRole('textbox').fill(`Snorlax, ${three}\nMewtwo, ${four}\nDitto, Nobody Atall\nOnix, Ada Archer`);
        await shot('06-paste');
        await popUp.getByRole('button', { name: 'Add aliases' }).click();
        await expect(popUp.getByText(/no gymnast called/)).toBeVisible();
        await expect(popUp.getByText('Ada Archer is already Pikachu.')).toBeVisible();
        await shot('07-paste-check');
        await popUp.getByRole('button', { name: 'Add 4 aliases' }).click();
        await expect(page.getByRole('button', { name: ROW })).toHaveCount(5);
        await expect(page.getByRole('button', { name: /^Ditto\s*Pick a gymnast/ })).toBeVisible();
        await shot('08-aliases', true);
        expect(await problems(page)).toEqual([]);
        await page.getByRole('button', { name: /^Snorlax/ }).click();
        await popUp.getByRole('button', { name: 'Remove this alias' }).click();
        await expect(page.getByRole('button', { name: ROW })).toHaveCount(4);
        expect((await db.query('select count(*)::int n from league_aliases where league_id = $1', [id])).rows[0].n).toBe(4);
    });

    test('a host with a team only picks the names and the gymnasts', async ({ visit, db }, info) => {
        const { league, host } = await setUp(db, 'site');
        const page = await visit(`/leagues/${league.host.id}/aliases`, host);
        const shot = shoot(page, info.project.name);
        await expect(page.getByText(/at random, so you’ll find out when everyone else does/)).toBeVisible();
        await page.getByRole('button', { name: 'Paste a list' }).click();
        await page.getByRole('dialog').getByRole('textbox').fill('Togepi\nMeowth');
        await page.getByRole('dialog').getByRole('button', { name: 'Add aliases' }).click();
        await expect(page.getByText('2 more needed')).toBeVisible();
        await shot('10-aliases-site', true);
        await page.getByRole('button', { name: 'Add 2 from the Gymcord list' }).click();
        await expect(page.getByText('2 more needed')).toHaveCount(0);
        expect((await db.query('select count(*)::int n from league_alias_gymnasts where league_id = $1', [league.id])).rows[0].n).toBe(24);
        // No name of a gymnast anywhere on a row.
        await expect(page.locator('.al-who')).toHaveCount(0);
    });

    test('only the host gets the page', async ({ visit, db }) => {
        const { one } = await setUp(db, 'host');
        const page = await visit(`/leagues/${one.id}/aliases`, one.player);
        await expect(page).toHaveURL(new RegExp(`/leagues/${one.id}$`));
    });

    test('players draft aliases and then meet their team', async ({ visit, db }, info) => {
        test.setTimeout(120_000);
        const { league, one } = await setUp(db, 'host');
        const before = await visit(`/leagues/${one.id}`, one.player);
        const shotOne = shoot(before, info.project.name);
        await before.getByRole('button', { name: /^(Not now|Close|Got it)$/ }).first().click({ timeout: 4000 }).catch(() => {});
        await expect(before.getByText(NOTE)).toBeVisible();
        await shotOne('20-draft-tab-player', true);
        await before.getByRole('button', { name: 'Pick aliases' }).first().click();
        const list = before.getByRole('dialog');
        await expect(list.getByRole('button', { name: /Add\s+Pikachu/ })).toBeVisible();
        await list.getByRole('button', { name: /Add\s+Snorlax/ }).click();
        await list.getByRole('button', { name: /Add\s+Abra/ }).click();
        await shotOne('21-draft-list');
        await expect.poll(async () => (await db.query('select count(*)::int n from alias_list_entries where league_member_id = $1', [one.id])).rows[0].n).toBe(2);

        await as(db, league.host.player, 'select live_draft_start($1)', [league.id]);
        const page = await visit(`/leagues/${one.id}/draft`, one.player);
        const shot = shoot(page, info.project.name);
        await expect(page.getByPlaceholder('Search aliases')).toBeVisible();
        await shot('22-draft-room');
        // Everyone else is on autopick, and this player for the rest too, after a look around.
        const rounds = league.roster_size ?? 5;
        for (let n = 0; n < rounds * 2; n++) {
            await db.query('select live_draft_autopick($1)', [league.id]).catch(() => {});
            const d = (await db.query('select phase from live_drafts where league_id = $1', [league.id])).rows[0];
            if (d?.phase === 'done') break;
            if (n === 4) {
                await page.reload();
                await expect(page.getByPlaceholder('Search aliases')).toBeVisible();
                if (info.project.name === 'phone') await page.getByRole('tab', { name: /Board/ }).click();
                await shot('23-board');
                const real = (await db.query("select first_name || ' ' || last_name as n from gymnasts where id <= 22")).rows.map((r: any) => r.n);
                const text = await page.locator('main').innerText();
                for (const n of real) expect(text).not.toContain(n);
            }
        }
        await page.reload();
        await expect(page).toHaveURL(new RegExp(`/leagues/${one.id}/reveal$`));
        await expect(page.getByRole('heading', { name: 'Meet your team' })).toBeVisible();
        await shot('24-reveal', true);
        const cards = page.getByRole('button', { name: /^See who / });
        await expect(cards).toHaveCount(5);
        await cards.first().click();
        await expect(cards).toHaveCount(4);
        // Lineups waits until everyone is turned over.
        await page.goto(`/fantasy/#/leagues/${one.id}/lineups`);
        await expect(page.getByRole('heading', { name: 'Meet your team' })).toBeVisible();
        await page.getByRole('button', { name: 'Show all' }).click();
        await expect(cards).toHaveCount(0);
        await page.getByText('Everyone else’s teams').click();
        await page.locator('.who__list li').last().scrollIntoViewIfNeeded();
        await expect(page.locator('.who__q')).toHaveCount(0);
        await page.waitForTimeout(400);
        await shot('25-reveal-all', true);
        expect(await problems(page)).toEqual([]);
        await page.getByRole('link', { name: 'Set your lineup' }).click();
        await expect(page).toHaveURL(/lineups$/);
        await page.goto(`/fantasy/#/leagues/${one.id}/draft-results`);
        await expect(page.getByRole('heading', { name: 'Draft results' })).toBeVisible();
        await shot('26-results', true);
    });

    test('when the draft ends, the host and everyone watching see who’s who', async ({ visit, db }, info) => {
        test.setTimeout(120_000);
        const phone = info.project.name === 'phone';
        const { league, one, two } = await setUp(db, 'host', { roster_size: 5 });
        await db.query('insert into draft_watch_links (league_id, code) values ($1, $2)', [league.id, `${league.id}`.padStart(16, 'b')]);
        await as(db, league.host.player, 'select live_draft_start($1)', [league.id]);
        const ids = (await db.query('select id::text from league_aliases where league_id = $1 order by name', [league.id])).rows.map((r: any) => r.id);
        const pick = async (n: number) => {
            // The draft pauses itself while no player is there.
            await db.query("update live_drafts set paused_ms = null, turn_ends_at = now() + interval '80 seconds', auto_at = now() + interval '80 seconds' where league_id = $1", [league.id]);
            await as(db, (Math.floor(n / 2) % 2 === n % 2 ? one : two).player, 'select live_draft_pick($1, $2, $3)', [league.id, n, `-${ids[n]}`]);
        };
        for (let n = 0; n < 9; n++) await pick(n);
        const fan = await visit(`/watch/${`${league.id}`.padStart(16, 'b')}`, await addPlayer(db, 'Fan'));
        const host = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
        await expect(fan.getByRole('tab', { name: 'Draft pool' })).toBeVisible();
        await expect(fan.getByRole('tab', { name: 'Who’s who' })).toHaveCount(0);
        await pick(9);

        const picks = (await db.query('select a.name, a.picked_by::int, g.first_name || \' \' || g.last_name as who from league_aliases a left join gymnasts g on g.id = a.gymnast_id where a.league_id = $1 order by a.name', [league.id])).rows;
        const secret = picks.filter((p: any) => !p.picked_by);
        expect(secret).toHaveLength(2);
        const drafted = (id: number) => picks.filter((p: any) => p.picked_by === id);
        for (const page of [fan, host]) {
            // It comes up by itself, one team at a time.
            await expect(page.getByRole('group', { name: /team 1 of 2/ })).toBeVisible({ timeout: 25_000 });
            for (const team of [one, two]) {
                const rows = page.locator('.who__list .al-row');
                await expect(rows).toHaveCount(5);
                // Each one turns when it's on screen.
                await rows.last().scrollIntoViewIfNeeded();
                for (const p of drafted(team.id)) await expect(rows.filter({ hasText: p.name })).toContainText(p.who);
                await fitsAcross(page);
                if (team === one) await page.getByRole('button', { name: /^Next: / }).click();
            }
            await expect.poll(() => page.locator('.who').evaluate((e) => e.getAnimations({ subtree: true }).length)).toBe(0);
            expect(await problems(page)).toEqual([]);
            // Then every pick, with both names, and never who an alias nobody drafted is.
            await page.getByRole(page === fan ? 'button' : 'link', { name: page === fan ? 'See the draft board' : 'See draft results' }).click();
            const list = page.locator(page === fan ? (phone ? '.ld-log' : '.db') : phone ? '.dr-picks' : '.db');
            await expect(list.first()).toBeVisible();
            const text = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
            for (const p of [...drafted(one.id), ...drafted(two.id)]) expect(text).toContain(p.name), expect(text).toContain(p.who);
            for (const p of secret) expect(text).not.toContain(p.who), expect(text).not.toContain(p.name);
            await fitsAcross(page);
        }
        // Once is enough: after that the host's league opens as always, and the finished draft has both names too.
        await host.goto(`/fantasy/#/leagues/${league.host.id}/draft`);
        await host.reload();
        await expect(host.getByRole('heading', { name: 'Draft finished' })).toBeVisible();
        await host.locator('summary').first().click();
        for (const p of drafted(one.id)) await expect(host.locator('.wall')).toContainText(p.name);
        await host.locator('summary').last().click();
        for (const p of [...drafted(one.id), ...drafted(two.id)]) await expect(host.locator(phone ? '.ld-log' : '.db')).toContainText(p.name);
        await expect(host.getByText('Skipped')).toHaveCount(0);
    });
});

test.describe('trades', () => {
    test.use({ moment: 'season' });

    test('an alias stays a surprise until the trade goes through', async ({ visit, db }, info) => {
        const host = await addPlayer(db, 'Hana');
        const league = await addLeague(db, host, { waiver_priority: 'reverse_fixed' });
        const jo = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
        await onlyHost(db, league);
        await addGymnasts(db, jo, [11, 12, 13, 14, 15]);
        await as(db, host, 'select update_league_settings($1, $2)', [league.id, JSON.stringify({ alias_mode: 'host' })]);

        const theirs = await visit(`/leagues/${league.host.id}/trades?tab=host`, host);
        const shotHost = shoot(theirs, info.project.name);
        await expect(theirs.getByText(/None left for trades/)).toBeVisible();
        await shotHost('30-host-tab', true);
        await theirs.getByRole('link', { name: 'Add aliases' }).click();
        await theirs.getByRole('button', { name: 'Paste a list' }).click();
        await theirs.getByRole('dialog').getByRole('textbox').fill(`Pikachu, ${await nameOf(db, 1)}\nEevee, ${await nameOf(db, 2)}`);
        await theirs.getByRole('dialog').getByRole('button', { name: 'Add aliases' }).click();
        await expect(theirs.getByText('2 aliases left for trades')).toBeVisible();
        await shotHost('31-aliases-season', true);

        const page = await visit(`/leagues/${jo.id}/trades`, jo.player);
        const shot = shoot(page, info.project.name);
        await expect(page.getByRole('button', { name: 'Download the draft pool' })).toHaveCount(0);
        await page.getByRole('button', { name: 'Add trades' }).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog.getByText(/find out who an alias is when the trade goes through/)).toBeVisible();
        await expect(dialog.locator('.tr-pick:visible')).toHaveCount(2);
        await shot('32-trade-list');
        await dialog.getByRole('button', { name: /Choose\s+Pikachu/ }).click({ position: { x: 8, y: 20 } });
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        await dialog.locator('.tr-pick:visible .tr-pick__hit').last().click({ position: { x: 8, y: 20 } });
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        await shot('33-prioritize');
        await dialog.getByRole('button', { name: 'Submit list' }).click();
        await expect(dialog).toHaveCount(0);
        await expect(page.locator('.tr-claims').getByText('Pikachu')).toBeVisible();
        await shot('34-waivers', true);
        expect(await page.locator('main').innerText()).not.toContain(await nameOf(db, 1));

        await as(db, host, 'select process_waivers_now($1, gen_random_uuid())', [league.id]);
        await page.reload();
        await expect(page.getByText(`Pikachu is ${await nameOf(db, 1)}`)).toBeVisible();
        await shot('35-won', true);
        await page.getByRole('tab', { name: 'History' }).click();
        await expect(page.getByText(`${await nameOf(db, 1)} (Pikachu)`)).toBeVisible();
        await shot('36-history', true);
    });
});
