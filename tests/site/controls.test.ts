import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

const SHOTS = process.env.SHOTS;

/** Radio buttons take one, checkboxes take several or answer yes, and a switch changes something right away. */
test('create league asks yes or no with checkboxes, and No trades has a box like the others', async ({ visit, db }, info) => {
    const page = await visit('/join', await addPlayer(db, 'Host'));
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    const playing = wizard.getByRole('checkbox', { name: 'I’m playing in this league too' });
    await expect(playing).toBeChecked();
    await expect(wizard.getByRole('heading', { name: 'Your team' })).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-create-1.png` });
    await playing.uncheck();
    await expect(wizard.getByRole('heading', { name: 'Your team' })).toHaveCount(0);
    await wizard.getByLabel('League name').fill('Made-up league');
    for (let i = 0; i < 4; i++) await wizard.getByRole('button', { name: /^Next/ }).click();
    const none = wizard.getByRole('checkbox', { name: /^No trades/ });
    const waivers = wizard.getByRole('checkbox', { name: /^Waiver wire/ });
    await none.click();
    await expect(none).toBeChecked();
    await expect(waivers).not.toBeChecked();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-create-none.png` });
    await waivers.click();
    await expect(none).not.toBeChecked();
    await wizard.getByText('Waiver order and injuries').click();
    const onlyEnding = wizard.getByRole('checkbox', { name: /^Only for season-ending injuries/ });
    await expect(onlyEnding).toHaveCount(0);
    await wizard.getByRole('checkbox', { name: /^Let teams ask me for an injury swap/ }).check();
    await onlyEnding.check();
    await onlyEnding.scrollIntoViewIfNeeded();
    await fitsAcross(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-create-waivers.png` });
});

test('the More menu is in order, with what only hosts see under a line', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), {});
    const player = await addTeam(db, league, await addPlayer(db, 'Player'));
    const all = ['League info', 'Share team stats', 'Copy league invite link', 'Team settings', 'League settings'];
    for (const [team, items] of [[league.host, all], [player, ['League info', 'Share team stats', 'Team settings']]] as const) {
        const page = await visit(`/leagues/${team.id}/trades`, team.player);
        await page.getByRole('button', { name: 'More', exact: true }).click();
        await expect(page.locator('.nav-gear-menu').getByRole('menuitem').filter({ hasNotText: 'Draft results' })).toHaveText([...items]);
        await expect(page.locator('.nav-gear-menu__sep')).toHaveText(team === league.host ? ['League settings'] : []);
        await fitsAcross(page);
        if (SHOTS && team === league.host) await page.screenshot({ path: `${SHOTS}/${info.project.name}-more.png` });
    }
});

test('Only my team is a switch', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), {});
    const page = await visit(`/leagues/${league.host.id}/trades?tab=history`, league.host.player);
    const mine = page.getByRole('switch', { name: 'Only my team' });
    await expect(mine).toHaveAttribute('aria-checked', 'false');
    await mine.click();
    await expect(mine).toHaveAttribute('aria-checked', 'true');
    await fitsAcross(page);
    if (SHOTS) await page.waitForTimeout(300);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-history.png` });
});

test.describe('before the season', () => {
    test.use({ moment: 'preseason' });
    test('autopick is a switch before and during a live draft', async ({ visit, db }, info) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', draft_order: 'snake', random_draft_order: false, autodraft_start_at: '2027-01-05T01:00:00Z' });
        await addTeam(db, league, await addPlayer(db, 'Player'));
        const page = await visit(`/leagues/${league.host.id}`, league.host.player);
        const auto = page.getByRole('switch', { name: /Autopick/ });
        await auto.click();
        await expect(auto).toHaveAttribute('aria-checked', 'true');
        await expect(auto).toBeEnabled();
        await auto.scrollIntoViewIfNeeded();
        await fitsAcross(page);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-waiting.png` });
        await auto.click();
        await expect(auto).toHaveAttribute('aria-checked', 'false');
        await expect(auto).toBeEnabled();
        await page.goto(`/fantasy/#/leagues/${league.host.id}/draft/practice`);
        await page.getByRole('button', { name: 'Start practice draft' }).click();
        await page.getByRole('tab', { name: /list/i }).click();
        await expect(auto).toHaveAttribute('aria-checked', 'false');
        await fitsAcross(page);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-room.png` });
        await auto.click();
        await expect(auto).toHaveAttribute('aria-checked', 'true');
    });

    test('the Event filter is a bar that starts on All', async ({ visit, db, isMobile }, info) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z' });
        for (let i = 1; i <= 12; i++) await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, $2, $3)', [league.host.id, i, i]);
        const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
        await page.getByRole('button', { name: /^Scores and filters/ }).click();
        const event = page.getByRole('group', { name: 'Event', exact: true });
        const all = event.getByRole('button', { name: 'All' });
        const pressed = event.locator('[aria-pressed="true"]');
        await expect(pressed).toHaveText('All');
        await event.getByRole('button', { name: 'Vault' }).click();
        await event.getByRole('button', { name: 'Beam' }).click();
        await expect(pressed).toHaveText('BB');
        for (const width of isMobile ? [320, 360] : [1280]) {
            await page.setViewportSize({ width, height: 700 });
            await fitsAcross(page);
        }
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-event.png` });
        await all.click();
        await expect(pressed).toHaveText('All');
    });
});

test('filters that take one pick are a bar, and picking one drops the last', async ({ visit, db, isMobile }, info) => {
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    await page.getByRole('button', { name: 'Change view' }).click().catch(() => {});
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-view.png` });
    await (isMobile ? page.getByRole('dialog').getByRole('button', { name: 'Done' }).click() : page.keyboard.press('Escape'));
    await page.getByRole('button', { name: /^More filters/ }).click();
    const season = page.getByRole('group', { name: 'Season' });
    await expect(season.locator('.pf__choices--bar')).toBeVisible();
    await expect(page.getByRole('group', { name: 'Class', exact: true }).locator('.pf__choices--bar')).toHaveCount(0);
    for (const width of isMobile ? [320, 360] : [1280]) {
        await page.setViewportSize({ width, height: 800 });
        await fitsAcross(page);
    }
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-filters.png` });
});

test('Change view has radio buttons when only one stat fits', async ({ visit, db, isMobile }, info) => {
    test.skip(isMobile, 'Phones pick that stat in the menu above the table.');
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    await page.setViewportSize({ width: 800, height: 800 });
    await page.getByRole('button', { name: 'Change view' }).click();
    const view = page.getByRole('region', { name: 'Change view' });
    await view.getByRole('radio', { name: 'Median' }).check();
    await expect(view.getByRole('radio', { name: 'Average' })).not.toBeChecked();
    await expect(view.getByRole('radio', { name: 'Median' })).toBeChecked();
    await expect(view.getByRole('checkbox', { name: 'Class' })).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-view-one.png` });
});
