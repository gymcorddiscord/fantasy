import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'season' });
const shot = (page: any, name: string, info: any) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-${name}.png` });

// It's Week 4 here. In Week 3 the host left bars, beam and floor empty, and the partner set nothing.
async function league(db: any, settings = {}) {
    const l = await addLeague(db, await addPlayer(db, 'Host'), { format: 'duel', max_teams: 4, ...settings });
    const partner = await addTeam(db, l, await addPlayer(db, 'Partner'), 'Stick Queenpins');
    await addGymnasts(db, l.host, [11, 12, 13, 14, 15]);
    await addGymnasts(db, partner, [21, 22, 23, 24, 25]);
    await db.query(`update league_members set joined_at = '2026-12-28' where league_id = $1`, [l.id]);
    await db.query(`update roster_gymnasts set created_at = '2026-12-28' where league_id = $1`, [l.id]);
    await putUp(db, l.host, 3, 'vault', [11]);
    await db.query('select fill_missed_lineups($1, 2027, 3)', [l.id]);
    return { l, host: l.host, partner };
}

test('Lineups says when the site filled one in', async ({ visit, db }, info) => {
    const { host, partner } = await league(db);
    const page = await visit(`/leagues/${partner.id}/lineups/3`, partner.player);
    await expect(page.getByText('The site picked this lineup because none was set before the week locked.')).toBeVisible();
    await fitsAcross(page);
    await shot(page, 'filled-own', info);
    await page.goto(`/fantasy/#/leagues/${partner.id}/lineups/3?team=${host.id}`);
    await expect(page.getByText('The site picked the gymnasts on bars, beam and floor because nobody was up there when the week locked.')).toBeVisible();
    await fitsAcross(page);
    await shot(page, 'filled-partner', info);
    // An open week has nothing to say about it.
    await page.goto(`/fantasy/#/leagues/${partner.id}/lineups`);
    await expect(page.getByRole('checkbox', { name: /vault/i }).first()).toBeVisible();
    await expect(page.getByText(/the site picked/)).toHaveCount(0);
});

test('League info explains it, and there’s no switch for removing teams', async ({ visit, db }, info) => {
    const { host } = await league(db);
    const page = await visit(`/leagues/${host.id}/info`, host.player);
    const rule = page.getByText(/If you leave an event empty when the week locks/);
    await expect(rule).toContainText('No team is removed for missing lineups.');
    await expect(page.getByText(/3 weeks in a row is removed/)).toHaveCount(0);
    await expect(page.getByText(/A week with no lineup is a 0/)).toHaveCount(0);
    await rule.scrollIntoViewIfNeeded();
    await fitsAcross(page);
    await shot(page, 'league-info', info);
    await page.goto(`/fantasy/#/leagues/${host.id}/info?settings=league`);
    await page.getByRole('dialog').getByText('Trades', { exact: true }).click();
    await expect(page.getByLabel('House rules (optional, shown on League info)')).toBeVisible();
    await expect(page.getByRole('checkbox', { name: /Remove a team with no lineup/ })).toHaveCount(0);
});
