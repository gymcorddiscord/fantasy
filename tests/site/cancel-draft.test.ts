import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'preseason' });

async function paused(db: any, visit: any, picks: number) {
    const host = await addPlayer(db, 'Hana');
    const jo = await addPlayer(db, 'Jo');
    const league = await addLeague(db, host, { name: 'Stuck Landing Club', draft_style: 'live', draft_order: 'snake', random_draft_order: false, autodraft_start_at: '2026-12-28T17:00:00Z' });
    const team = await addTeam(db, league, jo);
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) select $1, g, g - 60 from generate_series(61, 75) g', [league.host.id]);
    const page = await visit(`/leagues/${league.host.id}/draft`, host);
    await page.getByRole('button', { name: 'Start the draft' }).click();
    await page.getByRole('button', { name: 'Start now' }).click();
    await expect(page.getByRole('region', { name: 'On the clock' })).toBeVisible();
    for (let i = 0; i < picks; i++) await db.query('select live_draft_autopick($1)', [league.id]);
    const other = await visit(`/leagues/${team.id}/draft`, jo);
    await expect(other.getByRole('region', { name: 'On the clock' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cancel draft' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    const sure = page.getByRole('region', { name: 'Pause the draft?' });
    await sure.or(page.getByText('Draft paused')).first().waitFor();
    if (await sure.isVisible()) {
        await page.waitForTimeout(500);
        await sure.getByRole('button', { name: 'Pause' }).click();
    }
    await expect(page.getByText('Draft paused')).toBeVisible();
    return { league, team, page, other };
}

test('a host cancels a paused draft, everyone goes back to waiting, and a new time shows for all', async ({ visit, db }) => {
    test.setTimeout(90_000);
    const { league, team, page, other } = await paused(db, visit, 5);
    await expect(other.getByText('Draft paused')).toBeVisible();
    await expect(other.getByRole('button', { name: 'Cancel draft' })).toHaveCount(0);

    // It asks first, and keeping the draft changes nothing.
    await page.getByRole('button', { name: 'Cancel draft' }).click();
    const ask = page.getByRole('region', { name: 'Cancel this draft?' });
    await expect(ask).toContainText('All 5 picks get thrown out');
    expect(await problems(page, 'question')).toEqual([]);
    await fitsAcross(page);
    await ask.getByRole('button', { name: 'Keep the draft' }).click();
    await expect(page.getByText('Draft paused')).toBeVisible();

    await page.getByRole('button', { name: 'Cancel draft' }).click();
    await page.waitForTimeout(500);
    await ask.getByRole('button', { name: 'Throw out 5 picks' }).click();
    await expect(page.getByRole('heading', { name: 'You canceled the draft' })).toBeVisible();
    await expect(page.getByText('No time yet')).toBeVisible();
    await expect(other.getByRole('heading', { name: /^Hana.* canceled the draft$/ })).toBeVisible({ timeout: 15_000 });
    expect((await db.query('select count(*)::int as n from roster_gymnasts where league_id = $1', [league.id])).rows[0].n).toBe(0);
    await expect(page.locator('.dls')).toContainText('15');
    expect(await problems(page, 'after')).toEqual([]);
    await fitsAcross(page);

    // The words fit inside all three buttons.
    for (const b of await page.locator('.dw-hero .ld-actions button').all()) expect(await b.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: 'Set a new time' }).click();
    const box = page.getByRole('dialog', { name: 'Set the draft time' });
    await expect(box.getByText('The draft has to be by')).toBeVisible();
    expect(await problems(page, 'time')).toEqual([]);
    await box.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Draft starts in')).toBeVisible();
    await expect(other.getByText('Draft starts in')).toBeVisible({ timeout: 20_000 });

    await other.getByRole('link', { name: 'See the old picks' }).click();
    await expect(other.getByText(/canceled the live draft and threw out its 5 picks/)).toBeVisible();
    await expect(other.locator('.tr-tx--draft_canceled .tr-tx__item')).toHaveCount(5);
    await expect(other.locator('.tr-tx--draft_canceled')).not.toContainText('Counts from');
    expect(team.id).toBeGreaterThan(0);
});

test('a canceled draft can start again right away, and settings don’t give it a time by themselves', async ({ visit, db }) => {
    test.setTimeout(90_000);
    const { league, page } = await paused(db, visit, 0);
    await page.getByRole('button', { name: 'Cancel draft' }).click();
    await page.waitForTimeout(500);
    await page.getByRole('region', { name: 'Cancel this draft?' }).getByRole('button', { name: 'Cancel the draft' }).click();
    await expect(page.getByRole('heading', { name: 'You canceled the draft' })).toBeVisible();
    await page.goto(`/fantasy/#/leagues/${league.host.id}/info?settings=league`);
    const box = page.getByRole('dialog', { name: 'League settings' });
    await expect(box).toBeVisible();
    await expect(box.getByRole('button', { name: /^Save/ })).toBeDisabled();
    await page.goto(`/fantasy/#/leagues/${league.host.id}`);
    await page.getByRole('button', { name: 'Start the draft' }).click();
    const now = page.getByRole('button', { name: 'Start now' });
    await now.or(page.getByRole('region', { name: 'On the clock' })).first().waitFor();
    if (await now.isVisible()) await now.click();
    await expect(page.getByRole('region', { name: 'On the clock' })).toBeVisible();
});

test('on a phone, the question to pause stays when a pick comes in', async ({ visit, db }, info) => {
    test.skip(info.project.name !== 'phone', 'computers pause right away');
    const host = await addPlayer(db, 'Hana');
    const league = await addLeague(db, host, { draft_style: 'live', draft_order: 'snake', random_draft_order: false, autodraft_start_at: '2026-12-28T17:00:00Z' });
    await addTeam(db, league, await addPlayer(db, 'Jo'));
    const page = await visit(`/leagues/${league.host.id}/draft`, host);
    await page.getByRole('button', { name: 'Start the draft' }).click();
    await page.getByRole('button', { name: 'Start now' }).click();
    const clock = page.getByRole('region', { name: 'On the clock' });
    await expect(clock).toContainText('Your pick');
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    const ask = page.getByRole('region', { name: 'Pause the draft?' });
    await expect(ask).toBeVisible();
    await db.query('select live_draft_autopick($1)', [league.id]);
    await expect(clock).not.toContainText('Your pick', { timeout: 15_000 });
    await ask.getByRole('button', { name: 'Pause' }).click();
    await expect(page.getByText('Draft paused')).toBeVisible();
});
