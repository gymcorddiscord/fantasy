import type { Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'preseason' });

const LIVE = { draft_style: 'live', draft_order: 'snake', random_draft_order: false, roster_size: 5, up_count: 2, count_score: 1, draft_wheel: 'school', autodraft_start_at: '2026-12-28T17:00:00Z' };
const top = (page: Page) => page.getByRole('region', { name: 'On the clock' });
const wheel = (page: Page) => page.getByRole('region', { name: 'Wheel' });
const button = (page: Page) => wheel(page).locator('.sw__spin');
const state = (page: Page, name: string, timeout = 5000) => expect(wheel(page)).toHaveAttribute('data-state', name, { timeout });

async function start(visit: any, db: any, settings = {}) {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, ...settings });
    const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    const hana: Page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    const jo: Page = await visit(`/leagues/${other.id}/draft`, other.player);
    await expect(hana.getByRole('region', { name: 'Live draft' }).getByText('2 of 2')).toBeVisible();
    await hana.getByRole('button', { name: 'Start draft' }).click();
    await expect(top(hana).getByText('Your spin')).toBeVisible();
    return { league, hana, jo };
}
const spins = async (db: any, league: any) => (await db.query('select s.hold, s.luck, s.options, s.ncaa_team_id, t.short_name from live_draft_spins s join ncaa_teams t on t.id = s.ncaa_team_id where league_id = $1', [league.id])).rows;
async function press(page: Page) {
    await button(page).scrollIntoViewIfNeeded();
    const box = (await button(page).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
}

test('holding turns the wheel, letting go sends it off, and it stops where the database says', async ({ visit, db }, info) => {
    const { league, hana, jo } = await start(visit, db);
    const shot = (page: Page, name: string) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-hold-${name}.png` });
    // The wheel and its button are on the screen together.
    await expect(button(hana)).toHaveText('Hold to spin');
    await button(hana).scrollIntoViewIfNeeded();
    await expect(wheel(hana).locator('canvas')).toBeInViewport({ ratio: 0.98 });
    await expect(button(hana)).toBeInViewport({ ratio: 0.98 });
    await press(hana);
    await state(hana, 'holding');
    await expect(button(hana)).toHaveText('Let go to spin');
    expect(await spins(db, league)).toEqual([]);
    await hana.waitForTimeout(1500);
    await shot(hana, 'holding');
    expect(await problems(hana, 'Holding the wheel')).toEqual([]);
    await hana.mouse.up();
    await state(hana, 'turning');
    // The line around the button, which showed how long it was held, is gone.
    expect(await button(hana).locator('i').evaluate((e) => getComputedStyle(e).getPropertyValue('--held'))).toBe('0%');
    await expect(wheel(jo)).toBeVisible();
    const [saved] = await spins(db, league);
    expect(saved.hold).toBeGreaterThan(1000);
    expect(saved.hold).toBeLessThan(6000);
    await expect(top(hana).getByText(/^You spun /)).toHaveCount(0); // not before it stops
    await state(hana, 'landed', 15_000);
    // No words on the button then, only for screen readers.
    await expect(button(hana).locator('span')).toHaveClass('sr-only');
    await expect(top(hana).getByText(`You spun ${saved.short_name}`)).toBeVisible();
    // Where they let go, and what luck did to it, only confused people.
    await expect(wheel(hana).locator('.sw__say')).toBeEmpty();
    await shot(hana, 'landed');
    await fitsAcross(hana);
    await expect(jo.locator('.ld-news')).toContainText('spun', { timeout: 15_000 });
    expect(await spins(db, league)).toHaveLength(1);
});

test('it lets go by itself after 8 seconds', async ({ visit, db }) => {
    const { league, hana } = await start(visit, db);
    await press(hana);
    await state(hana, 'holding');
    await state(hana, 'turning', 12_000);
    expect((await spins(db, league))[0].hold).toBeGreaterThan(7800);
    await hana.mouse.up();
    await expect(wheel(hana)).toHaveCount(0, { timeout: 20_000 });
    expect(await spins(db, league)).toHaveLength(1);
});

test('a refresh while holding keeps the same wheel, and the keyboard works too', async ({ visit, db }) => {
    const { league, hana } = await start(visit, db);
    const held = async () => (await db.query('select ring, luck from live_draft_holds where league_id = $1', [league.id])).rows[0];
    await press(hana);
    await state(hana, 'holding');
    const before = await held();
    await hana.reload();
    // Leaving the page can count as letting go. If it didn't, the next press goes on with the same wheel.
    await expect(top(hana)).toBeVisible();
    if (!(await spins(db, league)).length) {
        await button(hana).focus();
        await hana.keyboard.down('Space');
        await state(hana, 'holding');
        expect(await held()).toEqual(before);
        await hana.waitForTimeout(400);
        await hana.keyboard.up('Space');
    }
    await expect.poll(async () => (await spins(db, league)).length).toBe(1);
    const [saved] = await spins(db, league);
    expect(saved.options).toEqual(before.ring);
    expect(saved.luck).toBe(before.luck);
});

test('“Less motion” keeps the wheel still, and this device remembers it', async ({ visit, db }) => {
    const { league, hana } = await start(visit, db);
    const less = wheel(hana).getByRole('checkbox', { name: 'Less motion' });
    await expect(less).not.toBeChecked();
    await less.check();
    await hana.reload();
    await expect(less).toBeChecked();
    const picture = () => wheel(hana).locator('canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL());
    await press(hana);
    await state(hana, 'holding');
    await hana.waitForTimeout(300);
    const first = await picture();
    await hana.waitForTimeout(700);
    expect(await picture()).toBe(first);
    await hana.mouse.up();
    await expect(top(hana).getByText(/^You spun /)).toBeVisible({ timeout: 20_000 });
    const [saved] = await spins(db, league);
    expect(saved.hold).toBeGreaterThan(800);
});

test('a page that was open since before this still spins', async ({ visit, db }) => {
    const { league, hana } = await start(visit, db);
    // What the old page sends, with its own login.
    const answer = await hana.evaluate(async (id) => {
        const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'))!;
        const seen = performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes('/rest/v1/'))!;
        const r = await fetch(`${seen.split('/rest/v1/')[0]}/rest/v1/rpc/live_draft_spin`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${JSON.parse(localStorage.getItem(key)!).access_token}` }, body: JSON.stringify({ p_league: id, p_n: 0, p_have: 0, p_undos: 0 }) });
        return r.status;
    }, league.id);
    expect(answer).toBe(200);
    expect(await spins(db, league)).toHaveLength(1);
});

test('“Less motion” stops a wheel that’s already turning, also for someone watching', async ({ visit, db }) => {
    const { hana, jo } = await start(visit, db);
    await press(hana);
    await state(hana, 'holding');
    await hana.waitForTimeout(500);
    await hana.mouse.up();
    await expect(wheel(jo)).toBeVisible();
    await wheel(jo).getByRole('checkbox', { name: 'Less motion' }).check();
    const picture = () => wheel(jo).locator('canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL());
    const first = await picture();
    await jo.waitForTimeout(500);
    expect(await picture()).toBe(first);
    await expect(wheel(jo)).toHaveCount(0, { timeout: 15_000 });
});

test('a spin that’s heard about too late doesn’t leave the button stuck', async ({ visit, db }) => {
    test.setTimeout(90_000);
    const { league, hana } = await start(visit, db, { draft_wheel: 'gymnast' });
    // The answer only comes back once the spin is long over, like on a phone that slept.
    await hana.route('**/rpc/live_draft_{spin,sync}', async (route) => {
        const answer = await route.fetch();
        await new Promise((r) => setTimeout(r, 12_000));
        await route.fulfill({ response: answer }).catch(() => {});
    });
    await press(hana);
    await state(hana, 'holding');
    await hana.mouse.up();
    await state(hana, 'gone');
    await expect.poll(async () => (await db.query('select 1 from live_draft_spins where league_id = $1', [league.id])).rowCount).toBe(1);
    await state(hana, 'idle', 40_000);
    await hana.unrouteAll({ behavior: 'ignoreErrors' });
});

test('after a school spin with the keyboard, the top says what they spun and has the focus', async ({ visit, db }) => {
    const { hana } = await start(visit, db);
    await button(hana).focus();
    await expect(button(hana)).toHaveAccessibleDescription(/timing/);
    await hana.keyboard.press('Enter');
    await expect(wheel(hana)).toHaveCount(0, { timeout: 20_000 });
    await expect(top(hana)).toBeFocused();
    await expect(top(hana)).toContainText('You spun');
});
