import { addGymnasts, addLeague, addPlayer, addTeam, putUp, roster } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, test } from './fixtures';

test.use({ moment: 'season' });

async function league(db: any, settings = {}) {
    const l = await addLeague(db, await addPlayer(db, 'Host'), { waiver_priority: 'reverse_fixed', ...settings });
    const rival = await addTeam(db, l, await addPlayer(db, 'Rival'), 'Rival Team');
    await addGymnasts(db, l.host, [11, 12, 13, 14, 15]);
    await addGymnasts(db, rival, [21, 22, 23, 24, 25]);
    return { league: l, mine: l.host, rival };
}

test('putting a gymnast up saves, and a locked week can’t change', async ({ visit, db }) => {
    const { mine } = await league(db);
    await putUp(db, mine, 2, 'vault', [11]);
    const page = await visit(`/leagues/${mine.id}/lineups`, mine.player);
    // Gymnast 11 is Kit Archer.
    const box = page.getByRole('checkbox', { name: /Kit Archer.*vault|vault.*Kit Archer/i });
    await expect(box).toHaveAttribute('aria-checked', 'false');
    await box.click();
    const saved = async () => (await db.query('select gymnast_id::int as id, event from lineup_selections where league_member_id = $1 and week_number = 4', [mine.id])).rows;
    await expect.poll(saved).toEqual([{ id: 11, event: 'vault' }]);
    await page.reload();
    await expect(box).toHaveAttribute('aria-checked', 'true');
    await box.click();
    await expect.poll(saved).toEqual([]);

    await page.getByRole('button', { name: 'Week 3' }).click();
    await expect(page.getByText('Kit Archer').first()).toBeVisible();
    await expect(page.getByRole('checkbox', { name: /Kit Archer/ })).toHaveCount(0);
});

test('standings match the scores in the database', async ({ visit, db }) => {
    const { league: l, mine, rival } = await league(db);
    for (const week of [1, 2, 3]) {
        await putUp(db, mine, week, 'vault', [11, 12, 13]);
        await putUp(db, rival, week, 'vault', [21, 22]);
    }
    const { rows } = await db.query(`select league_member_id::int as id, sum(total)::numeric(8,3)::text as total from team_week_scores where league_id = $1 and week_number > 1 group by 1 order by sum(total) desc`, [l.id]);
    expect(rows).toHaveLength(2);
    const page = await visit(`/leagues/${mine.id}/leaderboard`, mine.player);
    for (const r of rows) await expect(page.getByText(r.total).first()).toBeVisible();
});

test('the Leaderboard arrows are green for up and red for down', async ({ visit, db }, info) => {
    const { mine, rival } = await league(db);
    await putUp(db, mine, 2, 'vault', [11, 12, 13]);
    await putUp(db, rival, 2, 'vault', [21]);
    await putUp(db, rival, 3, 'vault', [21, 22, 23]);
    await putUp(db, rival, 3, 'floor', [21, 22, 23]);
    const page = await visit(`/leagues/${mine.id}/leaderboard`, mine.player);
    const up = page.getByLabel('Up 1 from last week');
    const down = page.getByLabel('Down 1 from last week');
    await expect(up).toHaveText('▲ 1');
    await expect(down).toHaveText('▼ 1');
    for (const theme of ['dark', 'light']) {
        await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
        await page.waitForTimeout(300);
        const rgb = (at: typeof up) => at.evaluate((e) => (getComputedStyle(e).color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number));
        const [u, d] = [await rgb(up), await rgb(down)];
        expect(u[1], `${theme}: green is the strongest part of ${u}`).toBeGreaterThan(Math.max(u[0], u[2]));
        expect(d[0], `${theme}: red is the strongest part of ${d}`).toBeGreaterThan(Math.max(d[1], d[2]));
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-arrows-${theme}.png` });
    }
    expect(await problems(page, 'arrows')).toEqual([]);
});

test('a waiver claim is filed', async ({ visit, db }) => {
    const { mine } = await league(db);
    const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
    await page.getByRole('button', { name: 'New claim' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByPlaceholder(/search/i).fill('Ada Archer');
    await dialog.locator('.tr-pick', { hasText: 'Ada Archer' }).click();
    await dialog.getByRole('button', { name: 'Next', exact: true }).click();
    await dialog.locator('.tr-pick', { hasText: 'Opal Archer' }).click();
    await dialog.getByRole('button', { name: /claim/i }).last().click();
    await expect.poll(async () => (await db.query('select add_gymnast_id::int as add, drop_gymnast_id::int as drop, status from waiver_claims where league_member_id = $1', [mine.id])).rows).toEqual([{ add: 1, drop: 15, status: 'pending' }]);
});

test('the host runs waivers, and the league sees who got whom', async ({ visit, db }) => {
    const { league: l, mine, rival } = await league(db);
    await putUp(db, mine, 1, 'vault', [11, 12, 13]); // the host leads, so the rival claims first
    for (const team of [mine, rival]) await db.query('insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank) values ($1, $2, 1, $3, 1)', [l.id, team.id, team === mine ? 15 : 25]);
    const page = await visit(`/leagues/${mine.id}/trades`, mine.player);
    await page.getByRole('tab', { name: /^Host/ }).click();
    await expect(page.getByText('2 pending claims.')).toBeVisible();
    await page.getByRole('button', { name: 'Run now' }).click();
    await page.getByRole('button', { name: 'Run waivers' }).click();
    await expect.poll(() => roster(db, rival)).toContain(1);
    expect(await roster(db, rival)).not.toContain(25);
    expect(await roster(db, mine)).toEqual([11, 12, 13, 14, 15]);
    const theirs = await visit(`/leagues/${rival.id}/trades`, rival.player);
    await theirs.getByRole('tab', { name: 'History' }).click();
    await expect(theirs.getByText('Ada Archer').first()).toBeVisible();
});

test('a player asks for a trade and the host approves it', async ({ visit, db }) => {
    const { league: l, mine, rival } = await league(db, { trade_mode: 'no_trades' });
    const page = await visit(`/leagues/${rival.id}/trades`, rival.player);
    await page.getByRole('button', { name: 'Request a trade' }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByPlaceholder(/search/i).fill('Ada Archer');
    await dialog.locator('.tr-pick', { hasText: 'Ada Archer' }).click();
    await dialog.getByRole('button', { name: 'Next', exact: true }).click();
    await dialog.getByRole('group', { name: 'Gymnasts to drop' }).getByRole('button').first().click();
    await dialog.getByRole('textbox').fill('Out for the season');
    await dialog.getByRole('button', { name: 'Send to league host' }).click();
    await expect.poll(async () => (await db.query('select status from trade_requests where league_id = $1', [l.id])).rows).toEqual([{ status: 'pending' }]);

    const host = await visit(`/leagues/${mine.id}/trades`, mine.player);
    await host.getByRole('tab', { name: /^Host/ }).click();
    await expect(host.getByText('Out for the season')).toBeVisible();
    await host.getByRole('button', { name: 'Approve', exact: true }).click();
    await host.getByRole('button', { name: 'Approve trade' }).click();
    await expect.poll(() => roster(db, rival)).toContain(1);
    expect(await roster(db, rival)).toHaveLength(5);
});
