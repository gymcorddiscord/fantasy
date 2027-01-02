import { addLeague, addPlayer } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';
import { finish, heading, next, pickDraft, toPage } from './wizard';

test.use({ moment: 'preseason' });
const SHOTS = process.env.SHOTS;
const NAME = /^Bot posts picks in Discord channel/;

test('a host turns on the round posts while creating a live draft with a private channel', async ({ visit, db }, info) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    await db.query(`update discord_settings set live_on = true, test_on = true, live_channel_id = '1', posts_per_day = 60`);
    await page.route('**/functions/v1/discord-league', (route) => route.fulfill({ json: { ok: true } }));
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await pickDraft(wizard, 'Live draft');
    await toPage(wizard, 'Do you have all your players?', { league: 'Round Table' });
    const box = wizard.getByRole('checkbox', { name: NAME });
    const channel = wizard.getByRole('checkbox', { name: /^Make a private Discord channel/ });
    await expect(box).not.toBeChecked();
    await channel.uncheck();
    await expect(box).toHaveCount(0);
    await channel.check();
    await box.check();
    await fitsAcross(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-create.png` });
    await next(wizard);
    await heading(wizard, 'Check your league');
    await expect(wizard.getByRole('button', { name: /^Players/ })).toContainText('Picks posted after every round');
    await finish(wizard, page, 'Round Table');
    expect((await db.query('select post_picks from leagues where commissioner_id = $1', [host.id])).rows).toEqual([{ post_picks: true }]);
});

for (const way of ['Autodraft', 'Slow draft'] as const)
    test(`${way}: the form doesn’t offer it`, async ({ visit, db }) => {
        const page = await visit('/join', await addPlayer(db, 'Host'));
        await db.query(`update discord_settings set live_on = true, test_on = true, live_channel_id = '1', posts_per_day = 60`);
        await page.getByRole('button', { name: 'Start a league' }).click();
        const wizard = page.getByRole('dialog');
        await pickDraft(wizard, way);
        await toPage(wizard, 'Do you have all your players?');
        await expect(wizard.getByText('private Discord channel')).toBeVisible();
        await expect(wizard.getByRole('checkbox', { name: NAME })).toHaveCount(0);
    });

test('a host turns it on later in League settings, only if the league has a channel', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2027-01-05T01:00:00Z' });
    const open = async () => {
        const page = await visit(`/leagues/${league.host.id}/info?settings=league`, league.host.player);
        const settings = page.getByRole('dialog');
        await settings.getByRole('tab', { name: 'Draft', exact: true }).click();
        await expect(settings.getByRole('checkbox', { name: /^Hard mode/ })).toBeVisible();
        return { page, settings };
    };
    const before = await open();
    await expect(before.settings.getByRole('checkbox', { name: NAME })).toHaveCount(0);
    await db.query(`insert into league_discord (league_id, guild_id, channel_id, test) values ($1, '9', '3', true) on conflict (league_id) do update set channel_id = '3'`, [league.id]);
    const { page, settings } = await open();
    await settings.getByRole('checkbox', { name: NAME }).check();
    await fitsAcross(page);
    await settings.getByRole('checkbox', { name: NAME }).evaluate((e) => e.scrollIntoView({ block: 'center' }));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-settings.png` });
    await settings.getByRole('button', { name: 'Save changes' }).click();
    await expect.poll(async () => (await db.query('select post_picks from leagues where id = $1', [league.id])).rows[0].post_picks).toBe(true);
});
