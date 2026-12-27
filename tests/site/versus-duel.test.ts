import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, popupsClosed, test, joinLeague } from './fixtures';

type Db = Parameters<typeof addPlayer>[0];
const SUN = { format: 'versus', side_names: ['Sun', 'Moon'] };
const AUTO = { draft_style: 'autodraft', draft_order: 'snake', autodraft_start_at: '2027-01-05T01:00:00Z' };
const shot = (page: any, name: string, info: any) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-${name}.png`, fullPage: !name.startsWith('d-') });
const group = async (db: Db, id: number) => (await db.query('select group_no from league_members where id = $1', [id])).rows[0].group_no;
const put = (db: Db, id: number, n: number) => db.query(`select set_config('gymcord.groups', 'on', false)`).then(() => db.query('update league_members set group_no = $2 where id = $1', [id, n])).then(() => db.query(`select set_config('gymcord.groups', '', false)`));
const colors = async (at: any) => {
    for (const name of ['Blue', 'White']) await at.getByRole('button', { name, exact: true }).click();
};
/** Nothing in an open pop-up scrolls sideways. */
const popupFits = async (dialog: any) =>
    expect(await dialog.evaluate((d: Element) => [...d.querySelectorAll('*')].filter((e) => e.clientWidth > 200 && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible').map((e) => e.className))).toEqual([]);

test.describe('before the season', () => {
    test.use({ moment: 'preseason' });

    test('a host starts a Versus league, and a player joins a side', async ({ visit, db }, info) => {
        const host = await addPlayer(db, 'Host');
        const page = await visit('/join', host);
        await page.getByRole('button', { name: 'Start a league' }).click();
        const d = page.getByRole('dialog');
        await d.getByLabel('League name').fill('Eclipse League');
        await d.getByLabel('Team name').fill('Solar Flares');
        await colors(d);
        await d.getByRole('button', { name: 'Next →' }).click();
        await d.getByRole('radio', { name: /^Versus/ }).click();
        await d.getByLabel('First side').fill('Sun');
        await d.getByLabel('Second side').fill('sun');
        await expect(d.getByText('The two sides need different names.')).toBeVisible();
        await expect(d.getByRole('button', { name: 'Next →' })).toBeDisabled();
        await d.getByLabel('Second side').fill('Moon');
        await d.getByRole('group', { name: 'Your side' }).getByRole('button', { name: 'Moon' }).click();
        await popupFits(d);
        await shot(page, 'd-create-versus', info);
        for (let i = 0; i < 3; i++) await d.getByRole('button', { name: 'Next →' }).click();
        await d.getByRole('button', { name: 'Create league' }).click();
        await expect(d.getByText('Versus: Sun against Moon')).toBeVisible();
        const { rows: [l] } = await db.query(`select l.*, m.group_no from leagues l join league_members m on m.league_id = l.id where l.name = 'Eclipse League' and l.commissioner_id = $1`, [host.id]);
        expect([l.format, l.side_names, l.placed_by, l.max_teams, l.group_no]).toEqual(['versus', ['Sun', 'Moon'], 'players', 12, 2]);

        const player = await addPlayer(db, 'Player');
        const join = await visit(`/join/${l.join_code}`, player);
        await expect(join.getByText('Versus: Sun against Moon, up to 6 players each. You pick your side when you join.')).toBeVisible();
        await shot(join, 'join-preview', info);
        await joinLeague(join);
        await join.getByLabel('Team name').fill('Sunny Side');
        await join.getByRole('button', { name: 'Next →' }).click();
        await expect(join.getByRole('button', { name: 'Join a side' })).toBeDisabled();
        await join.getByRole('radio', { name: /Sun/ }).click();
        await fitsAcross(join);
        await shot(join, 'join-side', info);
        await join.getByRole('button', { name: 'Join Sun' }).click();
        await expect(join.getByText(/on Sun/)).toBeVisible();
    });

    test('changing sides on the league page', async ({ visit, db }, info) => {
        const l = await addLeague(db, await addPlayer(db, 'Host'), { ...SUN, ...AUTO, max_teams: 4 });
        const a = await addTeam(db, l, await addPlayer(db, 'Ann'));
        const page = await visit(`/leagues/${a.id}`, a.player);
        await expect(page.getByRole('heading', { name: 'Pick your side' })).toBeVisible();
        await page.getByRole('radio', { name: /Sun/ }).click();
        await shot(page, 'pick-side', info);
        await page.getByRole('button', { name: 'Join Sun' }).click();
        await expect(page.getByRole('heading', { name: 'You’re on Sun' })).toBeVisible();
        await page.getByRole('button', { name: 'Switch to Moon' }).click();
        await expect(page.getByRole('heading', { name: 'You’re on Moon' })).toBeVisible();
        await fitsAcross(page);
        await shot(page, 'on-side', info);
    });

    test('partners ask, answer and split up', async ({ visit, db }, info) => {
        const l = await addLeague(db, await addPlayer(db, 'Host'), { format: 'duel', ...AUTO });
        const a = await addTeam(db, l, await addPlayer(db, 'Ann'));
        const b = await addTeam(db, l, await addPlayer(db, 'Bea'));
        const ann = await visit(`/leagues/${a.id}`, a.player);
        await expect(ann.getByText('Duel needs an even number of teams, and this league has 3.')).toBeVisible();
        await ann.getByRole('radio', { name: new RegExp(b.player.name) }).click();
        await shot(ann, 'find-partner', info);
        await ann.getByRole('button', { name: `Ask ${b.player.name}` }).click();
        await expect(ann.getByRole('heading', { name: `Waiting for ${b.player.name} to answer` })).toBeVisible();
        await fitsAcross(ann);
        await shot(ann, 'waiting', info);
        const bea = await visit(`/leagues/${b.id}`, b.player);
        await expect(bea.getByRole('heading', { name: `${a.player.name} wants to be your partner` })).toBeVisible();
        await shot(bea, 'asked', info);
        await bea.getByRole('button', { name: 'Be partners' }).click();
        await expect(bea.getByRole('heading', { name: `You and ${a.player.name} are partners` })).toBeVisible();
        await shot(bea, 'partners', info);
        // Closing it would hide the only way to change partner.
        await expect(bea.getByRole('region', { name: 'Your partner' }).getByRole('button', { name: 'Close' })).toHaveCount(0);
        await bea.getByRole('button', { name: 'Change partner' }).click();
        await bea.getByRole('button', { name: 'Yes, split up' }).click();
        await expect(bea.getByRole('heading', { name: 'Find a partner' })).toBeVisible();
        expect(await group(db, a.id)).toBe(null);
    });

    test('a settled partner or side card closes for good, until it changes', async ({ visit, db }, info) => {
        const saved = async (who: { id: string }) => (await db.query('select seen_tips from profiles where id = $1', [who.id])).rows[0].seen_tips;
        const l = await addLeague(db, await addPlayer(db, 'Host'), { format: 'duel', placed_by: 'host', draft_style: 'previously_drafted' });
        const [a, b, c] = [await addTeam(db, l, await addPlayer(db, 'Ann')), await addTeam(db, l, await addPlayer(db, 'Bea')), await addTeam(db, l, await addPlayer(db, 'Cat'))];
        await put(db, a.id, 1);
        await put(db, b.id, 1);
        const page = await visit(`/leagues/${a.id}`, a.player);
        const card = page.getByRole('region', { name: 'Your partner' });
        await expect(card.getByRole('heading', { name: `You and ${b.player.name} are partners` })).toBeVisible();
        await fitsAcross(page);
        await shot(page, 'partner-card', info);
        await card.getByRole('button', { name: 'Close' }).click();
        await expect(card).toHaveCount(0);
        await shot(page, 'partner-card-closed', info);
        await expect.poll(() => saved(a.player)).toContain(`group-card:${a.id}-${b.id}`);

        // Another device, same account.
        const phone = await visit(`/leagues/${a.id}`, a.player);
        await expect(phone.getByRole('button', { name: 'Add gymnasts' }).first()).toBeVisible();
        await expect(phone.getByRole('region', { name: 'Your partner' })).toHaveCount(0);

        // The host picks someone else: that's news.
        await put(db, b.id, 2);
        await put(db, c.id, 1);
        await phone.reload();
        await expect(phone.getByRole('heading', { name: `You and ${c.player.name} are partners` })).toBeVisible();

        const v = await addLeague(db, await addPlayer(db, 'Host'), { ...SUN, placed_by: 'host', draft_style: 'previously_drafted' });
        const d = await addTeam(db, v, await addPlayer(db, 'Dee'));
        const versus = await visit(`/leagues/${d.id}`, d.player);
        // Not on a side yet: nothing to close.
        await expect(versus.getByRole('heading', { name: 'Sun against Moon' })).toBeVisible();
        await expect(versus.getByRole('region', { name: 'Your side' }).getByRole('button', { name: 'Close' })).toHaveCount(0);
        await put(db, d.id, 1);
        await versus.reload();
        await expect(versus.getByRole('heading', { name: 'You’re on Sun' })).toBeVisible();
        await shot(versus, 'side-card', info);
        await versus.getByRole('region', { name: 'Your side' }).getByRole('button', { name: 'Close' }).click();
        await versus.reload();
        await expect(versus.getByRole('button', { name: 'Add gymnasts' }).first()).toBeVisible();
        await expect(versus.getByRole('region', { name: 'Your side' })).toHaveCount(0);
    });

    test('a partner link brings one person in as the partner', async ({ visit, db }, info) => {
        const l = await addLeague(db, await addPlayer(db, 'Host'), { format: 'duel', ...AUTO });
        const a = await addTeam(db, l, await addPlayer(db, 'Ann'));
        const ann = await visit(`/leagues/${a.id}`, a.player);
        await ann.getByRole('button', { name: /Copy partner link/ }).click();
        await expect(ann.getByText(/send it to one person/i)).toBeVisible();
        const code = (await db.query('select code from partner_links where league_member_id = $1', [a.id])).rows[0].code;
        const friend = await visit(`/join/${code}`, await addPlayer(db, 'Friend'));
        await expect(friend.getByText(`You’ll be partners with ${a.player.name}`)).toBeVisible();
        await joinLeague(friend);
        await friend.getByLabel('Team name').fill('Best Friends');
        await friend.getByRole('button', { name: 'Save team' }).click();
        await expect(friend.getByText(`You and ${a.player.name} are partners`)).toBeVisible();
        await shot(friend, 'joined-as-partner', info);
        expect(await group(db, a.id)).toBe(1);
    });

    test('joining a Duel league and asking someone', async ({ visit, db }, info) => {
        const l = await addLeague(db, await addPlayer(db, 'Host'), { format: 'duel', ...AUTO });
        const page = await visit(`/join/${l.join_code}`, await addPlayer(db, 'Cat'));
        await joinLeague(page);
        await page.getByLabel('Team name').fill('Cat Leaps');
        await page.getByRole('button', { name: 'Next →' }).click();
        await page.getByRole('radio', { name: /Host Team/ }).click();
        await shot(page, 'join-partner', info);
        await page.getByRole('button', { name: /^Ask / }).click();
        await expect(page.getByText(/We asked .* to be your partner/)).toBeVisible();
    });

    test('the host sets sides, then pairs, in League settings', async ({ visit, db }, info) => {
        const l = await addLeague(db, await addPlayer(db, 'Host'), AUTO);
        const teams = [l.host];
        for (const n of ['Ann', 'Bea', 'Cat']) teams.push(await addTeam(db, l, await addPlayer(db, n)));
        const page = await visit(`/leagues/${l.host.id}/info?settings=league`, l.host.player);
        const d = page.getByRole('dialog');
        await d.getByRole('tab', { name: 'Format' }).click();
        await d.getByRole('radio', { name: /^Versus/ }).click();
        await d.getByLabel('First side').fill('Sun');
        await d.getByLabel('Second side').fill('Moon');
        await d.getByRole('button', { name: 'Split at random' }).click();
        await expect(d.getByText('2 on Sun, 2 on Moon')).toBeVisible();
        await popupFits(d);
        await shot(page, 'd-settings-versus', info);
        await d.getByRole('button', { name: 'Save changes' }).click();
        await expect(page.getByText(/Versus: Sun against Moon\./)).toBeVisible();
        await shot(page, 'info', info);
        expect((await db.query("select group_no from league_members where league_id = $1", [l.id])).rows.map((r) => r.group_no).sort()).toEqual([1, 1, 2, 2]);

        await popupsClosed(page);
        await page.goto(`/fantasy/#/leagues/${l.host.id}/info?settings=league`);
        await page.reload();
        await d.getByRole('tab', { name: 'Format' }).click();
        await d.getByRole('radio', { name: /^Duel/ }).click();
        await d.getByRole('button', { name: new RegExp(teams[1].player.name) }).click();
        await d.getByRole('button', { name: new RegExp(teams[3].player.name) }).click();
        await expect(d.getByText('1 pair', { exact: true })).toBeVisible();
        await popupFits(d);
        await shot(page, 'd-settings-duel', info);
        await d.getByRole('button', { name: 'Save changes' }).click();
        await expect(page.getByText(/Duel: teams of two\./)).toBeVisible();
        expect(await group(db, teams[1].id)).toBe(await group(db, teams[3].id));
        expect(await group(db, teams[2].id)).toBe(null);
        await popupsClosed(page);
        await page.goto(`/fantasy/#/leagues/${l.host.id}/trades`);
        await page.getByRole('tab', { name: 'History' }).click();
        await expect(page.getByText(/changed the format from Versus to Duel/i)).toBeVisible();
    });
});

test.describe('during the season', () => {
    test.use({ moment: 'season' });

    async function played(db: Db, settings: object, groups: (number | null)[]) {
        const l = await addLeague(db, await addPlayer(db, 'Host'), settings);
        const teams = [l.host];
        for (let i = 1; i < groups.length; i++) teams.push(await addTeam(db, l, await addPlayer(db, ['Ann', 'Bea', 'Cat', 'Dee', 'Eve'][i - 1])));
        for (const [i, t] of teams.entries()) {
            const ids = [1, 2, 3, 4].map((n) => 10 * (i + 1) + n);
            await addGymnasts(db, t, ids);
            for (const w of [1, 2, 3]) for (const e of ['vault', 'bars', 'beam', 'floor']) await putUp(db, t, w, e, ids.slice(0, 1 + ((i + w) % 3)));
            if (groups[i]) await put(db, t.id, groups[i]!);
        }
        return { l, teams };
    }

    test('Versus: the sides on the Leaderboard and in Analytics', async ({ visit, db }, info) => {
        const { teams } = await played(db, SUN, [1, 2, 1, 2]);
        const page = await visit(`/leagues/${teams[1].id}/leaderboard`, teams[1].player);
        await expect(page.getByText('Your side', { exact: true })).toBeVisible();
        await expect(page.getByText('Weeks won')).toBeVisible();
        const totals = await page.locator('.gr-vs__total').allTextContents();
        await fitsAcross(page);
        await shot(page, 'board-versus', info);
        await page.getByRole('button', { name: 'Individual' }).click();
        await expect(page.locator(info.project.name === 'phone' ? '.lb-card' : '.lb-table tbody tr')).toHaveCount(4);
        await expect(page.getByText(/· Moon/).first()).toBeVisible();
        await shot(page, 'board-versus-individual', info);
        // A side's total is what its teams' totals add up to.
        const each = (await page.locator(info.project.name === 'phone' ? '.lb-card__total' : '.lb-table .lb-col-total.lb-num').allTextContents()).map(Number);
        expect(totals.map(Number).reduce((x, y) => x + y)).toBeCloseTo(each.reduce((x, y) => x + y), 2);

        await page.goto(`/fantasy/#/leagues/${teams[1].id}/leaderboard?week=1`);
        await expect(page.getByText('Week 1 is practice.')).toBeVisible();
        await shot(page, 'board-versus-practice', info);
        await page.goto(`/fantasy/#/leagues/${teams[1].id}/analytics`);
        await page.getByRole('button', { name: 'Your side' }).click();
        await expect(page.getByRole('heading', { name: 'Top gymnasts' })).toBeVisible();
        await expect(page.getByText(/Weeks 1 to/)).toHaveCount(0);
        await expect(page.locator('.an-tile__label')).toHaveText(['Season score', 'Weeks won']);
        await expect(page.locator('.an-contrib li')).toHaveCount(6);
        await fitsAcross(page);
        await shot(page, 'analytics-versus', info);
    });

    test('Duel: the pairs, and a team without a partner', async ({ visit, db }, info) => {
        const { l, teams } = await played(db, { format: 'duel' }, [1, 2, 1, 2, null]);
        const page = await visit(`/leagues/${teams[1].id}/leaderboard`, teams[1].player);
        await expect(page.locator('.gr-pair')).toHaveCount(2);
        await expect(page.getByText(`No partner: ${teams[4].name}.`)).toBeVisible();
        // Your pair is marked in the list, and the week is in the header, so nothing repeats them above it.
        await expect(page.locator('.gr-pair.is-you')).toHaveCount(1);
        await expect(page.locator('.lb-board')).toHaveCount(0);
        await fitsAcross(page);
        await shot(page, 'board-duel', info);
        await page.goto(`/fantasy/#/leagues/${teams[1].id}/analytics`);
        await page.getByRole('button', { name: 'Your pair' }).click();
        await expect(page.locator('.an-tile__label')).toHaveText(['Pair place', 'Pair total']);
        await expect(page.locator('.an-contrib li')).toHaveCount(6);
        await fitsAcross(page);
        await shot(page, 'analytics-duel', info);
        // The chart is the two partners' scores added up, next to the average pair.
        await expect(page.locator('.wlc__legend li')).toHaveText(['Your pair', 'Average pair']);
        await page.getByRole('button', { name: 'Show table' }).click();
        for (const [button, column] of [['Total', 'total'], ['Vault', 'vault_total']]) {
            await page.getByRole('button', { name: button, exact: true }).click();
            const { rows } = await db.query(
                `select sum(s.${column}) filter (where m.group_no = 2) as pair, sum(s.${column}) / 2 as average
                 from team_week_scores s join league_members m on m.id = s.league_member_id
                 where s.league_id = $1 and m.group_no is not null and s.week_number <= 3 group by s.week_number order by s.week_number`,
                [l.id]
            );
            const cells = (await page.locator('.wlc__table tbody td:not(:first-child)').allTextContents()).map(Number);
            expect(cells).toHaveLength(6);
            for (const [i, v] of rows.flatMap((r) => [Number(r.pair), Number(r.average)]).entries()) expect(cells[i]).toBeCloseTo(v, 2);
        }
        // Someone without a partner sees only their own numbers.
        const alone = await visit(`/leagues/${teams[4].id}/analytics`, teams[4].player);
        await expect(alone.getByRole('heading', { name: 'Analytics' })).toBeVisible();
        await expect(alone.getByRole('button', { name: 'Your pair' })).toHaveCount(0);

        const host = await visit(`/leagues/${l.host.id}/info?settings=league`, l.host.player);
        await host.getByRole('dialog').getByRole('tab', { name: 'Format' }).click();
        await expect(host.getByText(/Week 1 has locked, so the format can’t change/)).toBeVisible();
        await expect(host.getByRole('radio', { name: /^Solo/ })).toBeDisabled();
        await shot(host, 'd-settings-locked', info);
    });
});

const LONG = 'Supercalifragilisticexpialidoc';
/** Every width a phone, tablet or computer might have, and WCAG in dark and light. */
async function check(page: any, path: string, open?: string) {
    await page.goto(`/fantasy/#${path}`);
    await page.reload();
    if (open) await page.getByRole('button', { name: open }).click();
    const found = await problems(page, path);
    for (const width of [320, 768, 1024]) {
        await page.setViewportSize({ width, height: 800 });
        // Names what sticks out, to make a failure easy to find.
        const tooWide = () =>
            page.evaluate(() =>
                document.documentElement.scrollWidth <= window.innerWidth + 1 ? [] : [...document.querySelectorAll('main *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).map((e) => `${e.tagName}.${e.getAttribute('class')}`)
            );
        await expect.poll(tooWide, `${path} at ${width}`).toEqual([]);
    }
    expect(found).toEqual([]);
}
for (const format of ['versus', 'duel'] as const) {
    const settings = format === 'versus' ? { format, side_names: [LONG, `${LONG.slice(1)}X`] } : { format };
    test(`${format} pages fit and are accessible in the season`, async ({ visit, db }) => {
        const l = await addLeague(db, await addPlayer(db, 'Host'), settings);
        const mate = await addTeam(db, l, await addPlayer(db, 'Mate'), LONG);
        await addGymnasts(db, l.host, [11, 12]);
        for (const w of [1, 2, 3]) await putUp(db, l.host, w, 'beam', [11, 12]);
        await put(db, l.host.id, 1);
        await put(db, mate.id, format === 'versus' ? 2 : 1);
        const page = await visit('/home', l.host.player);
        await check(page, `/leagues/${l.host.id}/leaderboard`);
        await check(page, `/leagues/${l.host.id}/analytics`, format === 'versus' ? 'Your side' : 'Your pair');
        await check(page, `/leagues/${l.host.id}/info?settings=league`);
        await page.getByRole('dialog').getByRole('tab', { name: 'Format' }).click();
        await page.setViewportSize({ width: 320, height: 568 });
        await popupFits(page.getByRole('dialog'));
        expect(await problems(page, 'settings')).toEqual([]);
    });
    test.describe(() => {
        test.use({ moment: 'preseason' });
        test(`${format} pages fit and are accessible before the draft`, async ({ visit, db }) => {
            const l = await addLeague(db, await addPlayer(db, 'Host'), { ...settings, ...AUTO });
            await addTeam(db, l, await addPlayer(db, 'Mate'), LONG);
            await check(await visit('/home', l.host.player), `/leagues/${l.host.id}`);
        });
    });
}
