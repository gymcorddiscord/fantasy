import { addGymnasts, addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

// Made-up data: 10 schools of 30. Gymnasts 1, 11, 21... are from the same school.
const SHOTS = process.env.SHOTS;
const ONE = { pool_limit: 'one_per_school' };
type Db = Parameters<typeof addPlayer>[0];
const nameOf = async (db: Db, id: number): Promise<string> => (await db.query("select first_name || ' ' || last_name as n from gymnasts where id = $1", [id])).rows[0].n;
const schoolOf = (ids: number[]) => ids.map((id) => id % 10);

test.describe('before the season', () => {
    test.use({ moment: 'preseason' });

    test('a host turns it on, and everyone can read it', async ({ visit, db }, info) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z' });
        const page = await visit(`/leagues/${league.host.id}/info?settings=league`, league.host.player);
        const settings = page.getByRole('dialog');
        await settings.getByRole('tab', { name: 'Draft', exact: true }).click();
        await settings.locator('summary', { hasText: 'Limits' }).click();
        await expect(settings.getByText('AKA “one and done”')).toBeVisible();
        await settings.getByLabel('Only one gymnast per school').check();
        await expect(settings.getByText('Enough schools for 30 teams of 5.')).toBeVisible();
        await settings.getByRole('link', { name: 'Request it in feedback' }).scrollIntoViewIfNeeded();
        await fitsAcross(page);
        // All three choices fit without scrolling the pop-up sideways.
        expect(await settings.evaluate((d) => [...d.querySelectorAll('*')].filter((e) => e.clientWidth > 200 && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible').map((e) => e.className))).toEqual([]);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-1-settings.png` });
        await settings.getByRole('button', { name: 'Save changes' }).click();
        await expect(page.getByText('One gymnast per school on each team. Waivers and trades follow this too.')).toBeVisible();
        const joiner = await visit(`/join/${league.join_code}`, await addPlayer(db, 'Second'));
        await expect(joiner.getByText('One gymnast per school on each team')).toBeVisible();
    });

    test('a live draft hides schools you already have', async ({ visit, db }, info) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'), { ...ONE, draft_style: 'live', draft_order: 'fixed', random_draft_order: false, autodraft_start_at: '2027-01-05T01:00:00Z' });
        const second = await addTeam(db, league, await addPlayer(db, 'Player'));
        await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, 11, 1), ($1, 2, 2)', [league.host.id]);
        const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
        await page.getByRole('button', { name: /^Start/ }).click();
        await page.getByRole('button', { name: 'Start now' }).click();
        const pool = page.locator('.tr-fa');
        await expect(pool.getByText('Each team can have one gymnast per school.')).toBeVisible();
        await pool.getByPlaceholder(/search/i).fill('Ada Archer');
        await pool.getByRole('button', { name: 'Draft Ada Archer' }).click();
        await page.locator('.ld-pickbar').getByRole('button', { name: /^Draft / }).click();
        await expect.poll(() => roster(db, league.host)).toEqual([1]);

        // The other player still sees that school, and picks from it.
        const theirs = await visit(`/leagues/${second.id}/draft`, second.player);
        const other = await nameOf(db, 21);
        await theirs.locator('.tr-fa').getByPlaceholder(/search/i).fill(other);
        await theirs.locator('.tr-fa').getByRole('button', { name: `Draft ${other}` }).click();
        await theirs.locator('.ld-pickbar').getByRole('button', { name: /^Draft / }).click();
        await expect.poll(() => roster(db, second)).toEqual([21]);

        await expect(pool.getByText('so schools you already have are hidden')).toBeVisible();
        const blocked = await nameOf(db, 11);
        await pool.getByPlaceholder(/search/i).fill(blocked);
        await expect(pool.getByRole('button', { name: `Draft ${blocked}` })).toHaveCount(0);
        await pool.getByPlaceholder(/search/i).fill('');
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-2-live.png` });
        await page.getByRole('tab', { name: /list/i }).click();
        // 11 shares a school with the pick, so only 2 is left.
        const mine = page.locator('.ld-listpanel');
        const names = mine.locator('.dls__list .tr-g__name');
        await expect(mine.getByText('1 hidden, one gymnast per school')).toBeVisible();
        await expect(mine.getByRole('heading', { name: 'Draft list (1)' })).toBeVisible();
        await expect(mine.getByText(await nameOf(db, 2))).toBeVisible();
        await expect(mine.getByText(blocked)).toHaveCount(0);
        await fitsAcross(page);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-2-list.png` });

        // Undoing the picks brings her back, still first. The page has to know about the last pick to undo it.
        const clock = page.getByRole('region', { name: 'On the clock' });
        await expect(clock).toContainText(other);
        for (let i = 0; i < 2; i++) {
            await page.getByRole('button', { name: 'Undo last pick' }).click();
            await page.getByRole('button', { name: 'Undo the pick' }).click();
            await expect.poll(async () => (await db.query('select count(*)::int as n from live_draft_picks where league_id = $1', [league.id])).rows[0].n).toBe(1 - i);
            // The page has to catch up, or its news of the first undo closes the second question.
            await expect(clock).not.toContainText(other);
        }
        await expect(names).toHaveCount(2);
        await expect(names.first()).toContainText(blocked);
    });

    test('a practice draft follows it too', async ({ visit, db }) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'), { ...ONE, draft_style: 'live', autodraft_start_at: '2027-01-05T01:00:00Z' });
        const page = await visit(`/leagues/${league.host.id}/draft/practice`, league.host.player);
        await page.getByRole('button', { name: /^Start/ }).click();
        await page.getByRole('checkbox', { name: /autopick/i }).first().check().catch(() => {});
        for (let i = 0; i < 8 && !(await page.getByText('Draft finished').isVisible()); i++) {
            const skip = page.getByRole('button', { name: /^Skip to/ });
            if (await skip.isVisible().catch(() => false)) await skip.click();
            const draft = page.locator('.tr-fa .tr-pick__hit').first();
            if (await page.getByText('Your pick', { exact: true }).isVisible().catch(() => false)) {
                await draft.click();
                await page.locator('.ld-pickbar').getByRole('button', { name: /^Draft / }).click();
            }
        }
        await expect(page.getByText('Draft finished')).toBeVisible();
        const picks: { teamId: number; gymnastId: number }[] = await page.evaluate(() => Object.values(localStorage).flatMap((v) => { try { return JSON.parse(v).picks ?? []; } catch { return []; } }));
        const byTeam = Map.groupBy(picks, (p) => p.teamId);
        expect(byTeam.size).toBeGreaterThan(1);
        for (const [, ps] of byTeam) expect(new Set(schoolOf(ps.map((p) => p.gymnastId))).size).toBe(ps.length);
    });

    test('adding a team drafted elsewhere leaves out a second from a school', async ({ visit, db }) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'), { ...ONE, draft_style: 'previously_drafted' });
        const page = await visit(`/leagues/${league.host.id}`, league.host.player);
        await page.getByRole('button', { name: /add gymnasts/i }).first().click();
        await page.getByRole('dialog').getByText(/paste/i).first().click();
        await page.getByRole('dialog').getByRole('textbox').fill([await nameOf(db, 1), await nameOf(db, 11), await nameOf(db, 2)].join('\n'));
        await page.getByRole('button', { name: 'Add to my roster' }).click();
        await expect(page.getByText('left out, one gymnast per school')).toHaveCount(1);
        await page.getByRole('button', { name: /^Add 2 gymnasts/ }).click();
        await expect.poll(() => roster(db, league.host)).toEqual([1, 2]);
    });
});

test.describe('during the season', () => {
    async function league(db: Db, settings: object) {
        const l = await addLeague(db, await addPlayer(db, 'Host'), { ...ONE, ...settings });
        const rival = await addTeam(db, l, await addPlayer(db, 'Rival'));
        await addGymnasts(db, l.host, [11, 12, 13, 14, 15]);
        await addGymnasts(db, rival, [22, 23, 24, 25, 26]);
        return { l, mine: l.host, rival };
    }

    test('a trade list swaps her for the gymnast from the same school', async ({ visit, db }, info) => {
        const { mine } = await league(db, {});
        const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
        await page.getByRole('button', { name: 'Add trades' }).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByPlaceholder(/search/i).fill('Ada Archer');
        await dialog.locator('.tr-pick', { hasText: 'Ada Archer' }).click();
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        await expect(dialog.getByText(/^Each team can have one gymnast per school. Ada Archer can only replace /)).toBeVisible();
        await expect(dialog.locator('.tr-pick').filter({ visible: true })).toHaveCount(1);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-3-trades.png` });
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        await dialog.getByRole('button', { name: 'Submit list' }).click();
        await expect.poll(async () => (await db.query('select add_gymnast_id::int as add, drop_gymnast_id::int as drop from waiver_claims where league_member_id = $1', [mine.id])).rows).toEqual([{ add: 1, drop: 11 }]);
    });

    test('a trade request and a host move say who has to go', async ({ visit, db }, info) => {
        const { mine } = await league(db, { trade_mode: 'no_trades' });
        const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
        await page.getByRole('button', { name: 'Request a trade' }).first().click();
        const dialog = page.getByRole('dialog');
        await dialog.getByPlaceholder(/search/i).fill('Ada Archer');
        await dialog.locator('.tr-pick', { hasText: 'Ada Archer' }).click();
        await dialog.getByRole('button', { name: 'Next', exact: true }).click();
        const drops = dialog.getByRole('group', { name: 'Gymnasts to drop' });
        await dialog.getByRole('textbox').fill('Out for the season');
        await drops.getByRole('button', { name: `Drop ${await nameOf(db, 12)}` }).click();
        await expect(dialog.getByText(`Drop ${await nameOf(db, 11)}.`)).toBeVisible();
        const send = dialog.getByRole('button', { name: 'Send to league host' });
        await expect(send).toBeDisabled();
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-4-request.png` });
        await drops.getByRole('button', { name: `Drop ${await nameOf(db, 12)}` }).click();
        await drops.getByRole('button', { name: `Drop ${await nameOf(db, 11)}` }).click();
        await send.click();
        await expect.poll(async () => (await db.query('select count(*)::int as n from trade_requests where league_member_id = $1', [mine.id])).rows[0].n).toBe(1);

        const host = await visit(`/leagues/${mine.id}/trades?tab=host`, mine.player);
        await host.getByRole('button', { name: 'Make a move' }).click();
        const move = host.getByRole('dialog');
        await move.getByRole('button', { name: `Remove ${await nameOf(db, 12)}` }).click({ position: { x: 10, y: 10 } });
        await move.getByRole('button', { name: 'Next', exact: true }).click();
        await move.getByPlaceholder(/search/i).fill('Ada Archer');
        await move.getByRole('button', { name: 'Choose Ada Archer' }).click({ position: { x: 10, y: 10 } });
        await move.getByRole('button', { name: 'Next', exact: true }).click();
        await move.getByRole('textbox').fill('A fix');
        await expect(move.getByText(/both from/)).toBeVisible();
        await expect(move.getByRole('button', { name: 'Make move' })).toBeDisabled();
        await move.getByRole('button', { name: /^1 Drop/ }).click();
        await move.getByRole('button', { name: `Remove ${await nameOf(db, 12)}` }).click({ position: { x: 10, y: 10 } });
        await move.getByRole('button', { name: `Remove ${await nameOf(db, 11)}` }).click({ position: { x: 10, y: 10 } });
        await move.getByRole('button', { name: '3 Note' }).click();
        await move.getByRole('button', { name: 'Make move' }).click();
        await expect.poll(async () => (await roster(db, mine)).sort((a: number, b: number) => a - b)).toEqual([1, 12, 13, 14, 15]);
    });
});
