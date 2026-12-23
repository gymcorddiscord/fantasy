import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { expect, test } from './fixtures';

test.use({ moment: 'preseason' });

test('two people draft together, start to finish', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2026-12-28T17:00:00Z', up_count: 2, count_score: 1 });
    const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    const hana = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    const jo = await visit(`/leagues/${other.id}/draft`, other.player);
    await expect(jo.getByRole('button', { name: 'Start the draft' })).toHaveCount(0);
    await expect(hana.getByText('2 of 2 players are here')).toBeVisible();
    await hana.getByRole('button', { name: 'Start the draft' }).click();

    const picked = async () => Number((await db.query('select n from live_drafts where league_id = $1', [league.id])).rows[0].n);
    // Snake order for two teams, five rounds.
    for (const [n, seat] of [0, 1, 1, 0, 0, 1, 1, 0, 0, 1].entries()) {
        const page = seat ? jo : hana;
        await expect(page.getByRole('region', { name: 'On the clock' }).getByText('Your pick')).toBeVisible();
        await page.getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).first().click();
        await page.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
        await expect.poll(picked).toBe(n + 1);
    }
    for (const page of [hana, jo]) await expect(page.getByText(/draft (is )?(done|complete|over)|your team/i).first()).toBeVisible();
    expect(await roster(db, league.host)).toHaveLength(5);
    expect(await roster(db, other)).toHaveLength(5);
});

test('your draft list works from the waiting page to your pick', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'live', draft_order: 'snake', random_draft_order: false, autodraft_start_at: '2026-12-28T17:00:00Z', up_count: 2, count_score: 1 });
    const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    const jo = await visit(`/leagues/${other.id}/draft`, other.player);
    const listed = async () => (await db.query('select gymnast_id from draft_list_entries where league_member_id = $1', [league.host.id])).rows.length;

    // Before the draft: add someone with the bookmark, and take her off again.
    await page.getByRole('button', { name: 'Add gymnasts' }).click();
    const marks = page.locator('.tr-fa').getByRole('button', { name: /on your draft list$/ });
    await marks.nth(1).click();
    await expect.poll(listed).toBe(1);
    await marks.nth(1).click();
    await expect.poll(listed).toBe(0);
    await marks.nth(1).click();
    await expect.poll(listed).toBe(1);
    const name = (await marks.nth(1).getAttribute('aria-label'))!.replace(' on your draft list', '');
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByText(name)).toBeVisible();

    // Until everyone is here, starting asks first.
    await expect(page.getByText('2 of 2 players are here')).toBeVisible();
    await page.getByRole('button', { name: 'Start the draft' }).click();
    const picks = async () => Number((await db.query('select n from live_drafts where league_id = $1', [league.id])).rows[0].n);
    const next = info.project.name === 'phone' ? page.getByRole('button', { name: `Draft ${name}, next on your list` }) : page.locator('.ld-side').getByRole('button', { name: `Draft ${name}` });
    await next.click();
    expect(await picks()).toBe(0);
    await page.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
    await expect.poll(picks).toBe(1);

    // Undo and picking for someone both ask first. Only the host can do them.
    await expect(jo.getByRole('button', { name: 'Undo last pick' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo last pick' }).click();
    await page.getByRole('button', { name: 'Keep the pick' }).click();
    expect(await picks()).toBe(1);
    await page.locator('.tr-fa .tr-g__name').first().click();
    await page.getByRole('button', { name: /^Pick for/ }).click();
    expect(await picks()).toBe(1);
    await page.getByRole('region', { name: /^Pick for/ }).getByRole('button', { name: /^Draft/ }).click();
    await expect.poll(picks).toBe(2);
    await page.getByRole('button', { name: 'Undo last pick' }).click();
    await page.getByRole('button', { name: 'Undo the pick' }).click();
    await expect.poll(picks).toBe(1);
});
