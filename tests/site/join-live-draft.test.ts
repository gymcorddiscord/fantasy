import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, seeTips, test } from './fixtures';

test.use({ moment: 'preseason' });

const LIVE = { name: 'Tuesday Tumblers', draft_style: 'live', draft_order: 'snake', random_draft_order: true, max_teams: 8, up_count: 2, count_score: 1 };
/** The test copy's own clock, this many seconds from now. */
const from = async (db: any, seconds: number) => new Date(Number((await db.query('select extract(epoch from now()) * 1000 as t')).rows[0].t) + seconds * 1000).toISOString();

test('from the invite link to the draft page in two clicks', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, autodraft_start_at: await from(db, 620) });
    const jo = await addPlayer(db, 'Jo');
    const page = await visit(`/join/${league.join_code}`, jo);
    await seeTips(db, jo, ['switcher-tour']);
    await page.reload();
    await expect(page.getByText(/in\s10\sminutes/)).toBeVisible();
    await expect(page.getByText('1 of 8', { exact: true })).toBeVisible();
    await fitsAcross(page);
    expect(await problems(page, 'Join')).toEqual([]);
    // The colors are already picked.
    await page.getByLabel('Team name').fill('Vault Vixens');
    await page.getByRole('button', { name: 'Join league' }).click();

    const guide = page.getByRole('dialog', { name: "You're in Tuesday Tumblers" });
    await expect(guide.getByText('You get 60 seconds.')).toBeVisible();
    await fitsAcross(page);
    expect(await problems(page, 'Live draft guide')).toEqual([]);
    await guide.getByRole('button', { name: 'Not now' }).click();
    const top = page.getByRole('region', { name: 'Live draft' });
    await expect(top.getByRole('timer')).toHaveText(/^(10|9):\d\d$/);
    await expect(top.getByText('1 of 2')).toBeVisible();
    expect(await problems(page, 'Draft tab before a live draft')).toEqual([]);

    // Once per person, and again on request.
    await page.reload();
    await expect(top).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'How it works' }).click();
    await expect(page.getByRole('dialog', { name: 'How the live draft works' })).toBeVisible();
});

test('the draft opens by itself for everyone waiting, also with a pop-up open', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, autodraft_start_at: await from(db, 600) });
    const jo = await addTeam(db, league, await addPlayer(db, 'Jo'));
    const kim = await addTeam(db, league, await addPlayer(db, 'Kim'));
    const [waiting, busy, host] = [await visit(`/leagues/${jo.id}`, jo.player), await visit(`/leagues/${kim.id}`, kim.player), await visit(`/leagues/${league.host.id}`, league.host.player)];
    await busy.getByRole('button', { name: 'Pick my own' }).click();
    await expect(busy.getByRole('dialog')).toBeVisible();
    await expect(waiting.getByRole('button', { name: 'Start the draft' })).toHaveCount(0);
    // Ahead of time, starting asks first.
    await host.getByRole('button', { name: 'Start the draft' }).click();
    await expect(host.getByText(/It's earlier than planned/)).toBeVisible();
    await host.getByRole('button', { name: 'Start now' }).click();
    for (const page of [host, waiting, busy]) await expect(page.getByRole('region', { name: 'On the clock' })).toBeVisible();
});

test('the countdown changes color for the last two minutes, in light mode too', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, autodraft_start_at: await from(db, 128) });
    const jo = await addTeam(db, league, await addPlayer(db, 'Jo'));
    const page = await visit(`/leagues/${jo.id}`, jo.player);
    const clock = page.getByRole('timer');
    await expect(clock).toHaveText(/^[12]:\d\d$/);
    await expect(clock).toHaveClass('dw-hero--soon', { timeout: 20_000 });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    expect(await problems(page, 'Draft tab, last two minutes, light')).toEqual([]);
});

for (const kind of ['solo', 'versus', 'duel', 'hard'])
    test(`joining and waiting fit every screen: ${kind}`, async ({ visit, db }, info) => {
        test.skip(info.project.name !== 'computer', 'sets its own sizes');
        const extra = { solo: {}, versus: { format: 'versus', side_names: ['Sun', 'Moon'], placed_by: 'players' }, duel: { format: 'duel', placed_by: 'random' }, hard: { hard_mode: true, random_draft_order: false } }[kind];
        const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, name: 'The Wednesday Night Tumbling Club', autodraft_start_at: await from(db, 3 * 24 * 3600), ...extra });
        const teams = [league.host];
        for (const n of ['Jo', 'Kim', 'WWWWWWWWWWWWWWWWWWWWWWWWWWWWWW']) teams.push(await addTeam(db, league, await addPlayer(db, n)));
        const [join, wait, host] = [await visit(`/join/${league.join_code}`, await addPlayer(db, 'New')), await visit(`/leagues/${teams[1].id}`, teams[1].player), await visit(`/leagues/${league.host.id}`, league.host.player)];
        await expect(join.getByRole('heading', { name: /^Join The/ })).toBeVisible();
        await join.getByText('Scoring and rules').click();
        for (const p of [wait, host]) await expect(p.getByRole('region', { name: 'Live draft' }).getByText('2 of 4')).toBeVisible({ timeout: 15_000 }); // days ahead, it looks every 10 seconds
        await expect(wait.getByRole('button', { name: 'Gymcord list' })).toHaveCount(kind === 'hard' ? 0 : 1);
        for (const [w, h] of [[320, 568], [360, 740], [390, 844], [768, 1024], [1024, 768], [1440, 900]])
            for (const [name, p] of [['join', join], ['wait', wait], ['host', host]] as const) {
                await p.setViewportSize({ width: w, height: h });
                await fitsAcross(p);
                if (process.env.SHOTS) await p.waitForTimeout(150), await p.screenshot({ path: `${process.env.SHOTS}/${kind}-${name}-${w}.png`, fullPage: true });
            }
    });

test('the countdown comes before everything else, also for the host', async ({ visit, db }) => {
    await db.query('update discord_settings set live_on = true, test_on = true');
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, format: 'versus', side_names: ['Sun', 'Moon'], placed_by: 'players', autodraft_start_at: await from(db, 600) });
    await addTeam(db, league, await addPlayer(db, 'Jo'));
    const page = await visit(`/leagues/${league.host.id}`, league.host.player);
    const top = async (name: string) => (await page.getByRole('region', { name }).boundingBox())!.y;
    await expect(page.getByRole('region', { name: 'Looking for players?' })).toBeVisible();
    expect(await top('Live draft')).toBeLessThan(await top('Looking for players?'));
    expect(await top('Looking for players?')).toBeLessThan(await top('Your side'));
    // Even gaps, and every card's text starts at the same place.
    const cards = await page.locator('.dw-hero, .ac, .gs-card, .dls').evaluateAll((all) => all.map((c) => ({ box: c.getBoundingClientRect(), pad: getComputedStyle(c).paddingLeft })));
    expect(cards).toHaveLength(4);
    for (const [i, c] of cards.entries()) {
        expect(c.pad).toBe(cards[0].pad);
        if (i) expect(Math.round(c.box.top - cards[i - 1].box.bottom)).toBe(14);
    }
});
