import { addLeague, addPlayer } from '../lib/world.mjs';
import { expect, test } from './fixtures';

test.use({ moment: 'preseason' });

test('a host picks an icon from the full list', async ({ visit, db }) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await wizard.getByLabel('League name').fill('Chalk Club');
    await expect(wizard.getByRole('button', { name: 'Star', exact: true })).toHaveAttribute('aria-pressed', 'true');
    // All of step 1 fits on the screen.
    await expect.poll(() => page.locator('.gds-dialog__body').evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1);
    await wizard.getByRole('button', { name: /^See all/ }).click();
    await expect(wizard.getByRole('group', { name: 'Conferences' })).toBeVisible();
    // Going back keeps the icon and what was typed.
    await wizard.getByRole('button', { name: /Back/ }).click();
    await expect(wizard.getByLabel('League name')).toHaveValue('Chalk Club');
    await wizard.getByRole('button', { name: /^See all/ }).click();
    await wizard.getByRole('button', { name: 'Hair bow' }).click();
    await expect(wizard.getByRole('button', { name: 'Hair bow' })).toHaveAttribute('aria-pressed', 'true');
    await wizard.getByLabel('Team name').fill('Host Hawks');
    await wizard.getByRole('button', { name: 'Navy' }).click();
    await wizard.getByRole('button', { name: /^More colors/ }).click();
    await wizard.getByRole('button', { name: 'Tan' }).click();
    const steps = Number((await wizard.getByText(/step 1 of \d/).innerText()).match(/of (\d)/)![1]);
    for (let i = 1; i < steps; i++) await wizard.getByRole('button', { name: /^Next/ }).click();
    await wizard.getByRole('button', { name: /^Create/ }).click();
    await expect(page.getByRole('heading', { name: 'Chalk Club is ready' })).toBeVisible();
    const { rows } = await db.query('select league_icon from leagues where commissioner_id = $1', [host.id]);
    expect(rows[0].league_icon).toBe('hair-bow');
});

test('someone joining sees the icon in their colors and can swap them', async ({ visit, db }) => {
    const host = await addPlayer(db, 'Host');
    await addLeague(db, host, { league_icon: 'beam' });
    const { rows } = await db.query('select join_code from leagues where commissioner_id = $1', [host.id]);
    const page = await visit(`/join/${rows[0].join_code}`, await addPlayer(db, 'Friend'));
    await page.getByRole('button', { name: /set up your team/ }).click();
    await expect(page.getByText('Join a league, step 2 of 2')).toBeVisible();
    const preview = page.locator('.team-identity__preview');
    await expect(preview).toContainText('Your team');
    await page.getByLabel('Team name').fill('Friend Flyers');
    await expect(preview).toContainText('Friend Flyers');
    await page.getByRole('button', { name: 'Navy' }).click();
    await page.getByRole('button', { name: /^More colors/ }).click();
    await page.getByRole('button', { name: 'Tan' }).click();
    const badge = preview.locator('.league-badge');
    await expect(badge).toHaveCSS('color', 'rgb(1, 31, 91)');
    await page.getByRole('button', { name: 'Swap colors' }).click();
    await expect(badge).toHaveCSS('background-color', 'rgb(1, 31, 91)');
    // The button stays on the screen however short it is, and however many colors show.
    await page.setViewportSize({ width: 375, height: 560 });
    await expect(page.getByRole('button', { name: 'Join league' })).toBeInViewport({ ratio: 1 });
});
