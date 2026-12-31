import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { draftTool, expect, fitsAcross, minutesAhead, test } from './fixtures';
import { finish, pickDraft, toPage } from './wizard';

test.use({ moment: 'preseason' });

/** The site asks the bot for a channel. Nothing here reaches Discord. */
const bot = async (page: any) => {
    const asked: any[] = [];
    await page.route('**/functions/v1/discord-league', (route: any) => {
        asked.push(route.request().postDataJSON());
        return route.fulfill({ json: { ok: true } });
    });
    return asked;
};
const slow = { draft_style: 'live', slow_draft: true, draft_order: 'fixed', random_draft_order: false, roster_size: 20, up_count: 10, count_score: 5 };

test('a host starts a slow draft league and sees the time for each pick', async ({ visit, db }) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    const asked = await bot(page);
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await pickDraft(wizard, 'Slow draft');
    await toPage(wizard, 'When does the slow draft start?');

    // It's now noon on Dec 28 there, and the draft is set for within two hours.
    await expect(wizard.locator('.gds-datetimepicker__trigger')).toContainText(/Dec 28, 2026 · (1:45|2:00|2:15|2:30) PM/);
    const time = wizard.locator('.sd-note');
    await expect(time).toContainText(/Pick as fast as you can, so your league finishes on time\. Picks need to average less than 1 hour/);
    await expect(wizard.getByRole('button', { name: '12 hours', exact: true })).toBeVisible();

    // More teams means less time for each pick.
    const setTeams = async (n: string) => {
        for (let i = 0; i < 2; i++) await wizard.getByRole('button', { name: /Back/ }).click();
        const teams = wizard.getByRole('textbox', { name: /^Teams/ });
        await teams.fill(n);
        await teams.blur();
        for (let i = 0; i < 2; i++) await wizard.getByRole('button', { name: /^Next/ }).click();
    };
    await setTeams('50');
    await expect(time).toContainText('less than 14 minutes');
    await setTeams('10');
    await expect(time).toContainText('less than 1 hour 11 minutes');
    await finish(wizard, page, 'Tuesday Tumblers');

    const { rows } = await db.query('select id, draft_style, slow_draft, slow_seconds, max_teams from leagues where commissioner_id = $1', [host.id]);
    expect(rows[0]).toMatchObject({ draft_style: 'live', slow_draft: true, slow_seconds: 43_200, max_teams: 10 });
    await expect.poll(() => asked).toContainEqual({ action: 'channel', leagueId: Number(rows[0].id) });
});

test('the link from Discord opens your own draft page, ready to pick', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...slow, autodraft_start_at: await minutesAhead(db, 30) });
    const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    await db.query(`insert into league_discord (league_id, status, channel_id, guild_id) values ($1, 'closed', '9', '1')`, [league.id]);
    const picks = async () => Number((await db.query('select n from live_drafts where league_id = $1', [league.id])).rows[0].n);

    // Before it starts, nobody is asked to wait there.
    const hana = await visit(`/league/${league.id}/draft`, league.host.player);
    const asked = await bot(hana);
    await expect(hana.getByRole('heading', { name: 'Slow draft' })).toBeVisible();
    await expect(hana.getByRole('link', { name: 'Open your league’s channel' })).toHaveAttribute('href', 'https://discord.com/channels/1/9');
    await expect(hana.getByText(/players are here/)).toHaveCount(0);
    await fitsAcross(hana);
    await hana.getByRole('button', { name: 'Start early' }).click();
    await hana.getByRole('button', { name: 'Start now' }).click();

    const clock = hana.getByRole('region', { name: 'On the clock' });
    await expect(clock.getByText('Your pick')).toBeVisible();
    await expect(clock).toContainText(/\d+h \d\dm \d\ds left/);
    await expect(clock).toContainText(/until/);
    // The bot is asked to say so right away, without naming a league.
    await expect.poll(() => asked).toEqual([{ action: 'turns' }]);
    await hana.getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).first().click();
    await hana.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
    await expect.poll(picks).toBe(1);
    await expect.poll(() => asked).toEqual([{ action: 'turns' }, { action: 'turns' }]);

    const jo = await visit(`/league/${league.id}/draft`, other.player);
    await bot(jo);
    await expect(jo).toHaveURL(new RegExp(`/leagues/${other.id}/draft`));
    await expect(jo.getByRole('region', { name: 'On the clock' }).getByText('Your pick')).toBeVisible();
    await fitsAcross(jo);
    await jo.getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).first().click();
    await jo.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
    await expect.poll(picks).toBe(2);
});

test('a slow draft without a channel tells the host, who can make one', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...slow, autodraft_start_at: '2026-12-29T17:00:00Z' });
    const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    const asked = await bot(page);
    const note = page.locator('.ld-slowno', { hasText: 'have a Discord channel yet' });
    await fitsAcross(page);
    await note.getByRole('button', { name: 'Make the channel' }).click();
    await expect.poll(() => asked).toEqual([{ action: 'channel', leagueId: league.id }]);
    const jo = await visit(`/leagues/${other.id}/draft`, other.player);
    await expect(jo.getByRole('heading', { name: 'Slow draft' })).toBeVisible();
    await expect(jo.getByRole('button', { name: 'Make the channel' })).toHaveCount(0);
});

test('alone in a slow draft league, the host can make it a live draft and draft alone', async ({ visit, db }) => {
    const host = await addPlayer(db, 'Host');
    const league = await addLeague(db, host, { ...slow, autodraft_start_at: null });
    const page = await visit(`/leagues/${league.host.id}/draft-list`, host);
    await bot(page);
    await expect(page.getByText("You're the only one in this league.")).toBeVisible();
    await fitsAcross(page);
    await page.getByRole('button', { name: 'Make it a live draft' }).click();
    await expect(page.getByRole('button', { name: 'Draft by myself' })).toBeVisible();
});

test('too little time left: the host can make it a live draft', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...slow, autodraft_start_at: '2027-01-07T15:00:00Z' });
    await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    const page = await visit(`/leagues/${league.host.id}`, league.host.player);
    await expect(page.getByText('There isn’t enough time left.', { exact: false })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start early' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Make it a live draft' }).click();
    await expect(page.getByRole('heading', { name: 'Players here' })).toBeVisible();
});

/** The design system's drop-down. */
const choose = async (page: any, scope: any, now: RegExp, next: string) => {
    await scope.getByRole('button', { name: now }).click();
    await page.getByRole('option', { name: next, exact: true }).click();
};

test('a host chooses the time for each pick when creating the league', async ({ visit, db }) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    await bot(page);
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await pickDraft(wizard, 'Slow draft');
    await toPage(wizard, 'When does the slow draft start?');
    const time = wizard.locator('.sd-time'); // 12 hours unless the host changes it
    const note = wizard.locator('.sd-note');
    await expect(time).toHaveCount(0); // the menu already says it
    await expect(note).toContainText(/Pick as fast as you can, so your league finishes on time\. Picks need to average less than/);
    await expect(note).toContainText('the site picks the rest from your draft lists');
    await choose(page, wizard, /12 hours/, '30 minutes');
    await expect(note).toContainText('Even if everyone uses all of their time');
    await finish(wizard, page, 'Own Time');
    await expect.poll(async () => (await db.query('select slow_seconds from leagues where commissioner_id = $1', [host.id])).rows[0]?.slow_seconds).toBe(1800);
});

test('a host changes the time before and during the draft, and players can’t', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...slow, autodraft_start_at: await minutesAhead(db, 30) });
    const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    const saved = async () => (await db.query('select l.slow_seconds, d.seconds from leagues l left join live_drafts d on d.league_id = l.id where l.id = $1', [league.id])).rows[0];
    const page = await visit(`/league/${league.id}/draft`, league.host.player);
    await bot(page);
    await choose(page, page, /Let the site decide/, '4 hours');
    await expect.poll(async () => (await saved()).slow_seconds).toBe(4 * 3600);
    await fitsAcross(page);
    await page.getByRole('button', { name: 'Start early' }).click();
    await page.getByRole('button', { name: 'Start now' }).click();
    await (await draftTool(page, /time limit/i)).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
    await choose(page, dialog, /4 hours/, '12 hours');
    await expect(dialog).toContainText('You get the extra time right away.');
    await fitsAcross(page);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await saved()).toEqual({ slow_seconds: 12 * 3600, seconds: 12 * 3600 });
    await expect(page.getByRole('region', { name: 'On the clock' })).toContainText(/11h \d\dm \d\ds left/);

    const jo = await visit(`/league/${league.id}/draft`, other.player);
    await bot(jo);
    await expect(jo.getByRole('region', { name: 'On the clock' })).toBeVisible();
    await expect(await draftTool(jo, /sound/)).toBeVisible();
    for (const role of ['button', 'menuitem'] as const) await expect(jo.getByRole(role, { name: /time limit/i })).toHaveCount(0);
});
