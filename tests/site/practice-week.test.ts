import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'season' });

async function league(db: any, settings = {}) {
    const l = await addLeague(db, await addPlayer(db, 'Host'), settings);
    const rival = await addTeam(db, l, await addPlayer(db, 'Rival'), 'Rival Team');
    await addGymnasts(db, l.host, [11, 12, 13, 14, 15]);
    await addGymnasts(db, rival, [21, 22, 23, 24, 25]);
    for (const week of [1, 2, 3]) {
        await putUp(db, l.host, week, 'vault', [11, 12, 13]);
        await putUp(db, rival, week, 'vault', week === 2 ? [21] : [21, 22]);
    }
    return { league: l, mine: l.host, rival };
}
const shot = (page: any, name: string, info: any) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}-${info.project.name}.png`, fullPage: true });

test('the host turns the practice week off, and every week counts', async ({ visit, db }, info) => {
    const { league: l, mine } = await league(db);
    const page = await visit(`/leagues/${mine.id}/leaderboard`, mine.player);
    await expect(page.getByText(/leave out Week 1 \(practice\)/)).toBeVisible();
    // Week 3 is still being played, so only one counting week has finished.
    await expect(page.getByText('Dropping starts when Week 3 ends.')).toBeVisible();
    await expect(page.getByText(/drops Week/)).toHaveCount(0);
    await fitsAcross(page);
    await shot(page, 'standings', info);

    await page.goto(`/fantasy/#/leagues/${mine.id}/leaderboard?week=1`);
    await expect(page.getByText('Week 1 is practice.')).toBeVisible();
    await shot(page, 'standings-week1', info);
    await page.goto(`/fantasy/#/leagues/${mine.id}/analytics`);
    await expect(page.getByText(/leaves out Week 1 \(practice\)/)).toBeVisible();
    await shot(page, 'analytics', info);

    await page.goto(`/fantasy/#/leagues/${mine.id}/info?settings=league`);
    await page.getByRole('dialog').getByText('Scoring', { exact: true }).click();
    const box = page.getByRole('checkbox', { name: /Week 1 is practice/ });
    await expect(box).toBeChecked();
    await box.uncheck();
    await expect(page.getByText(/changes everyone’s season total right away/)).toBeVisible();
    await shot(page, 'settings', info);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect.poll(async () => (await db.query('select practice_and_drop from leagues where id = $1', [l.id])).rows[0].practice_and_drop).toBe(false);
    await expect(page.getByText('Each team’s lowest week')).toHaveCount(0);

    const { rows } = await db.query('select sum(total)::numeric(8,3)::text as total from team_week_scores where league_member_id = $1', [mine.id]);
    await page.goto(`/fantasy/#/leagues/${mine.id}/leaderboard`);
    await expect(page.getByText(rows[0].total).first()).toBeVisible();

    await page.goto(`/fantasy/#/leagues/${mine.id}/trades`);
    await page.getByRole('tab', { name: 'History' }).click();
    await expect(page.getByText(/made every week count/)).toBeVisible();
});

test('League info and the FAQ explain it', async ({ visit, db }, info) => {
    const { rival } = await league(db);
    const page = await visit(`/leagues/${rival.id}/info`, rival.player);
    await expect(page.getByText('Practice. Scores show, but')).toBeVisible();
    await shot(page, 'info', info);
    await page.goto('/fantasy/#/faq');
    await page.getByText('Does every week count?').click();
    await expect(page.getByText('Your league’s first week is practice.')).toBeVisible();
    await shot(page, 'faq', info);
});
