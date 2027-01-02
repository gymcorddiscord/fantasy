import type { Locator, Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, popupsClosed, seeTipsAgain, test } from './fixtures';
import { createLeague, finish, heading, next, pickDraft, toPage, type Way } from './wizard';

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

/** Up to "Do you have all your players?", for a league called Chalk Club. */
async function start(page: Page, way: Way) {
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await pickDraft(wizard, way);
    await toPage(wizard, 'Do you have all your players?');
    return wizard;
}
const sent = (asked: any[], action: string) => asked.filter((b) => b.action === action);
const saved = async (db: any, host: { id: string }) =>
    (await db.query('select d.*, l.max_teams, l.id as league from leagues l left join league_discord d on d.league_id = l.id where l.commissioner_id = $1', [host.id])).rows[0];

test('a new league is created and posted in one go, from the answers in the form', async ({ visit, db }) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    const asked = await pretendBot(page, db, host);
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await toPage(wizard, 'Do you have all your players?');
    await wizard.getByLabel('Your pitch (optional)').fill('Come *play* with us');
    await expect(wizard.getByRole('button', { name: 'Not yet' })).toHaveAttribute('aria-pressed', 'true');
    await expect(wizard.getByRole('checkbox', { name: 'Good for beginners' })).toBeChecked();
    await expect(wizard.getByRole('checkbox', { name: /^Make a private Discord channel/ })).toBeChecked();
    await wizard.getByRole('tab', { name: 'High' }).click();
    await next(wizard);
    await expect(wizard.getByRole('button', { name: /^Players/ })).toContainText('High time, good for beginners');
    await fitsAcross(page);
    await wizard.getByRole('button', { name: 'See my post' }).click();
    const post = wizard.getByRole('group', { name: 'Preview of your Discord post' });
    for (const words of ['New league, hosted by Host', '[Autodraft] Chalk Club', 'Come *play* with us', 'Time commitment: High', 'Draft: Gymcord Fantasy', '1 of 8 joined. 7 spots still available!']) await expect(post).toContainText(words);
    await fitsAcross(page);
    expect(sent(asked, 'post')).toEqual([]);

    await wizard.getByRole('button', { name: 'Create and post' }).click();
    await expect(page.getByRole('heading', { name: 'Chalk Club is in #fantasy' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'See my post on Discord' })).toHaveAttribute('href', 'https://discord.com/channels/9/1/2');
    await expect(page.getByRole('link', { name: 'Your private channel on Discord' })).toBeVisible();
    await fitsAcross(page);
    expect(sent(asked, 'post')).toHaveLength(1);
    expect(sent(asked, 'post')[0]).toMatchObject({ pitch: 'Come *play* with us', timeCommitment: 'High', beginners: true, maxTeams: 8, channel: true });
});

test('a post that doesn’t go through keeps the league, and can be tried again', async ({ visit, db }) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    const asked = await pretendBot(page, db, host);
    const wizard = await start(page, 'Live draft');
    await next(wizard);
    await wizard.getByRole('button', { name: 'See my post' }).click();
    await page.route('**/functions/v1/discord-league', (route) => route.abort(), { times: 1 });
    await wizard.getByRole('button', { name: 'Create and post' }).click();
    await expect(page.getByRole('heading', { name: 'Chalk Club is ready' })).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('It isn’t on Discord yet');
    await expect(page.getByRole('alert')).toContainText('Couldn\'t reach Discord. Try again in a minute.');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: 'Chalk Club is in #fantasy' })).toBeVisible();
    expect(sent(asked, 'post')).toHaveLength(1);
    expect((await db.query('select count(*)::int as n from leagues where commissioner_id = $1', [host.id])).rows[0].n).toBe(1);
});

test('a host with all their players posts nothing, and can post later without more questions', async ({ visit, db }) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    const asked = await pretendBot(page, db, host);
    const wizard = await start(page, 'Autodraft');
    await wizard.getByRole('button', { name: 'Yes', exact: true }).click();
    await expect(wizard.getByRole('checkbox', { name: /^Make a private Discord channel/ })).not.toBeChecked();
    await next(wizard);
    await wizard.getByRole('button', { name: 'Create league' }).click();
    await expect(page.getByRole('heading', { name: 'Chalk Club is ready' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy invite link' })).toBeVisible();
    expect(asked.filter((b) => b.action === 'post' || b.action === 'channel')).toEqual([]);
    expect(await saved(db, host)).toMatchObject({ answered: true, time_commitment: 'Normal', beginners: true, max_teams: 8 });

    await page.getByRole('button', { name: 'Go to my draft list' }).click();
    await expect(page.getByRole('region', { name: 'Looking for players?' })).toHaveCount(0);
    // Only in this league: another one of theirs still offers it.
    const mine = page.url();
    const other = await addLeague(db, host, { name: 'Second League', draft_style: 'live', draft_order: 'snake', autodraft_start_at: soon() });
    await page.goto('/fantasy/favicon.png');
    await page.goto(`/fantasy/#/leagues/${other.host.id}`);
    await expect(page.getByRole('region', { name: 'Looking for players?' })).toBeVisible();
    await page.goto(mine);
    await expect(page.getByRole('region', { name: 'Looking for players?' })).toHaveCount(0);
    await page.goto(page.url().replace(/(leagues\/\d+).*/, '$1/info'));
    await page.getByRole('button', { name: 'Preview my Discord post' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('group', { name: 'Preview of your Discord post' })).toContainText('Chalk Club');
    await expect(dialog.getByText('Time commitment', { exact: true })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Change something' })).toBeVisible();
    await fitsAcross(page);
    await dialog.getByRole('button', { name: /^Post to #fantasy/ }).click();
    await expect(page.getByRole('heading', { name: /Chalk Club is in #fantasy/ })).toBeVisible();
    expect(sent(asked, 'post')).toHaveLength(1);
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('button', { name: 'Edit Discord post' })).toBeVisible();
});

test('a slow draft always gets a private channel, also without a post', async ({ visit, db }) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    const asked = await pretendBot(page, db, host);
    const wizard = await start(page, 'Slow draft');
    await wizard.getByRole('button', { name: 'Yes', exact: true }).click();
    await expect(wizard.getByText(/^Your league gets a private Discord channel/)).toBeVisible();
    await next(wizard);
    await wizard.getByRole('button', { name: 'Create league' }).click();
    await expect(page.getByRole('heading', { name: 'Chalk Club is ready' })).toBeVisible();
    await expect.poll(() => sent(asked, 'channel').length).toBe(1);
    expect(sent(asked, 'post')).toEqual([]);
});

test('a Google Sheet draft keeps its link for the league, not for the post', async ({ visit, db }) => {
    const sheet = 'https://docs.google.com/spreadsheets/d/abc123/edit#gid=0';
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    await pretendBot(page, db, host);
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await pickDraft(wizard, 'We already drafted');
    await toPage(wizard, 'Have you drafted yet?');
    await wizard.getByText('Not yet, we’re using a Google Sheet').click();
    const link = wizard.getByLabel('Link to your sheet (optional)');
    await link.fill('https://example.com/sheet');
    await expect(wizard.getByRole('button', { name: /^Next/ })).toBeDisabled();
    await link.fill(sheet);
    await next(wizard);
    // The draft is still to come, so the question is about now.
    await expect(wizard.getByRole('heading', { name: 'Does your draft have any rules?' })).toBeVisible();
    await toPage(wizard, 'Check your league');
    await wizard.getByRole('button', { name: 'See my post' }).click();
    const post = wizard.getByRole('group', { name: 'Preview of your Discord post' });
    await expect(post).toContainText('Draft: Google Sheets, not Gymcord Fantasy');
    await expect(post).not.toContainText('docs.google.com');
    await wizard.getByRole('button', { name: 'Create and post' }).click();
    await expect(page.getByRole('heading', { name: 'Chalk Club is in #fantasy' })).toBeVisible();
    expect((await saved(db, host)).draft_link).toBe(sheet);

    await page.getByRole('button', { name: 'Close', exact: true }).click();
    // The closed pop-up's step in the history goes just after it. Nobody types an address that fast.
    await page.waitForFunction(() => !history.state?.layer);
    await page.goto(page.url().replace(/(leagues\/\d+).*/, '$1/info'));
    await expect(page.getByRole('link', { name: 'Open the Google Sheet' })).toHaveAttribute('href', sheet);
});

test('a league that already drafted is asked nothing about drafting or posting', async ({ visit, db }) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    const asked = await pretendBot(page, db, host);
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await pickDraft(wizard, 'We already drafted');
    await finish(wizard, page, 'Chalk Club');
    expect(await saved(db, host)).toMatchObject({ already_drafted: true, channel_id: null });
    expect(asked.filter((b) => b.action === 'post' || b.action === 'channel')).toEqual([]);
    await expect(page.getByRole('button', { name: 'Add my gymnasts' })).toBeVisible();
    await page.getByRole('button', { name: 'Do this later' }).click();
    // The closed pop-up's step in the history goes just after it. Nobody types an address that fast.
    await page.waitForFunction(() => !history.state?.layer);
    await page.goto(page.url().replace(/(leagues\/\d+).*/, '$1/info'));
    await expect(page.getByText('Before the league was created.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Preview my Discord post' })).toHaveCount(0);
});

test('the Draft page reminds the host until they close it, on every page', async ({ visit, db }) => {
    await db.query('update discord_settings set live_on = true, test_on = true');
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', draft_order: 'snake', autodraft_start_at: soon() });
    await db.query('insert into live_drafts (league_id, seconds) values ($1, 90) on conflict (league_id) do update set seconds = 90', [league.id]);
    const page = await visit(`/leagues/${league.host.id}`, league.host.player);
    const card = page.getByRole('region', { name: 'Looking for players?' });
    await card.getByRole('button', { name: 'Preview my Discord post' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Your pitch (optional)').fill('Hello');
    const next = dialog.getByRole('button', { name: 'See my post' });
    if (await next.isVisible()) await next.click();
    await expect(dialog.getByRole('group', { name: 'Preview of your Discord post' })).toContainText('90 seconds for each turn');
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

test('closing Looking for players? in one league leaves it in the host’s other leagues', async ({ visit, db }) => {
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
    await expect.poll(saved).toContain(`announce-card:${one.id}`);

    for (const where of ['/info', '']) {
        await page.goto('/fantasy/favicon.png');
        await page.goto(`/fantasy/#/leagues/${two.host.id}${where}`);
        await expect(card).toBeVisible();
        await page.goto('/fantasy/favicon.png');
        await page.goto(`/fantasy/#/leagues/${one.host.id}${where}`);
        await expect(where ? page.getByRole('button', { name: 'Preview my Discord post' }) : page.getByRole('region', { name: 'Live draft' })).toBeVisible();
        await page.waitForTimeout(800);
        await expect(card).toHaveCount(0);
    }
});

test('a league that drafts somewhere else looks for players until it has drafted, is full or was posted', async ({ visit, db }) => {
    await db.query('update discord_settings set live_on = true, test_on = true');
    const league = await addLeague(db, await addPlayer(db, 'Host'), { name: 'Sheet League', draft_style: 'previously_drafted', max_teams: 2 });
    const page = await visit(`/leagues/${league.host.id}`, league.host.player);
    const card = page.getByRole('region', { name: 'Looking for players?' });
    const roster = page.getByRole('region', { name: 'Your roster' });
    const info = page.getByRole('button', { name: 'Preview my Discord post' });
    await expect(card).toBeVisible();
    const [above, below] = await Promise.all([card, roster].map(async (at) => (await at.boundingBox())!));
    expect(below.y - above.y - above.height).toBeGreaterThanOrEqual(19.5);
    await fitsAcross(page);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-elsewhere.png` });
    const gone = async () => {
        await page.goto('/fantasy/favicon.png');
        await page.goto(`/fantasy/#/leagues/${league.host.id}`);
        await expect(roster).toBeVisible();
        await page.waitForTimeout(800);
        await expect(card).toHaveCount(0);
    };

    const guest = await addTeam(db, league, await addPlayer(db, 'Guest'), 'Guest Team');
    await gone();
    await page.goto(`/fantasy/#/leagues/${league.host.id}/info`);
    await expect(info).toBeVisible();
    await expect(card).toHaveCount(0);

    await db.query('delete from league_members where id = $1', [guest.id]);
    await db.query(`insert into league_discord (league_id, status, posted_at) values ($1, 'closed', now())`, [league.id]);
    await gone();
    await page.goto(`/fantasy/#/leagues/${league.host.id}/info`);
    await expect(info).toBeVisible();
    await expect(card).toHaveCount(0);

    await db.query('delete from league_discord where league_id = $1', [league.id]);
    await db.query('insert into roster_gymnasts (league_id, league_member_id, gymnast_id) select $1, $2, id from gymnasts order by id limit 1', [league.id, league.host.id]);
    await gone();
});

test('the host changes the Google Sheet link in League settings', async ({ visit, db }) => {
    const sheet = 'https://docs.google.com/spreadsheets/d/abc123/edit';
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'previously_drafted' });
    const page = await visit(`/leagues/${league.host.id}/info?settings=league`, league.host.player);
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('tab', { name: 'Draft', exact: true }).click();
    const link = dialog.getByLabel('Link to your Google Sheet (optional)');
    await link.fill('https://example.com');
    await expect(dialog.getByRole('button', { name: /^Save/ })).toBeDisabled();
    await link.fill(sheet);
    await dialog.getByRole('button', { name: /^Save/ }).click();
    await expect(page.getByRole('link', { name: 'Open the Google Sheet' })).toHaveAttribute('href', sheet);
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
    // On phones it's right under the Edit league settings button, so those two sit close, like one group.
    expect(await gaps(button)).toEqual([info.project.name === 'phone' ? 8 : 20, 20, 20]);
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
    await seeTipsAgain(page, db, host, []);
    await pretendBot(page, db, host);
    await watchGuides(page);
    await page.getByRole('button', { name: 'Start a league' }).click();
    await createLeague(page, 'Chalk Club');
    // Long enough for the Draft tab underneath to finish loading.
    await page.waitForTimeout(3000);
    expect(await guides(page)).toEqual([]);

    // The post they can still make from League info, over the page underneath.
    await page.goto(page.url().replace(/(leagues\/\d+).*/, '$1/info'));
    await page.reload();
    await watchGuides(page);
    await page.getByRole('button', { name: 'Preview my Discord post' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Change something' }).click();
    await dialog.getByLabel('Your pitch (optional)').fill('Come play with us');
    await page.waitForTimeout(2000);
    expect(await guides(page)).toEqual([]);
    await expect(dialog.getByLabel('Your pitch (optional)')).toHaveValue('Come play with us');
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
    await seeTipsAgain(page, db, host, []);
    await watchGuides(page);
    await page.getByRole('button', { name: 'Start a league' }).click();
    await createLeague(page, 'Chalk Club');
    await page.getByRole('button', { name: 'Go to my draft list' }).click();
    const guide = page.getByRole('dialog', { name: 'How the live draft works' });
    await expect(guide).toBeVisible();
    await page.waitForTimeout(600);
    expect(await guides(page)).toEqual(['live draft guide']);
    await guide.getByRole('button', { name: 'Not now' }).click();
    await expect(page.locator('.tour')).toBeVisible();
});

test('the host posts from the More menu while the league has room and hasn’t drafted', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { name: 'Menu League', draft_style: 'live', draft_order: 'snake', max_teams: 3, autodraft_start_at: soon() });
    const guest = await addTeam(db, league, await addPlayer(db, 'Guest'), 'Guest Team');
    // Closing the card doesn't take the menu's way in.
    await db.query(`update profiles set seen_tips = array_append(seen_tips, $1) where id = $2`, [`announce-card:${league.id}`, league.host.player.id]);
    const page = await visit(`/leagues/${league.host.id}`, league.host.player);
    await pretendBot(page, db, league.host.player);
    await page.reload();
    const more = (on: Page) => on.getByRole('button', { name: 'More', exact: true });
    const item = (on: Page, name: string | RegExp) => on.getByRole('menuitem', { name });
    const shot = async (name: string) => {
        if (!process.env.SHOTS) return;
        await page.waitForTimeout(600); // pop-ups fade in
        await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-menu-${name}.png` });
    };

    await more(page).click();
    await expect(item(page, 'Post to Gymcord')).toBeVisible();
    await fitsAcross(page);
    await shot('1-post');
    await item(page, 'Post to Gymcord').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('You\'re allowed to post here.')).toBeVisible();
    await shot('2-form');
    const see = dialog.getByRole('button', { name: 'See my post' });
    if (await see.isVisible()) await see.click();
    await shot('3-preview');
    await dialog.getByRole('button', { name: /^Post to #fantasy/ }).click();
    await expect(page.getByRole('heading', { name: /Menu League is in #fantasy/ })).toBeVisible();
    await shot('4-done');
    await page.getByRole('button', { name: 'Done' }).click();
    await popupsClosed(page);

    // It's up: the same place changes it or takes it down.
    await more(page).click();
    await expect(item(page, 'Edit Discord post')).toBeVisible();
    await expect(item(page, 'Post to Gymcord')).toHaveCount(0);
    await shot('5-edit');
    await item(page, 'Edit Discord post').click();
    await expect(page.getByRole('dialog', { name: 'Edit Discord post' })).toBeVisible();
    await shot('6-change');

    const offers = async (who: { id: string }, at: number, yes: boolean) => {
        const on = await visit(`/leagues/${at}/info`, who);
        await more(on).click();
        await expect(item(on, 'League info')).toBeVisible();
        if (!yes) await on.waitForTimeout(800);
        await expect(item(on, 'Post to Gymcord')).toHaveCount(yes ? 1 : 0);
    };
    // Taken down: it can go up again. Players who don't host never see it.
    await db.query(`update league_discord set status = 'closed', post_message_id = null where league_id = $1`, [league.id]);
    await offers(league.host.player, league.host.id, true);
    await offers(guest.player, guest.id, false);
    const last = await addTeam(db, league, await addPlayer(db, 'Last'), 'Last Team');
    await offers(league.host.player, league.host.id, false);
    await db.query('delete from league_members where id = $1', [last.id]);
    await offers(league.host.player, league.host.id, true);
    // The host starts the draft days early.
    await db.query(`insert into live_drafts (league_id, phase, started_at) values ($1, 'live', now()) on conflict (league_id) do update set phase = 'live', started_at = now()`, [league.id]);
    await offers(league.host.player, league.host.id, false);
    await db.query(`update live_drafts set phase = 'lobby', started_at = null where league_id = $1`, [league.id]);
    await offers(league.host.player, league.host.id, true);
    await db.query('update leagues set autodraft_completed_at = now() where id = $1', [league.id]);
    await offers(league.host.player, league.host.id, false);
});

test('a league that drafts somewhere else has Post to Gymcord in the menu until its host has a roster', async ({ visit, db }) => {
    await db.query('update discord_settings set live_on = true, test_on = true');
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'previously_drafted', max_teams: 4 });
    const page = await visit(`/leagues/${league.host.id}`, league.host.player);
    const item = page.getByRole('menuitem', { name: 'Post to Gymcord' });
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(item).toBeVisible();
    await db.query('insert into roster_gymnasts (league_id, league_member_id, gymnast_id) select $1, $2, id from gymnasts order by id limit 1', [league.id, league.host.id]);
    await page.reload();
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'League info' })).toBeVisible();
    await page.waitForTimeout(800);
    await expect(item).toHaveCount(0);
});
