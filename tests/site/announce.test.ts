import type { Locator, Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, popupsClosed, seeTips, test } from './fixtures';

test.use({ moment: 'preseason' });

const day = 86_400_000;
const soon = () => new Date(Date.parse('2026-12-28T17:00:00Z') + 5 * day).toISOString();

/** Stands in for the bot: saves the post as the real one does, without going near Discord. */
async function pretendBot(page: Page, db: any, host: { id: string }) {
    await db.query(`update discord_settings set live_on = true, test_on = true, live_channel_id = '1', posts_per_day = 60`);
    const asked: any[] = [];
    await page.route('**/functions/v1/discord-league', async (route) => {
        const b = route.request().postDataJSON();
        asked.push(b);
        if (b.action === 'post') {
            await db.query('select discord_begin_post($1, $2, true, $3, $4, $5, $6, $7)', [b.leagueId, host.id, b.pitch, b.timeCommitment, b.beginners, b.maxTeams, b.draftAt]);
            await db.query('select discord_save($1, $2, true)', [b.leagueId, JSON.stringify({ status: 'open', guild_id: '9', post_channel_id: '1', post_message_id: '2', channel_id: b.channel ? '3' : null, busy: false })]);
        }
        await route.fulfill({ json: { ok: true } });
    });
    return asked;
}

async function startLeague(page: Page, draft: string) {
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await wizard.getByLabel('League name').fill('Chalk Club');
    await wizard.getByLabel('Team name').fill('Host Hawks');
    await wizard.getByRole('button', { name: 'Blue' }).click();
    await wizard.getByRole('button', { name: 'White' }).click();
    for (let i = 0; i < 3; i++) await wizard.getByRole('button', { name: /^Next/ }).click();
    await wizard.getByText(draft, { exact: true }).first().click();
    await wizard.getByRole('button', { name: /^Next/ }).click();
    await wizard.getByRole('button', { name: /^Create/ }).click();
    await expect(page.getByRole('heading', { name: 'Chalk Club is ready' })).toBeVisible();
}

const first = (page: Page) =>
    page.getByRole('dialog').evaluate((d) => {
        const at = (words: string) => [...d.querySelectorAll('button')].find((b) => b.textContent?.includes(words))!.getBoundingClientRect().top;
        return at('Preview my Discord post') < at('Copy invite link') ? 'post' : 'link';
    });

test('a new league’s host sees the post before it goes up', async ({ visit, db }, info) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    const asked = await pretendBot(page, db, host);
    await startLeague(page, 'Autodraft');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: 'Preview my Discord post' })).toBeVisible();
    expect(await first(page)).toBe('post');
    await dialog.getByRole('button', { name: 'Preview my Discord post' }).click();

    await expect(dialog.getByText('You\'re allowed to post here.')).toBeVisible();
    await dialog.getByLabel('Your pitch').fill('Come *play* with us');
    await expect(dialog.getByRole('checkbox', { name: /^Make a private league channel/ })).toBeChecked();
    await dialog.getByRole('checkbox', { name: 'Good for beginners' }).check();
    await dialog.getByRole('checkbox', { name: 'Good for beginners' }).scrollIntoViewIfNeeded();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-announce.png` });
    const next = dialog.getByRole('button', { name: 'See my post' });
    if (await next.isVisible()) await next.click();
    const preview = dialog.getByRole('group', { name: 'Preview of your Discord post' });
    await expect(preview).toContainText('New league, hosted by Host');
    await expect(preview).toContainText('Come *play* with us');
    await expect(preview).toContainText('1 of 8 taken');
    await fitsAcross(page);
    expect(asked.filter((b) => b.action === 'post')).toEqual([]);

    await dialog.getByRole('button', { name: /^Post to #fantasy/ }).click();
    await expect(page.getByRole('heading', { name: /Chalk Club is in #fantasy/ })).toBeVisible();
    await expect(page.getByRole('link', { name: 'See my post on Discord' })).toHaveAttribute('href', 'https://discord.com/channels/9/1/2');
    expect(asked.filter((b) => b.action === 'post')).toEqual([expect.objectContaining({ beginners: true, channel: true })]);
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('button', { name: 'Edit Discord post' })).toBeVisible();
});

test('a league that drafts somewhere else puts the invite link first', async ({ visit, db }) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    await pretendBot(page, db, host);
    await startLeague(page, 'We draft ourselves');
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Preview my Discord post' })).toBeVisible();
    expect(await first(page)).toBe('link');
});

test('the Draft page reminds the host until they close it, on every page', async ({ visit, db }) => {
    await db.query('update discord_settings set live_on = true, test_on = true');
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', draft_order: 'snake', autodraft_start_at: soon() });
    await db.query('insert into live_drafts (league_id, seconds) values ($1, 90) on conflict (league_id) do update set seconds = 90', [league.id]);
    const page = await visit(`/leagues/${league.host.id}`, league.host.player);
    const card = page.getByRole('region', { name: 'Looking for players?' });
    await card.getByRole('button', { name: 'Preview my Discord post' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Your pitch').fill('Hello');
    const next = dialog.getByRole('button', { name: 'See my post' });
    if (await next.isVisible()) await next.click();
    await expect(dialog.getByRole('group', { name: 'Preview of your Discord post' })).toContainText('90 seconds a pick');
    await page.goto(`/fantasy/#/leagues/${league.host.id}`);
    await card.getByRole('button', { name: 'Close Looking for players?' }).click();
    await expect(card).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('region', { name: 'Live draft' })).toBeVisible();
    await expect(card).toHaveCount(0);
    // Closed there too, and the host can still post.
    await page.goto(`/fantasy/#/leagues/${league.host.id}/info`);
    await expect(page.getByRole('button', { name: 'Preview my Discord post' })).toBeVisible();
    await expect(card).toHaveCount(0);
});

test('closing Looking for players? in one league keeps it closed in the host’s other leagues', async ({ visit, db }) => {
    await db.query('update discord_settings set live_on = true, test_on = true');
    const draft = { draft_style: 'live', draft_order: 'snake', autodraft_start_at: soon() };
    const host = await addPlayer(db, 'Host');
    const one = await addLeague(db, host, { name: 'First League', ...draft });
    const two = await addLeague(db, host, { name: 'Second League', ...draft });
    const page = await visit(`/leagues/${one.host.id}/info`, host);
    const card = page.getByRole('region', { name: 'Looking for players?' });
    await card.getByRole('button', { name: /^Close/ }).click();
    await expect(card).toHaveCount(0);
    const saved = async () => (await db.query('select seen_tips from profiles where id = $1', [host.id])).rows[0].seen_tips;
    await expect.poll(saved).toContain('announce-card');

    const stillClosed = async () => {
        await page.goto('/fantasy/favicon.png');
        await page.goto(`/fantasy/#/leagues/${two.host.id}/info`);
        await expect(page.getByRole('heading', { name: 'Second League' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Preview my Discord post' })).toBeVisible();
        await expect(card).toHaveCount(0);
        await page.goto(`/fantasy/#/leagues/${two.host.id}`);
        await expect(page.getByRole('region', { name: 'Live draft' })).toBeVisible();
        await page.waitForTimeout(800);
        await expect(card).toHaveCount(0);
    };
    await stillClosed();
    // Closed in one league before one X counted for all of them.
    await page.goto('/fantasy/favicon.png');
    await seeTips(db, host, ['switcher-tour', 'live-draft-guide', 'host-settings', 'share-team', `announce-card:${one.id}`]);
    await stillClosed();
});

test('a host alone in the league can delete it from the card, until someone joins', async ({ visit, db }) => {
    await db.query('update discord_settings set live_on = true, test_on = true');
    const league = await addLeague(db, await addPlayer(db, 'Host'), { name: 'Quiet League', draft_style: 'live', draft_order: 'snake', autodraft_start_at: soon() });
    const page = await visit(`/leagues/${league.host.id}`, league.host.player);
    const card = page.getByRole('region', { name: 'Looking for players?' });
    const link = card.getByRole('button', { name: 'Delete league' });
    await expect(link).toBeVisible();
    await fitsAcross(page);

    const guest = await addTeam(db, league, await addPlayer(db, 'Guest'), 'Guest Team');
    await page.reload();
    await expect(card).toBeVisible();
    await expect(link).toHaveCount(0);
    await page.goto(`/fantasy/#/leagues/${league.host.id}/info`);
    await expect(card).toBeVisible();
    await expect(link).toHaveCount(0);

    await db.query('delete from league_members where id = $1', [guest.id]);
    await page.goto(`/fantasy/#/leagues/${league.host.id}`);
    await page.reload();
    await link.click();
    const dialog = page.getByRole('dialog', { name: 'Delete Quiet League?' });
    await expect(dialog).toContainText('Nobody else has joined');
    // Backing out leaves them where they were.
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(link).toBeVisible();
    await popupsClosed(page);
    await link.click();
    await expect(dialog.getByRole('button', { name: 'Delete league' })).toBeDisabled();
    await dialog.getByLabel('Type the league name to delete it').fill('quiet league');
    // Someone joins while the pop-up is open: nothing is deleted.
    const late = await addTeam(db, league, await addPlayer(db, 'Late'), 'Late Team');
    await dialog.getByRole('button', { name: 'Delete league' }).click();
    await expect(dialog).toContainText('Someone just joined this league.');
    await db.query('delete from league_members where id = $1', [late.id]);
    await dialog.getByRole('button', { name: 'Delete league' }).click();
    await expect(page.getByText('Quiet League was deleted')).toBeVisible();
    expect((await db.query('select 1 from leagues where id = $1', [league.id])).rows).toEqual([]);
});

test('League info has the same space under the league name as between its cards', async ({ visit, db }, info) => {
    await db.query('update discord_settings set live_on = true, test_on = true');
    const league = await addLeague(db, await addPlayer(db, 'Host'), { name: 'Even Spaces', draft_style: 'live', draft_order: 'snake', autodraft_start_at: soon() });
    const page = await visit(`/leagues/${league.host.id}/info`, league.host.player);
    const card = page.getByRole('region', { name: 'Looking for players?' });
    const gaps = async (below: Locator) => {
        const [head, first, numbers, rules] = await Promise.all([page.locator('.li-head'), below, page.getByRole('region', { name: 'League at a glance' }), page.locator('.li-grid')].map(async (at) => (await at.boundingBox())!));
        return [first.y - head.y - head.height, numbers.y - first.y - first.height, rules.y - numbers.y - numbers.height].map(Math.round);
    };
    await expect(card).toBeVisible();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-info-space.png` });
    expect(await gaps(card)).toEqual([20, 20, 20]);

    // Closing the card leaves a button in its place.
    await card.getByRole('button', { name: /^Close/ }).click();
    const button = page.getByRole('button', { name: 'Preview my Discord post' });
    await expect(card).toHaveCount(0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-info-space-closed.png` });
    expect(await gaps(button)).toEqual([20, 20, 20]);
});

test('League info has an Edit league settings button at the top, for the host only', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { name: 'The Very Long Uneven Bars Appreciation League', draft_style: 'live', draft_order: 'snake', autodraft_start_at: soon() });
    const guest = await addTeam(db, league, await addPlayer(db, 'Guest'), 'Guest Team');
    const page = await visit(`/leagues/${league.host.id}/info`, league.host.player);
    const button = page.locator('.li-head').getByRole('button', { name: 'Edit league settings' });
    await expect(button).toBeVisible();
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    await fitsAcross(page);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-edit-settings.png` });
    await button.click();
    await expect(page.getByRole('dialog', { name: 'League settings' })).toBeVisible();

    const other = await visit(`/leagues/${guest.id}/info`, guest.player);
    await expect(other.getByRole('heading', { name: 'The Very Long Uneven Bars Appreciation League' })).toBeVisible();
    await expect(other.getByRole('button', { name: 'Edit league settings' })).toHaveCount(0);
});

test('a host who isn’t playing gets the Edit league settings button too', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { name: 'Floor Party', draft_style: 'live', draft_order: 'snake', autodraft_start_at: soon() });
    await addTeam(db, league, await addPlayer(db, 'Guest'), 'Guest Team');
    await db.query(`set session_replication_role = replica; update league_members set is_playing = false where id = ${league.host.id}; set session_replication_role = origin`);
    const page = await visit(`/leagues/${league.host.id}/info`, league.host.player);
    await page.locator('.li-head').getByRole('button', { name: 'Edit league settings' }).click();
    await expect(page.getByRole('dialog', { name: 'League settings' })).toBeVisible();
    await page.keyboard.press('Escape');
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-edit-settings-hosting.png` });
});

/** Writes down every guide or tour that opens from here on, also one that's only there for a moment. */
const watchGuides = (page: Page) =>
    page.evaluate(() => {
        const w = window as any;
        w.guides = [];
        new MutationObserver(() => {
            const open = document.querySelector('.dw-guide') ? 'live draft guide' : document.querySelector('.tour') ? 'tour' : null;
            if (open && w.guides.at(-1) !== open) w.guides.push(open);
        }).observe(document.body, { childList: true, subtree: true });
    });
const guides = (page: Page) => page.evaluate(() => (window as any).guides as string[]);

test('no guide opens over a new league or its Discord post, and the draft guide comes after', async ({ visit, db }) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    await seeTips(db, host, []);
    await page.reload();
    await pretendBot(page, db, host);
    await watchGuides(page);
    await startLeague(page, 'Live draft');
    // Long enough for the Draft tab underneath to finish loading.
    await page.waitForTimeout(3000);
    expect(await guides(page)).toEqual([]);

    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Preview my Discord post' }).click();
    await dialog.getByLabel('Your pitch').fill('Come play with us');
    await page.waitForTimeout(2000);
    expect(await guides(page)).toEqual([]);
    await expect(dialog.getByLabel('Your pitch')).toHaveValue('Come play with us');
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    // Back on the Draft tab, one at a time.
    await popupsClosed(page);
    await page.goto((await page.evaluate(() => location.href)).replace(/\/info.*/, ''));
    const guide = page.getByRole('dialog', { name: 'How the live draft works' });
    await expect(guide).toBeVisible();
    await page.waitForTimeout(600);
    expect(await guides(page)).toEqual(['live draft guide']);
    await guide.getByRole('button', { name: 'Not now' }).click();
    await expect(page.locator('.tour')).toBeVisible();
});

test('closing the new league shows the draft guide, then the tour', async ({ visit, db }) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    await seeTips(db, host, []);
    await page.reload();
    await watchGuides(page);
    await startLeague(page, 'Live draft');
    await page.getByRole('button', { name: 'Go to my draft list' }).click();
    const guide = page.getByRole('dialog', { name: 'How the live draft works' });
    await expect(guide).toBeVisible();
    await page.waitForTimeout(600);
    expect(await guides(page)).toEqual(['live draft guide']);
    await guide.getByRole('button', { name: 'Not now' }).click();
    await expect(page.locator('.tour')).toBeVisible();
});
