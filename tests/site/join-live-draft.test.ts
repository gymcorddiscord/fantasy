import type { Locator } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, seeTipsAgain, test, joinLeague } from './fixtures';

test.use({ moment: 'preseason' });

const LIVE = { name: 'Tuesday Tumblers', draft_style: 'live', draft_order: 'snake', random_draft_order: true, max_teams: 8, up_count: 2, count_score: 1 };
/** The test copy's own clock, this many seconds from now. */
const from = async (db: any, seconds: number) => new Date(Number((await db.query('select extract(epoch from now()) * 1000 as t')).rows[0].t) + seconds * 1000).toISOString();

test('from the invite link to the draft page in three clicks', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, autodraft_start_at: await from(db, 620) });
    const jo = await addPlayer(db, 'Jo');
    const page = await visit(`/join/${league.join_code}`, jo);
    await seeTipsAgain(page, db, jo, ['draft-deadline:2027', 'host-news:2026-12', 'switcher-tour']);
    await expect(page.getByText(/in\s10\sminutes/)).toBeVisible();
    await expect(page.getByText('1 of 8 spots taken')).toBeVisible();
    await fitsAcross(page);
    expect(await problems(page, 'Join')).toEqual([]);
    // The colors are already picked.
    await joinLeague(page);
    await page.getByLabel('Team name').fill('Vault Vixens');
    // The bot hears about the name, so it can say who joined.
    const told = page.waitForRequest((r) => r.url().endsWith('/functions/v1/discord-league') && r.postDataJSON()?.action === 'sync');
    await page.getByRole('button', { name: 'Save team' }).click();
    await told;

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
    await expect(waiting.getByRole('button', { name: 'Start draft' })).toHaveCount(0);
    // Ahead of time, starting asks first.
    await host.getByRole('button', { name: 'Start draft' }).click();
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

test('the league host shares the link to the draft, and it brings back players of a full league', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, max_teams: 2, autodraft_start_at: await from(db, 600) });
    const jo = await addTeam(db, league, await addPlayer(db, 'Jo'));
    const host = await visit(`/leagues/${league.host.id}`, league.host.player);
    // The menu phones open, and the clipboard computers copy to.
    await host.evaluate(() => {
        const w = window as any;
        Object.defineProperty(navigator, 'share', { configurable: true, value: async (d: ShareData) => void (w.sent = d.url) });
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => void (w.copied = t) } });
    });
    await host.getByRole('button', { name: 'League link' }).click();
    const phone = info.project.name === 'phone';
    if (!phone) await expect(host.getByText('League link copied')).toBeVisible();
    const link: string = await host.evaluate((k) => (window as any)[k], phone ? 'sent' : 'copied');
    expect(link).toContain(`#/join/${league.join_code}`);

    const page = await visit(link.split('#')[1], jo.player);
    await expect(page.getByRole('region', { name: 'Live draft' })).toBeVisible();
    // Only the league host has the button.
    await expect(page.getByRole('button', { name: /^(Invite|League) link$/ })).toHaveCount(0);

    const late = await visit(link.split('#')[1], await addPlayer(db, 'Lee'));
    await expect(late.getByRole('heading', { name: /is full$/ })).toBeVisible();
    await expect(late.getByText('All 2 spots are taken.', { exact: false })).toBeVisible();
    await fitsAcross(late);
    expect(await problems(late, 'Full league')).toEqual([]);
    await late.screenshot({ path: info.outputPath('full-page.png') });
    await late.getByRole('button', { name: 'Check again' }).click();
    await expect(late.getByText('Still full')).toBeVisible();
    // A spot opens, and the same page lets them in. Nobody is removed: Jo's page is still open, and would ask for a draft they're not in.
    await db.query('update leagues set max_teams = 3 where id = $1', [league.id]);
    await late.getByRole('button', { name: 'Check again' }).click();
    await expect(late.getByRole('heading', { name: /^Join / })).toBeVisible();
});

test('during the draft, the link opens the draft room for players and tells anyone new to wait', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, autodraft_start_at: await from(db, 600) });
    const jo = await addTeam(db, league, await addPlayer(db, 'Jo'));
    const late = await visit(`/join/${league.join_code}`, await addPlayer(db, 'Lee'));
    await expect(late.getByRole('heading', { name: /^Join / })).toBeVisible();
    const host = await visit(`/leagues/${league.host.id}`, league.host.player);
    await host.getByRole('button', { name: 'Start draft' }).click();
    await host.getByRole('button', { name: 'Start now' }).click();
    await expect(host.getByRole('region', { name: 'On the clock' })).toBeVisible();

    const page = await visit(`/join/${league.join_code}`, jo.player);
    await expect(page.getByRole('region', { name: 'On the clock' })).toBeVisible();
    await joinLeague(late);
    await expect(late.getByText('This league is drafting right now. Try again when the draft is finished.')).toBeVisible();
});

test('a league host who only hosts sees the countdown first, with the link', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, autodraft_start_at: await from(db, 600) });
    await addTeam(db, league, await addPlayer(db, 'Jo'));
    await db.query(`set session_replication_role = replica; update league_members set is_playing = false where id = ${league.host.id}; set session_replication_role = origin`);
    const page = await visit(`/leagues/${league.host.id}`, league.host.player);
    const top = page.getByRole('region', { name: 'Live draft' });
    await expect(top.getByRole('button', { name: 'Invite link' })).toBeVisible();
    await expect(page.getByText("You're hosting, not playing")).toHaveCount(0);
    await fitsAcross(page);
});

test('the league host\u2019s buttons keep their words on one line on small phones', async ({ visit, db }, info) => {
    test.skip(info.project.name !== 'phone');
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, autodraft_start_at: await from(db, 600) });
    await addTeam(db, league, await addPlayer(db, 'Jo'));
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) select $1, g, g from generate_series(1, 41) g', [league.host.id]);
    const page = await visit(`/leagues/${league.host.id}`, league.host.player);
    const start = page.getByRole('button', { name: 'Start draft' });
    const share = page.getByRole('button', { name: 'Invite link' });
    /** 1, or 2 if its words wrap. */
    const lines = (l: Locator) => l.evaluate((e) => {
        const tops: number[] = [];
        const words = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
        while (words.nextNode()) {
            const range = document.createRange();
            range.selectNodeContents(words.currentNode);
            tops.push(...[...range.getClientRects()].map((r) => r.bottom));
        }
        return Math.max(...tops) - Math.min(...tops) < 10 ? 1 : 2;
    });
    const top = (l: Locator) => l.evaluate((e) => Math.round(e.getBoundingClientRect().top));
    for (const width of [412, 360, 320]) {
        await page.setViewportSize({ width, height: 780 });
        for (const b of [start, share]) expect(await lines(b), `${width}px`).toBe(1);
        expect(await top(start)).toBe(await top(share));
        await fitsAcross(page);
    }
    await page.setViewportSize({ width: 360, height: 780 });
    expect(await lines(page.getByRole('heading', { name: /^Your draft list/ }))).toBe(1);
    if (process.env.SHOTS) for (const width of [360, 320]) { await page.setViewportSize({ width, height: 780 }); await page.screenshot({ path: `${process.env.SHOTS}/tab-${width}.png` }); }
    // Text much bigger than usual: they stack, and the words still don't wrap.
    await page.addStyleTag({ content: '.dw-hero .gds-button { font-size: 24px !important; }' });
    expect(await top(share)).toBeGreaterThan(await top(start));
    for (const b of [start, share]) expect(await lines(b)).toBe(1);
    await fitsAcross(page);
});

test('on phones, scores on the draft list never touch the school logo, and stay under their events', async ({ visit, db }, info) => {
    test.skip(info.project.name !== 'phone');
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, autodraft_start_at: await from(db, 600) });
    await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) select $1, g, g from generate_series(1, 115) g', [league.host.id]);
    const page = await visit(`/leagues/${league.host.id}`, league.host.player);
    await expect(page.locator('.dls__list li').first()).toBeVisible();
    for (const width of [412, 390, 360, 340, 320]) {
        await page.setViewportSize({ width, height: 780 });
        const off = await page.evaluate(() => {
            const box = (e: Element) => e.getBoundingClientRect();
            const heads = [...document.querySelectorAll('.dls .ev-heads span')].map((e) => box(e).right);
            return [...document.querySelectorAll('.dls__list li')].flatMap((li) => {
                const logo = box(li.querySelector('.school-logo')!);
                return [...li.querySelectorAll('.tr-g__evv')].flatMap((e, i) => {
                    const score = box(e);
                    const touches = score.left < logo.right && score.right > logo.left && score.top < logo.bottom - 1 && score.bottom > logo.top;
                    return touches || Math.abs(score.right - heads[i]) > 1.5 ? [`${li.textContent} ${i}`] : [];
                });
            });
        });
        expect(off, `${width}px`).toEqual([]);
        await fitsAcross(page);
    }
});
