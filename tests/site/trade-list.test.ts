import { type Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, test } from './fixtures';

/** Pictures of each step, when SHOTS names a folder. */
const SHOTS = process.env.SHOTS;
test.use({ moment: 'season' });

const nameOf = async (db: any, id: number) => (await db.query("select first_name || ' ' || last_name as n from gymnasts where id = $1", [id])).rows[0].n as string;
const savedList = async (db: any, team: { id: number }) =>
    (await db.query("select add_gymnast_id::int as add, drop_gymnast_id::int as drop from waiver_claims where league_member_id = $1 and status = 'pending' order by rank, id", [team.id])).rows.map((r: any) => [r.add, r.drop]);

async function team(db: any, settings = {}, roster = [11, 12, 13, 14, 15]) {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { waiver_priority: 'reverse_fixed', ...settings });
    await addTeam(db, league, await addPlayer(db, 'Rival'), 'Rival Team');
    await addGymnasts(db, league.host, roster);
    return league.host;
}

/** A long list that was saved earlier: gymnasts 16 and up, for each of the five on the team. */
const fill = (db: any, mine: any, count: number) =>
    db.query(`insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank) select $1, $2, 16 + (i - 1) / 5, 11 + (i - 1) % 5, i from generate_series(1, $3::int) i`, [mine.leagueId, mine.id, count]);

async function open(page: Page) {
    await page.getByRole('button', { name: 'Add trades' }).click();
    const dialog = page.getByRole('dialog');
    const row = (name: string) => dialog.locator('.tr-pick:visible', { hasText: name });
    // The left edge of the row: a tap on her name opens her stats instead.
    const choose = (name: string) => row(name).locator('.tr-pick__hit').click({ position: { x: 8, y: 20 } });
    return {
        dialog,
        next: () => dialog.getByRole('button', { name: 'Next', exact: true }).click(),
        want: async (name: string) => {
            await dialog.getByPlaceholder(/search/i).fill(name);
            await choose(name);
        },
        drop: choose,
        rows: () => dialog.locator('.tl-rows > li'),
        /** "Ada Archer" and "Opal Archer" of each row, top to bottom. */
        read: () => dialog.locator('.tl-rows .tl-who').evaluateAll((es) => es.map((e) => e.childNodes[0].textContent))
    };
}

test('several to add and several to drop become one list, saved in the player’s order', async ({ visit, db }, info) => {
    const mine = await team(db);
    const [a, b, x, y] = [await nameOf(db, 1), await nameOf(db, 2), await nameOf(db, 14), await nameOf(db, 15)];
    const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
    const shot = async (n: string) => SHOTS && page.screenshot({ path: `${SHOTS}/${info.project.name}-trade-list-${n}.png` });
    const t = await open(page);
    await expect(t.dialog.getByRole('button', { name: '3 Prioritize' })).toBeDisabled();
    await t.want(a);
    await t.want(b);
    await shot('1');
    await t.next();
    await t.drop(x);
    await t.drop(y);
    await shot('2');
    // The narrowest phone: the steps stay on one line. The fixture checks nothing sits under the scroll bar.
    if (info.project.name === 'phone') {
        const { width, height } = page.viewportSize()!;
        await page.setViewportSize({ width: 320, height });
        expect((await t.dialog.locator('.tr-steps').boundingBox())!.height).toBeLessThan(50);
        await page.setViewportSize({ width, height });
    }
    await t.next();
    expect(await t.read()).toEqual([a, x, b, x, a, y, b, y]);
    expect(await problems(page, 'prioritize')).toEqual([]);

    // Arrow keys on the dots move a trade, and stay on it.
    await t.dialog.locator('.tl-rows .dls__grip').nth(3).focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp');
    expect(await t.read()).toEqual([b, y, a, x, b, x, a, y]);
    await expect(t.dialog.locator('.tl-rows .dls__grip').first()).toBeFocused();
    // A typed number too.
    await t.dialog.getByRole('button', { name: `Number 4, ${a} for ${y}. Type a new spot.` }).click();
    await t.dialog.getByRole('textbox', { name: /^New spot for/ }).fill('2');
    await page.keyboard.press('Enter');
    expect(await t.read()).toEqual([b, y, a, y, a, x, b, x]);

    // Removed ones wait at the bottom, and come back last.
    await t.dialog.getByRole('button', { name: `Remove ${a} for ${y}` }).click();
    await t.dialog.getByRole('button', { name: `Remove ${b} for ${x}` }).click();
    await expect(t.dialog.getByRole('heading', { name: 'Trades you removed' })).toBeVisible();
    expect(await problems(page, 'removed')).toEqual([]);
    await shot('3');
    await t.dialog.getByRole('button', { name: `Add back ${a} for ${y}` }).click();
    expect(await t.read()).toEqual([b, y, a, x, a, y]);

    await t.dialog.getByRole('button', { name: 'Submit list' }).click();
    await expect(page.getByText('Trade list submitted')).toBeVisible();
    await expect.poll(() => savedList(db, mine)).toEqual([[2, 15], [1, 14], [1, 15]]);
    await expect(page.locator('.tr-claim')).toHaveCount(3);
    await shot('4');

    // A second list goes after the first, without the trades that are there already.
    const again = await open(page);
    await again.want(b);
    await again.next();
    await again.drop(x);
    await again.drop(y);
    await again.next();
    expect(await again.read()).toEqual([b, x]);
    await expect(again.dialog.getByText('These go after the 3 trades already on your list. One of these trades was already on your list, so it isn’t shown again.')).toBeVisible();
    // Numbers carry on from the list that's there, so this one is number 4.
    await expect(again.dialog.getByRole('button', { name: `Number 4, ${b} for ${x}. Type a new spot.` })).toBeVisible();
    await again.dialog.getByRole('button', { name: 'Submit list' }).click();
    await expect.poll(() => savedList(db, mine)).toEqual([[2, 15], [1, 14], [1, 15], [2, 14]]);
});

test('dragging the dots moves a trade', async ({ visit, db, isMobile }) => {
    test.skip(isMobile, 'a mouse drag; the draft list’s own tests cover fingers');
    const mine = await team(db);
    const [a, b, x] = [await nameOf(db, 1), await nameOf(db, 2), await nameOf(db, 15)];
    const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
    const t = await open(page);
    await t.want(a);
    await t.want(b);
    await t.next();
    await t.drop(x);
    await t.next();
    const [from, to] = [await t.dialog.locator('.dls__grip').nth(1).boundingBox(), await t.rows().first().boundingBox()];
    await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
    await page.mouse.down();
    await page.mouse.move(from!.x + from!.width / 2, to!.y + 4, { steps: 12 });
    await page.mouse.up();
    await expect.poll(t.read).toEqual([b, x, a, x]);
});

test('with an open spot nobody has to go, and only a safety stop at 100 ends a list', async ({ visit, db }) => {
    const mine = await team(db, { roster_size: 6 });
    await fill(db, mine, 90);
    const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
    const t = await open(page);
    for (const id of [1, 2, 3]) await t.want(await nameOf(db, id));
    await t.next();
    await t.dialog.getByRole('button', { name: 'Nobody. I have an open spot' }).click();
    for (const id of [11, 12, 13, 14, 15]) await t.drop(await nameOf(db, id));
    await t.next();
    await expect(t.rows()).toHaveCount(18);
    await expect(t.dialog.getByText('That’s 8 too many. Your list can hold up to 100 trades, counting the 90 you already have. Remove some here, or go back and pick fewer gymnasts.')).toBeVisible();
    await expect(t.dialog.getByRole('button', { name: 'Submit list' })).toBeDisabled();
    for (let i = 0; i < 8; i++) await t.dialog.locator('.tl-rows .dl-remove').last().click();
    await t.dialog.getByRole('button', { name: 'Submit list' }).click();
    await expect.poll(async () => (await savedList(db, mine)).length).toBe(100);
    expect((await savedList(db, mine)).slice(90, 94)).toEqual([[1, null], [2, null], [3, null], [1, 11]]);
    await expect(page.getByText('Your list is full at 100 trades. Remove one to add another.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add trades' })).toBeDisabled();
});

test('a long saved list starts short, and a typed number moves a trade a long way', async ({ visit, db }, info) => {
    const mine = await team(db);
    await fill(db, mine, 40);
    const was = await savedList(db, mine);
    const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
    const cards = page.locator('.tr-claim');
    await expect(cards).toHaveCount(10);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-long-saved.png`, fullPage: true });
    await page.getByRole('button', { name: 'Show all 40 trades' }).click();
    await expect(cards).toHaveCount(40);
    expect(await problems(page, 'a long list')).toEqual([]);

    // One request saves the whole order.
    let saves = 0;
    page.on('request', (r) => { if (r.method() !== 'GET' && /waiver_claims|order_trade_list/.test(r.url()) && r.method() !== 'OPTIONS') saves++; });
    await cards.last().getByRole('button', { name: /^Number 40,/ }).click();
    await page.getByRole('textbox', { name: /^New spot for/ }).fill('1');
    await page.keyboard.press('Enter');
    await expect.poll(() => savedList(db, mine)).toEqual([was[39], ...was.slice(0, 39)]);
    await expect(page.locator('.toast', { hasText: /^Moved .+ to number 1$/ })).toBeVisible();
    expect(saves).toBe(1);

    await cards.first().getByRole('button', { name: 'Move down' }).click();
    await expect.poll(() => savedList(db, mine)).toEqual([was[0], was[39], ...was.slice(1, 39)]);
    await page.getByRole('button', { name: 'Show fewer' }).click();
    await expect(cards).toHaveCount(10);
    await expect(cards.last()).toBeInViewport();

    // Moved out of sight, it says where it went. The box to type in doesn't push the card aside.
    await cards.last().getByRole('button', { name: 'Move down' }).click();
    await expect(page.locator('.toast', { hasText: /^Moved .+ to number 11$/ })).toBeVisible();
    const x = async () => (await cards.first().locator('.tr-claim__body').boundingBox())!.x;
    const rest = await x();
    await cards.first().getByRole('button', { name: /^Number 1,/ }).click();
    expect(await x()).toBe(rest);
    await page.keyboard.press('Escape');

    // Undo puts a removed trade back where it was.
    const now = await savedList(db, mine);
    await cards.nth(2).getByRole('button', { name: 'Remove' }).click();
    await expect.poll(() => savedList(db, mine)).toEqual(now.filter((_: any, i: number) => i !== 2));
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => savedList(db, mine)).toEqual(now);

    // New ones go at the end, so the whole list opens.
    const t = await open(page);
    await t.want(await nameOf(db, 1));
    await t.next();
    await t.drop(await nameOf(db, 15));
    await t.next();
    await t.dialog.getByRole('button', { name: 'Submit list' }).click();
    await expect(cards).toHaveCount(41);
});

test('a list that doesn’t save says so, and is still there to submit again', async ({ visit, db }) => {
    const mine = await team(db);
    const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
    const t = await open(page);
    await t.want(await nameOf(db, 1));
    await t.next();
    await t.drop(await nameOf(db, 14));
    await t.drop(await nameOf(db, 15));
    await t.next();
    await page.route('**/rest/v1/waiver_claims?*', (r) => (r.request().method() === 'POST' ? r.abort() : r.fallback()), { times: 1 });
    await t.dialog.getByRole('button', { name: 'Submit list' }).click();
    await expect(t.dialog.getByRole('alert')).toBeVisible();
    await expect(t.rows()).toHaveCount(2);
    expect(await savedList(db, mine)).toEqual([]);
    await t.dialog.getByRole('button', { name: 'Submit list' }).click();
    await expect.poll(() => savedList(db, mine)).toEqual([[1, 14], [1, 15]]);
});

test('one per school: she only replaces her schoolmate, the others can replace anyone', async ({ visit, db }) => {
    // 1 and 11 are from the same school.
    const mine = await team(db, { pool_limit: 'one_per_school' }, [11, 12, 13]);
    const [mate, other, free] = [await nameOf(db, 1), await nameOf(db, 11), await nameOf(db, 6)];
    const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
    const t = await open(page);
    await t.want(mate);
    await t.want(free);
    await t.next();
    await expect(t.dialog.getByText(`${mate} can only replace ${other}.`)).toBeVisible();
    await t.dialog.getByRole('button', { name: 'Nobody. I have an open spot' }).click();
    await t.next();
    expect(await t.read()).toEqual([mate, other, free, other, free, 'Nobody (open spot)']);
    await t.dialog.getByRole('button', { name: 'Submit list' }).click();
    await expect.poll(() => savedList(db, mine)).toEqual([[1, 11], [6, 11], [6, null]]);
});

test('the injury icon is on every step, the saved list and a trade request', async ({ visit, db }, info) => {
    // Computers wait for phones, so they don't change the same gymnast at the same time.
    const [wanted, dropped] = info.project.name === 'phone' ? [31, 14] : [32, 15];
    const before = (await db.query('select id, injury_status from gymnasts where id = any ($1)', [[wanted, dropped]])).rows;
    await db.query("update gymnasts set injury_status = 'short_term' where id = any ($1)", [[wanted, dropped]]);
    try {
        const mine = await team(db, { manual_injury_trades: true, any_reason_swaps: true });
        const [a, x] = [await nameOf(db, wanted), await nameOf(db, dropped)];
        await db.query("insert into trade_requests (league_id, league_member_id, drop_ids, add_ids, reason) values ($1, $2, $3, $4, 'Hurt')", [mine.leagueId, mine.id, [dropped], [wanted]]);
        const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
        const t = await open(page);
        await t.want(a);
        await expect(t.dialog.locator('.tr-pick:visible', { hasText: a }).locator('.tr-g__mark--injured')).toHaveCount(1);
        await t.next();
        await expect(t.dialog.locator('.tr-pick:visible', { hasText: x }).locator('.tr-g__mark--injured')).toHaveCount(1);
        await t.drop(x);
        await t.next();
        await expect(t.dialog.locator('.tl-rows .tr-g__mark--injured')).toHaveCount(2);
        await t.dialog.getByRole('button', { name: 'Submit list' }).click();
        await expect(page.locator('.tr-claim .tr-g__mark--injured')).toHaveCount(2);
        await page.getByRole('tab', { name: 'Requests' }).click();
        await expect(page.locator('.tq-ticket .tr-g__mark--injured')).toHaveCount(2);
    } finally {
        for (const r of before) await db.query('update gymnasts set injury_status = $2 where id = $1', [r.id, r.injury_status]);
    }
});

test('How waiver wire trades work opens that answer in a new tab', async ({ visit, db }) => {
    const mine = await team(db);
    const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
    const t = await open(page);
    await t.want(await nameOf(db, 1));
    await t.next();
    await t.drop(await nameOf(db, 15));
    await t.next();
    const [faq] = await Promise.all([page.context().waitForEvent('page'), t.dialog.getByRole('link', { name: 'How waiver wire trades work' }).click()]);
    await expect(faq.getByText('Trade lists are settled once a week')).toBeInViewport();
    await expect(faq.locator('details[open]')).toHaveCount(1);
    await expect(t.rows()).toHaveCount(1);
});
