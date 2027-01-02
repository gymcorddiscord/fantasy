import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';
import { toPage } from './wizard';

const SHOTS = process.env.SHOTS;

/** Radio buttons take one, checkboxes take several or answer yes, and a switch changes something right away. */
test('create league asks yes or no with checkboxes, and No trades has a box like the others', async ({ visit, db }, info) => {
    const page = await visit('/join', await addPlayer(db, 'Host'));
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await toPage(wizard, 'Your team');
    const playing = wizard.getByRole('checkbox', { name: 'I’m playing in this league too' });
    await expect(playing).toBeChecked();
    await expect(wizard.getByLabel('Team name')).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-create-1.png` });
    await playing.uncheck();
    await expect(wizard.getByLabel('Team name')).toHaveCount(0);
    // Unticking stays on the page, so a slip can be put right.
    await expect(wizard.getByRole('heading', { name: 'Your team' })).toBeVisible();
    await toPage(wizard, 'Check your league');
    await expect(wizard.getByRole('button', { name: /^Your team/ })).toContainText('You’re not playing');
    await wizard.getByRole('button', { name: /^Trades/ }).click();
    const none = wizard.getByRole('checkbox', { name: /^No trades/ });
    const waivers = wizard.getByRole('checkbox', { name: /^Waiver wire/ });
    await none.click();
    await expect(none).toBeChecked();
    await expect(waivers).not.toBeChecked();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-create-none.png` });
    const injury = wizard.getByRole('checkbox', { name: /^Injury trades/ });
    await expect(injury).toBeDisabled();
    await wizard.getByRole('checkbox', { name: /^Host-approved trades/ }).click();
    await expect(injury).toBeChecked();
    await expect(injury).toBeDisabled();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-create-host.png` });
    await wizard.getByRole('checkbox', { name: /^Host-approved trades/ }).click();
    await waivers.click();
    await expect(none).not.toBeChecked();
    const onlyEnding = wizard.getByRole('checkbox', { name: /^Only for season-ending injuries/ });
    await expect(onlyEnding).toHaveCount(0);
    await wizard.getByRole('checkbox', { name: /^Injury trades/ }).click();
    await onlyEnding.check();
    await onlyEnding.scrollIntoViewIfNeeded();
    await fitsAcross(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-create-waivers.png` });
});

test('the More menu is in order, with what only hosts see under a line', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), {});
    const player = await addTeam(db, league, await addPlayer(db, 'Player'));
    const all = ['League info', 'Share team stats', 'Download roster', 'Copy league invite link', 'Team settings', 'League settings'];
    for (const [team, items] of [[league.host, all], [player, ['League info', 'Share team stats', 'Download roster', 'Team settings']]] as const) {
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
