import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, test } from './fixtures';

test.use({ moment: 'preseason' });
const SHOTS = process.env.SHOTS;

for (const style of ['Autodraft', 'Live draft']) {
    test(`a new league starts with a random order: ${style}`, async ({ visit, db }, info) => {
        const host = await addPlayer(db, 'Host');
        const page = await visit('/join', host);
        await page.getByRole('button', { name: 'Start a league' }).click();
        const wizard = page.getByRole('dialog');
        const next = wizard.getByRole('button', { name: /^Next/ });
        await wizard.getByLabel('League name').fill('Random Club');
        await wizard.getByLabel('Team name').fill('Host Hawks');
        await wizard.getByRole('button', { name: 'Blue' }).click();
        await wizard.getByRole('button', { name: 'White' }).click();
        await next.click();
        await next.click();
        await wizard.getByRole('button', { name: new RegExp(`^${style}`) }).click();
        await wizard.getByText('Snake, teams in random order').click();
        await expect(wizard.getByRole('tab', { name: 'Random' })).toHaveAttribute('aria-selected', 'true');
        if (SHOTS) {
            await wizard.getByText('The site draws the team order').scrollIntoViewIfNeeded();
            await page.screenshot({ path: `${SHOTS}/${info.project.name}-r1-${style.slice(0, 4)}.png` });
        }
        await next.click();
        await wizard.getByRole('button', { name: /^Create/ }).click();
        await expect(page.getByRole('heading', { name: 'Random Club is ready' })).toBeVisible();
        expect((await db.query('select random_draft_order from leagues where commissioner_id = $1', [host.id])).rows).toEqual([{ random_draft_order: true }]);
    });
}

test('in the live draft room, the host can switch between random and their own order', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', draft_order: 'snake', random_draft_order: true, autodraft_start_at: '2027-01-05T01:00:00Z' });
    const other = await addTeam(db, league, await addPlayer(db, 'Player'));
    const random = async () => (await db.query('select random_draft_order as r from leagues where id = $1', [league.id])).rows[0].r;
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    const theirs = await visit(`/leagues/${other.id}/draft`, other.player);
    await expect(theirs.getByText('The site draws the team order when your league host starts the draft.')).toBeVisible();
    await expect(theirs.getByRole('tab', { name: 'Set it myself' })).toHaveCount(0);
    await expect(page.getByText('The site draws the team order when you start the draft.')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Move/ })).toHaveCount(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-r2-room.png` });
    await page.getByRole('tab', { name: 'Set it myself' }).click();
    await page.getByRole('button', { name: /^Move Player.* up/ }).click();
    await expect.poll(random).toBe(false);
    await expect(page.getByRole('button', { name: /^Move Player.* up/ })).toBeDisabled();
    await page.getByRole('tab', { name: 'Random' }).click();
    await expect.poll(random).toBe(true);
    await page.getByRole('button', { name: 'Start the draft' }).click();
    await page.getByRole('button', { name: 'Start now' }).click();
    await expect(page.getByRole('region', { name: 'On the clock' })).toBeVisible();
});

test('League settings and League info cover live drafts too', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2027-01-05T01:00:00Z' });
    const page = await visit(`/leagues/${league.host.id}/info?settings=league`, league.host.player);
    await page.getByRole('dialog').getByRole('tab', { name: 'Draft', exact: true }).click();
    await page.getByRole('dialog').getByRole('tab', { name: 'Random' }).click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Drawn at random when the draft starts.')).toBeVisible();
});

test('practice drafts draw an order too', async ({ visit, db }) => {
    const page = await visit('/live-draft', await addPlayer(db, 'Solo'));
    await expect(page.getByText('The site draws the team order when you start the draft.')).toBeVisible();
    await page.getByRole('button', { name: 'Start practice draft' }).click();
    await expect(page.getByRole('region', { name: 'On the clock' })).toBeVisible();
});
