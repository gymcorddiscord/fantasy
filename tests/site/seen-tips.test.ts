import type { Client } from 'pg';
import { addGymnasts, addLeague, addPlayer } from '../lib/world.mjs';
import { expect, seeTips, test } from './fixtures';

const DAY = 86_400_000;
const onAccount = async (db: Client, who: { id: string }): Promise<string[]> => (await db.query('select seen_tips from profiles where id = $1', [who.id])).rows[0].seen_tips;

/** A host whose team was just drafted, so Lineups has a card and two glowing menus to show. */
async function drafted(db: Client) {
    const { host } = await addLeague(db, await addPlayer(db, 'Host'), { autodraft_completed_at: new Date(Date.parse('2027-01-26T17:00:00Z') - DAY).toISOString() });
    await addGymnasts(db, host, [201, 202, 203]);
    return { me: host.player, id: host.id, lineups: `/leagues/${host.id}/lineups` };
}

test('What you’ve seen on one device doesn’t show on another', async ({ visit, db }) => {
    const { me, id, lineups } = await drafted(db);
    const phone = await visit(lineups, me);
    const card = phone.getByRole('region', { name: 'Your team is drafted' });
    await expect(card).toBeVisible();
    // Its X is as big as on the site's other cards, in a button big enough to tap.
    const x = card.getByRole('button', { name: 'Close' });
    expect((await x.locator('svg').boundingBox())!.width).toBeGreaterThanOrEqual(22);
    expect((await x.boundingBox())!.height).toBeGreaterThanOrEqual(43.9);
    await expect(phone.locator('.lu-glow')).toHaveCount(2);
    // Looking at the card isn't closing it: it's still there next time, until the X.
    await expect.poll(() => onAccount(db, me)).toContain('lineup-menus');
    await phone.reload();
    await expect(card).toBeVisible();
    expect(await onAccount(db, me)).not.toContain(`drafted:${id}`);
    await card.getByRole('button', { name: 'Close' }).click();
    await expect(card).toHaveCount(0);
    await expect.poll(() => onAccount(db, me)).toEqual(expect.arrayContaining([`drafted:${id}`, 'lineup-menus']));
    expect(await phone.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('unsaved-tips')))).toEqual([]);

    const computer = await visit(lineups, me);
    await expect(computer.getByRole('button', { name: 'Lineup options' })).toBeVisible();
    await computer.waitForTimeout(1200);
    await expect(computer.locator('.lu-glow')).toHaveCount(0);
    await expect(computer.getByRole('region', { name: 'Your team is drafted' })).toHaveCount(0);
});

test('What was closed before accounts kept track carries over, in one request', async ({ visit, db }) => {
    const { me, id, lineups } = await drafted(db);
    const page = await visit('/gymnasts', me);
    const saves: string[] = [];
    page.on('request', (r) => r.url().includes('/rpc/mark_tips_seen') && saves.push(r.postData()!));
    await page.goto('/fantasy/favicon.png'); // an open site would already start saving
    await page.evaluate(
        ([user, member]) => {
            for (const key of ['fre-switchers-done', 'fre-league-list-lineups', 'fre-draft-list-done', 'fre-lineup-menus-seen']) localStorage.setItem(`gymcord-${key}:${user}`, '2026-12-23T00:00:00Z');
            for (const key of ['drafted-seen', 'draft-confetti']) localStorage.setItem(`gymcord-${key}:${member}`, '2026-12-23T00:00:00Z');
            localStorage.setItem('gymcord-announce-seen:77', '1');
            localStorage.setItem('gymcord-announce-seen:undefined', '1');
            localStorage.setItem(`gymcord-whats-new:${user}`, '2026-12-formats-2');
            localStorage.setItem(`gymcord-whats-new-beta:${user}`, '2026-12-formats-2');
            // Someone else who uses this browser.
            localStorage.setItem('gymcord-fre-league-list-place:somebody-else', '1');
        },
        [me.id, String(id)]
    );
    await seeTips(db, me, []);
    await page.goto(`/fantasy/#${lineups}`);
    await expect(page.getByRole('button', { name: 'Lineup options' })).toBeVisible();
    await page.waitForTimeout(1200);
    await expect(page.locator('.lu-glow')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Your team is drafted' })).toHaveCount(0);
    expect((await onAccount(db, me)).sort()).toEqual(
        ['announce-card:77', `draft-confetti:${id}`, `drafted:${id}`, 'draft-list-guide', 'league-list-lineups', 'lineup-menus', 'switcher-tour', 'whats-new:2026-12-formats-2', 'whats-new-beta:2026-12-formats-2'].sort()
    );
    await page.reload();
    await expect(page.getByRole('button', { name: 'Lineup options' })).toBeVisible();
    await page.waitForTimeout(500);
    expect(saves).toHaveLength(1);
});

test('A tip stays away when saving fails, and is saved on a later visit', async ({ visit, db }) => {
    const { me, id, lineups } = await drafted(db);
    const page = await visit('/gymnasts', me);
    const card = page.getByRole('region', { name: 'Your team is drafted' });
    let tries = 0;
    await page.route('**/rpc/mark_tips_seen', (route) => {
        tries++;
        return route.abort();
    });
    await page.goto(`/fantasy/#${lineups}`);
    await expect(card).toBeVisible();
    await expect(page.locator('.lu-glow')).toHaveCount(2);
    await card.getByRole('button', { name: 'Close' }).click();
    await expect.poll(() => tries).toBeGreaterThan(0);
    for (const working of [false, true]) {
        if (working) await page.unroute('**/rpc/mark_tips_seen');
        await page.reload();
        await expect(page.getByRole('button', { name: 'Lineup options' })).toBeVisible();
        await page.waitForTimeout(1200);
        await expect(card).toHaveCount(0);
        await expect(page.locator('.lu-glow')).toHaveCount(0);
    }
    await expect.poll(() => onAccount(db, me)).toEqual(expect.arrayContaining([`drafted:${id}`, 'lineup-menus']));
});

test('An account without a list shows no tips, rather than the same ones every time', async ({ visit, db }) => {
    const { me, lineups } = await drafted(db);
    const page = await visit('/gymnasts', me);
    await page.route('**/rest/v1/profiles?**', async (route) => {
        const answer = await route.fetch();
        const { seen_tips: _, ...profile } = await answer.json();
        return route.fulfill({ response: answer, json: profile });
    });
    await page.goto('/fantasy/favicon.png'); // so the next page starts fresh
    await page.goto(`/fantasy/#${lineups}`);
    await expect(page.getByRole('button', { name: 'Lineup options' })).toBeVisible();
    await page.waitForTimeout(1200);
    await expect(page.locator('.lu-glow')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Your team is drafted' })).toHaveCount(0);
});
