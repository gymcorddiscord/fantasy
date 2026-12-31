import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'preseason' });

const LONG = 'The Very Long Uneven Bars Appreciation League';
// Name, theme, whether it has a channel and a sheet, and whether the host is looking.
const LEAGUES = [
    { shot: 'member', name: 'Themed Quickly Slow Wheelie', theme: 'Each round is a different theme', channel: true, sheet: false, host: false },
    { shot: 'host', name: 'Themed Quickly Slow Wheelie', theme: 'Each round is a different theme', channel: true, sheet: true, host: true },
    { shot: 'short', name: 'Floor Party', theme: null, channel: false, sheet: false, host: false },
    { shot: 'long', name: LONG, theme: 'Only gymnasts from schools with an animal mascot, and no two from the same conference', channel: true, sheet: true, host: false }
];

for (const { shot, name, theme, channel, sheet, host } of LEAGUES) {
    test(`the top of League info lines up: ${shot}`, async ({ visit, db }, info) => {
        const league: any = await addLeague(db, await addPlayer(db, 'kallaxmalmbilly'), { name, theme_text: theme, draft_style: 'live', draft_order: 'snake', league_icon: 'star' });
        await db.query(`update league_members set team_color_1 = '#00205b', team_color_2 = '#8b5cf6' where id = $1`, [league.host.id]);
        const guest = await addTeam(db, league, await addPlayer(db, 'Guest'));
        for (const n of ['Bo', 'Cy', 'Di', 'Ed', 'Flo', 'Gia']) await addTeam(db, league, await addPlayer(db, n));
        if (channel || sheet) await db.query(`insert into league_discord (league_id, guild_id, channel_id, draft_link) values ($1, '9', $2, $3)`, [league.id, channel ? '3' : null, sheet ? 'https://docs.google.com/spreadsheets/d/abc' : null]);
        await db.query('update profiles set display_name = $1 where id = $2', ['kallaxmalmbilly', league.host.player.id]);
        const me = host ? league.host : guest;
        const page = await visit(`/leagues/${me.id}/info`, me.player);
        const title = page.getByRole('heading', { level: 1, name });
        await expect(title).toBeVisible();
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-${shot}.png` });
        await fitsAcross(page);

        // The icon starts level with the name, however many lines there are.
        const badge = (await page.locator('.li-badge').boundingBox())!;
        const text = (await title.boundingBox())!;
        expect(Math.abs(badge.y - text.y)).toBeLessThanOrEqual(4);

        // Each fact is its own piece, so a line can't start with a dot.
        await expect(page.locator('.li-meta > .dotted > span')).toHaveText([/^8 teams$/, /^Hosted by kallaxmalmbilly/, ...(theme ? [theme] : [])]);

        // The links look like buttons and start at the same edge as everything else.
        const links = page.locator('.li-discord a');
        await expect(links).toHaveCount(Number(channel) + Number(sheet));
        for (const link of await links.all()) {
            await expect(link).toHaveClass(/gds-button--secondary/);
            expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
        }
        if (host && info.project.name === 'phone') {
            const [edit, first, second] = await Promise.all([page.locator('.li-head .gds-button'), links.nth(0), links.nth(1)].map(async (at) => (await at.boundingBox())!));
            expect([first.y - edit.y - edit.height, second.y - first.y - first.height].map(Math.round)).toEqual([8, 8]);
        }
        if (channel || sheet) {
            expect(Math.abs((await links.first().boundingBox())!.x - (await page.locator('.li-numbers').boundingBox())!.x)).toBeLessThanOrEqual(1);
            expect(await problems(page, `League info: ${shot}`)).toEqual([]);
        }
    });
}
