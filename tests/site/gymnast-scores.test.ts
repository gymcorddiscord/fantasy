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
const showList = (page: Page) => page.getByRole('dialog').getByRole('tab', { name: 'List' }).click();
/** Changes the last column. */
const pickColumn = async (page: Page, from: string, to: string) => {
    await page.getByRole('dialog').getByRole('button', { name: from }).click();
    await page.getByRole('option', { name: to }).click();
};
/** Nothing in the pop-up is cut off or scrolls sideways. */
const fitsInPopUp = async (page: Page) => {
    await fitsAcross(page);
    expect(await page.getByRole('dialog').evaluate((d) => Math.max(...[d, ...d.querySelectorAll('.gsheet__table, .gds-dialog__body')].map((e) => e.scrollWidth - e.clientWidth)))).toBeLessThanOrEqual(1);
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
        await expect(sheet.getByRole('columnheader', { name: 'NQS' })).toBeVisible();
        await fitsInPopUp(page);
        await pickColumn(page, '9.9+ scores', 'Meets competed %');
        await expect(row(page, 'VT')).toContainText('33%');
        for (const [event, short] of [['bars', 'UB'], ['beam', 'BB'], ['floor', 'FX']]) {
            const n = numbers.find((x: any) => x.event === event);
            await expect(row(page, short)).toContainText([n.a, n.h].map((v) => v.toFixed(3)).join('') + '100%');
        }
        await fitsInPopUp(page);
        await showList(page);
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

test('the trend opens first, and shows what she scored at the meet you pick', async ({ visit, db }) => {
    const { rows } = await db.query(`select event, score::float, meet_date::text from scores where gymnast_id = 7 and season_year = 2027 order by meet_date`);
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    await page.getByRole('searchbox', { name: 'Search gymnasts or schools' }).fill(await nameOf(db, 7));
    await page.getByRole('button', { name: /^View performance detail/ }).first().click();
    const sheet = page.getByRole('dialog');
    const valuesOn = (date: string) => ['vault', 'bars', 'beam', 'floor'].map((e) => rows.find((r: any) => r.event === e && r.meet_date === date).score.toFixed(3));
    const dates = [...new Set(rows.map((r: any) => r.meet_date))] as string[];
    await expect(sheet.locator('.strend__values > div > span')).toHaveText(valuesOn(dates.at(-1)!));
    await expect(sheet.getByRole('button', { name: 'Later meet' })).toBeDisabled();
    await sheet.getByRole('button', { name: 'Earlier meet' }).click();
    await expect(sheet.locator('.strend__values > div > span')).toHaveText(valuesOn(dates.at(-2)!));
    await sheet.getByRole('slider', { name: 'Meet' }).press('ArrowRight');
    await expect(sheet.locator('.strend__values > div > span')).toHaveText(valuesOn(dates.at(-1)!));
    // A tap at the left end picks the first meet.
    await sheet.getByRole('slider', { name: 'Meet' }).click({ position: { x: 40, y: 30 } });
    await expect(sheet.locator('.strend__values > div > span')).toHaveText(valuesOn(dates[0]));
    await fitsInPopUp(page);
});

test('Gymnast stats has last season one tap away, and her place on her team', async ({ visit, db }) => {
    const page = await visit('/gymnasts', await addPlayer(db, 'Member'));
    await page.getByRole('searchbox', { name: 'Search gymnasts or schools' }).fill(await nameOf(db, 7));
    await page.getByRole('button', { name: /^View performance detail/ }).first().click();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('button', { name: '2027 season' }).click();
    await expect(sheet.getByRole('option')).toHaveText(['2026 season', '2027 season']);
    expect((await sheet.getByRole('listbox', { name: 'Season' }).boundingBox())!.x).toBeGreaterThanOrEqual((await sheet.locator('.gsheet').boundingBox())!.x - 1);
    await sheet.getByRole('option', { name: '2026 season' }).click();
    await expect(sheet.getByRole('heading', { name: '2026 season' })).toBeVisible();
    await showList(page);
    await expect(sheet.locator('.gsheet__table--scores tbody tr')).toHaveCount(6);
    const { rows } = await db.query(`
        select place::int, of::int from (
            select gymnast_id, rank() over (order by average_score desc) place, count(*) over () of
            from gymnast_event_season_metrics m join gymnasts g on g.id = m.gymnast_id
            where m.event = 'vault' and m.season_year = 2026 and g.active and g.ncaa_team_id = (select ncaa_team_id from gymnasts where id = 7)) t
        where gymnast_id = 7`);
    await pickColumn(page, '9.9+ scores', 'Rank on team');
    await expect(row(page, 'VT')).toContainText(new RegExp(`${rows[0].place}(st|nd|rd|th) of ${rows[0].of}`));
    await fitsInPopUp(page);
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
            await expect(sheet.getByRole('heading', { name: '2026 season' })).toBeVisible();
            // 2027 is on its way. Escape closes the list, not the pop-up.
            await sheet.getByRole('button', { name: '2026 season' }).click();
            await expect(sheet.getByRole('option', { name: /2027 season.*Coming soon/ })).toBeDisabled();
            await fitsInPopUp(page);
            await page.keyboard.press('Escape');
            await expect(sheet.getByRole('option')).toHaveCount(0);
            await expect(sheet).toBeVisible();
            await pickColumn(page, '9.9+ scores', 'Meets competed %');
            await expect(row(page, 'VT')).toContainText('100%');
            await fitsInPopUp(page);
            await page.keyboard.press('Escape');
            await page.getByRole('button', { name: await nameOf(db, none), exact: true }).click();
            await expect(sheet.getByText('We don\'t have any scores for her from 2026 or 2027.')).toBeVisible();
            // With club scores she has a season to look at, and 2027 is still on its way.
            await db.query(`insert into gymnast_club_highs (gymnast_id, level, vault, source_url) values ($1, '10', 9.8, 'https://example.com')`, [none]);
            const again = await visit(`/leagues/${made.host.id}`, made.host.player);
            await again.getByRole('button', { name: await nameOf(db, none), exact: true }).click();
            const hers = again.getByRole('dialog');
            await hers.getByRole('button', { name: 'Club highs, Level 10' }).click();
            await expect(hers.getByRole('option')).toHaveText(['Club highs, Level 10', '2027 seasonComing soon']);
            await fitsInPopUp(again);
        } finally {
            await db.query('delete from gymnast_club_highs where gymnast_id = $1', [none]);
            for (const s of removed) await db.query(`insert into scores (gymnast_id, event, season_year, week_number, score, meet_date, meet_name, location) values ($1,$2,$3,$4,$5,$6,$7,$8)`, [s.gymnast_id, s.event, s.season_year, s.week_number, s.score, s.meet_date, s.meet_name, s.location]);
        }
    });
});

/** Takes her scores away and gives her a 2025 season instead. Returns what puts it back. */
const satOut2026 = async (db: any, id: number, keep2027: boolean) => {
    const { rows: removed } = await db.query(`delete from scores where gymnast_id = $1 ${keep2027 ? 'and season_year = 2026' : ''} returning *`, [id]);
    await db.query(`insert into gymnast_earlier_seasons values ($1, 2025, 'Another School', 4, '{"vault": 9.765}', $2)`, [id, JSON.stringify([
        { date: '2025-03-22', meet: 'Big Ten Championships', scores: { vault: 9.9, beam: 9.7 } },
        { date: '2025-02-14', meet: '@ Utah', scores: { vault: 9.8 } },
        { date: '2025-01-10', meet: 'vs LSU', scores: { vault: 9.7 } }
    ])]);
    return async () => {
        await db.query('delete from gymnast_earlier_seasons where gymnast_id = $1', [id]);
        for (const s of removed) await db.query(`insert into scores (gymnast_id, event, season_year, week_number, score, meet_date, meet_name, location) values ($1,$2,$3,$4,$5,$6,$7,$8)`, [s.gymnast_id, s.event, s.season_year, s.week_number, s.score, s.meet_date, s.meet_name, s.location]);
    };
};

test('someone who sat out 2026 keeps 2025 one tap away once she competes again', async ({ visit, db, isMobile }) => {
    const id = isMobile ? 291 : 292;
    const undo = await satOut2026(db, id, true);
    try {
        const made = await league(db, [id]);
        const page = await visit(`/leagues/${made.host.id}/lineups`, made.host.player);
        await page.getByRole('button', { name: await nameOf(db, id) }).first().click();
        const sheet = page.getByRole('dialog');
        await expect(sheet.getByRole('heading', { name: '2027 season' })).toBeVisible();
        await expect(sheet.getByText(/These scores are from/)).toHaveCount(0);
        await sheet.getByRole('button', { name: '2027 season' }).click();
        await expect(sheet.getByRole('option')).toHaveText(['2025 season', '2026 seasonDidn\'t compete', '2027 season']);
        await sheet.getByRole('option', { name: '2025 season' }).click();
        await expect(sheet.getByText('Didn\'t compete in 2026. These scores are from 2025, at Another School.')).toBeVisible();
        await fitsInPopUp(page);
    } finally {
        await undo();
    }
});

test.describe('before the season, for someone who sat out 2026', () => {
    test.use({ moment: 'preseason' });

    test('the pop-up shows 2025 and says so', async ({ visit, db, isMobile }) => {
        const id = isMobile ? 293 : 294;
        const undo = await satOut2026(db, id, false);
        try {
            const made = await league(db, [id]);
            const page = await visit(`/leagues/${made.host.id}`, made.host.player);
            await page.getByRole('button', { name: await nameOf(db, id), exact: true }).click();
            const sheet = page.getByRole('dialog');
            await expect(sheet.getByRole('heading', { name: '2025 season' })).toBeVisible();
            await expect(sheet.getByText('Didn\'t compete in 2026. These scores are from 2025, at Another School.')).toBeVisible();
            await expect(row(page, 'VT')).toContainText('9.7659.8009.9001');
            await expect(row(page, 'BB')).toContainText('—9.7009.700');
            await fitsInPopUp(page);
            // Her team's 2025 averages aren't here, so there's no rank to pick.
            await sheet.getByRole('button', { name: '9.9+ scores' }).click();
            await expect(page.getByRole('option')).toHaveText(['9.9+ scores', '9.95+ scores', 'Meets competed %']);
            await page.getByRole('option', { name: 'Meets competed %' }).click();
            await expect(row(page, 'VT')).toContainText('75%');
            await showList(page);
            await expect(sheet.locator('.gsheet__table--scores tbody tr')).toHaveCount(3);
            await sheet.getByRole('button', { name: '2025 season' }).click();
            await expect(sheet.getByRole('option', { name: /2026 season.*Didn't compete/ })).toBeDisabled();
            await expect(sheet.getByRole('option')).toHaveText(['2025 season', '2026 seasonDidn\'t compete', '2027 seasonComing soon']);
            await fitsInPopUp(page);
        } finally {
            await undo();
        }
    });
});

/** The icon shows this when someone points at it or taps it, all on the screen. */
const readsOut = async (page: Page, text: string, isMobile: boolean, shows = text) => {
    const icon = page.getByRole('dialog').getByRole('button', { name: text, exact: true });
    await (isMobile ? icon.tap() : icon.hover());
    const tip = page.getByRole('tooltip');
    await expect(tip).toHaveText(shows);
    const box = (await tip.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
};

test('shows every school she transferred from and when, and nothing if she never did', async ({ visit, db, isMobile }) => {
    // 154 has two transfers in transfers.json, 155 has none.
    const page = await visit('/gymnasts', await addPlayer(db, 'Pat'));
    const search = page.getByRole('searchbox', { name: 'Search gymnasts or schools' });
    const sheet = page.getByRole('dialog');
    await search.fill(await nameOf(db, 154));
    await page.getByRole('button', { name: /^View performance detail/ }).first().click();
    const says = ['Transferred from UCLA for 2027 season', 'Transferred from Alabama for 2026 season'];
    // The schools show as logos.
    const shows = 'Transferred from  for 2027 seasonTransferred from  for 2026 season';
    await expect(sheet.locator('.gsheet__facts button')).toHaveCount(1);
    // The pop-up grows when her scores load, which moves the icons.
    await expect(sheet.locator('.gsheet__table').first()).toBeVisible();
    await readsOut(page, says.join('. '), isMobile, shows);
    // With the keyboard too.
    if (!isMobile) {
        await page.mouse.move(0, 0);
        await sheet.getByRole('button', { name: 'Close' }).focus();
        await page.keyboard.press('Tab');
        await expect(page.getByRole('tooltip')).toHaveText(shows);
        await expect(page.getByRole('tooltip').locator('img')).toHaveCount(2);
    }
    // Escape closes what's open on top first, then the pop-up.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await expect(sheet).toBeVisible();
    // Every month under the trend fits, the last one too.
    const plot = (await sheet.locator('.strend__plot').boundingBox())!;
    for (const month of await sheet.locator('.strend__plot svg > text').all()) {
        const box = (await month.boundingBox())!;
        expect(box.x + box.width).toBeLessThanOrEqual(plot.x + plot.width + 0.5);
    }
    await fitsInPopUp(page);
    await page.keyboard.press('Escape');
    await search.fill(await nameOf(db, 155));
    await page.getByRole('button', { name: /^View performance detail/ }).first().click();
    await expect(sheet.locator('.gsheet__table').first()).toBeVisible();
    await expect(sheet.locator('.gsheet__facts')).toHaveCount(0);
});

test('shows a member where she is from, elite and her major', async ({ visit, db, isMobile }) => {
    const id = isMobile ? 287 : 288;
    await db.query(`insert into gymnast_facts (gymnast_id, home_country, elite, major) values ($1, 'Canada (British Columbia)', true, 'Made-up studies of balance beams, chalk dust management for very sleepy cats')`, [id]);
    const made = await league(db, [id]);
    const page = await visit(`/leagues/${made.host.id}/lineups`, made.host.player);
    await page.getByRole('button', { name: await nameOf(db, id) }).first().click();
    // The pop-up grows when her scores load, which moves the icons.
    await expect(page.getByRole('dialog').locator('.gsheet__table').first()).toBeVisible();
    for (const text of ['Home country: Canada (British Columbia)', 'Has competed elite', 'Major: Made-up studies of balance beams, chalk dust management for very sleepy cats']) await readsOut(page, text, isMobile);
    // Canada's outline, not the map pin that stands in when there's no shape.
    await expect(page.getByRole('button', { name: /^Home country/ }).locator('svg[stroke]')).toBeVisible();
    await fitsInPopUp(page);
});
