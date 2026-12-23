import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

const league = async (db: any, ids: number[]) => {
    const made = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'previously_drafted', roster_size: 6 });
    await addGymnasts(db, made.host, ids);
    return made;
};
const nameOf = async (db: any, id: number) => (await db.query(`select first_name || ' ' || last_name as name from gymnasts where id = $1`, [id])).rows[0].name;
const row = (page: Page, event: string) => page.getByRole('dialog').getByRole('row').filter({ has: page.getByRole('rowheader', { name: event, exact: true }) });
/** Nothing in the pop-up is cut off or scrolls sideways. */
const fitsInPopUp = async (page: Page) => {
    await fitsAcross(page);
    expect(await page.getByRole('dialog').evaluate((d) => Math.max(...[d, ...d.querySelectorAll('.gsheet__table-wrap, .gds-dialog__body')].map((e) => e.scrollWidth - e.clientWidth)))).toBeLessThanOrEqual(1);
};

test('stats list every score this season, and how many of the school’s meets each average rests on', async ({ visit, db, isMobile }) => {
    const id = isMobile ? 281 : 282;
    // Three meets so far. She missed vault at the first two.
    const { rows: removed } = await db.query(`delete from scores where gymnast_id = $1 and season_year = 2027 and event = 'vault' and week_number < 3 returning *`, [id]);
    try {
        const made = await league(db, [id]);
        const { rows: numbers } = await db.query(`select event, average_score::float a, median_score::float m, high_score::float h, most_recent_score::float l from gymnast_event_season_metrics where gymnast_id = $1 and season_year = 2027`, [id]);
        const page = await visit(`/leagues/${made.host.id}/lineups`, made.host.player);
        await page.getByRole('button', { name: await nameOf(db, id) }).first().click();
        const sheet = page.getByRole('dialog');
        await expect(sheet.getByRole('heading', { name: '2027 season' })).toBeVisible();
        await expect(sheet.getByRole('heading', { name: 'Every 2027 score' })).toBeVisible();
        await expect(row(page, 'VT')).toContainText('1 of 3');
        for (const [event, short] of [['bars', 'UB'], ['beam', 'BB'], ['floor', 'FX']]) {
            const n = numbers.find((x: any) => x.event === event);
            await expect(row(page, short)).toContainText([n.a, n.m, n.h, n.l].map((v) => v.toFixed(3)).join(''));
            await expect(row(page, short).getByText('3 of 3')).toBeVisible();
        }
        const meets = sheet.locator('.gsheet__table--scores tbody tr');
        await expect(meets).toHaveCount(3);
        await expect(meets.nth(0)).toContainText('Sat, Jan 23');
        await expect(meets.nth(0)).toContainText('Meet 3');
        await expect(meets.nth(2)).toContainText('Sat, Jan 9');
        await expect(meets.nth(2).getByRole('cell').first()).toHaveText('—');
        await fitsInPopUp(page);
    } finally {
        for (const s of removed) await db.query(`insert into scores (gymnast_id, event, season_year, week_number, score, meet_date, meet_name, location) values ($1,$2,$3,$4,$5,$6,$7,$8)`, [s.gymnast_id, s.event, s.season_year, s.week_number, s.score, s.meet_date, s.meet_name, s.location]);
    }
});

test('Gymnast stats lists last season’s scores too', async ({ visit, db }) => {
    const page = await visit('/public/gymnasts');
    await page.getByRole('searchbox', { name: 'Search gymnasts or schools' }).fill(await nameOf(db, 7));
    await page.getByRole('button', { name: /^View performance detail/ }).first().click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('heading', { name: 'Every 2026 score' })).toBeVisible();
    await expect(sheet.locator('.gsheet__table--scores tbody tr')).toHaveCount(6);
    await expect(sheet.getByText('6 of 6 meets')).toHaveCount(4);
    await fitsAcross(page);
});

test.describe('before the season', () => {
    test.use({ moment: 'preseason' });

    test('stats show last season, labeled, and say when there are no scores', async ({ visit, db, isMobile }) => {
        const [scored, none] = isMobile ? [283, 285] : [284, 286];
        const { rows: removed } = await db.query('delete from scores where gymnast_id = $1 returning *', [none]);
        try {
            const made = await league(db, [scored, none]);
            const page = await visit(`/leagues/${made.host.id}`, made.host.player);
            await page.getByRole('button', { name: await nameOf(db, scored), exact: true }).click();
            const sheet = page.getByRole('dialog');
            await expect(sheet.getByRole('heading', { name: 'Last season (2026)' })).toBeVisible();
            await expect(sheet.getByRole('heading', { name: 'Every 2026 score' })).toBeVisible();
            await expect(row(page, 'VT')).toContainText('6 of 6');
            await fitsInPopUp(page);
            await page.keyboard.press('Escape');
            await page.getByRole('button', { name: await nameOf(db, none), exact: true }).click();
            await expect(sheet.getByText('We don\'t have any scores for her from 2026 or 2027.')).toBeVisible();
        } finally {
            for (const s of removed) await db.query(`insert into scores (gymnast_id, event, season_year, week_number, score, meet_date, meet_name, location) values ($1,$2,$3,$4,$5,$6,$7,$8)`, [s.gymnast_id, s.event, s.season_year, s.week_number, s.score, s.meet_date, s.meet_name, s.location]);
        }
    });
});
