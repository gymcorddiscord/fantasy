import { addPlayer } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

test.describe.configure({ mode: 'serial' });

test('members see who is injured, search, and report one that’s out of date', async ({ visit, db }) => {
    // Gymnasts of its own: the other tests share the rest, and an injury moves someone down their lists.
    const hurt = async (status: string, note: string, changed: string) => {
        const last = `Hurt${Math.random().toString(36).slice(2, 8)}`;
        const { rows: [row] } = await db.query(
            `insert into gymnasts (ncaa_team_id, first_name, last_name, class_year, injury_status, injury_note, injury_changed_at)
             values ((select min(id) from ncaa_teams), 'Ivy', $1, 'SR', $2, $3, $4) returning id`, [last, status, note, changed]);
        return { id: row.id, name: `Ivy ${last}` };
    };
    const g = await hurt('long_term', 'Torn right ACL, LCL, and partial meniscus tear', '2025-12-20T17:00:00Z');
    const h = await hurt('short_term', 'Left foot boot (timeline unknown)', '2026-12-30T17:00:00Z');
    const fan = await addPlayer(db, 'Fan');
    const page = await visit('/injuries', fan);
    const long = page.getByRole('region', { name: 'Long term', exact: true });
    await expect(long.getByRole('listitem').filter({ hasText: g.name })).toContainText('Torn right ACL, LCL, and partial meniscus tearDec 20, 2025');
    const other = page.getByRole('region', { name: 'Short term or unknown' });
    await expect(other.getByRole('listitem').filter({ hasText: h.name })).toContainText('Left foot boot');
    await expect(page.getByRole('main')).not.toContainText('timeline unknown');
    await fitsAcross(page);

    await page.getByRole('tab', { name: 'Long', exact: true }).click();
    await expect(other).toHaveCount(0);
    await page.getByRole('searchbox').fill(g.name);
    await expect(page.getByRole('listitem').filter({ has: page.getByRole('button', { name: /^Report/ }) })).toHaveCount(1);

    await page.getByRole('button', { name: `Report ${g.name}’s injury` }).click();
    const box = page.getByRole('dialog');
    await box.getByRole('tab', { name: 'Not accurate' }).click();
    await box.getByRole('textbox').fill('It was her left knee');
    await box.getByRole('button', { name: 'Send report' }).click();
    await expect(page.getByText('Thanks, report sent')).toBeVisible();
    const { rows } = await db.query(`select message from feedback where page_path = '/injuries' and user_id = $1`, [fan.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0].message).toMatch(/^Injury report: .* not accurate\. Listed as long term, Torn right ACL, LCL, and partial meniscus tear\.\nIt was her left knee$/);
    // A report changes nothing by itself.
    expect((await db.query('select injury_status from gymnasts where id = $1', [g.id])).rows[0].injury_status).toBe('long_term');
    await db.query('update gymnasts set active = false where id = any($1)', [[g.id, h.id]]);
});

test('logged out, it asks for a login and comes back to the page', async ({ visit, db }) => {
    const out = await visit('/injuries');
    await expect(out.getByRole('heading', { name: 'Log in to see injuries' })).toBeVisible();
    const page = await visit('/credits', await addPlayer(db, 'New'));
    await page.evaluate(() => localStorage.setItem('gymcord_pending_stats', '/injuries'));
    await page.goto('/fantasy/');
    await expect(page).toHaveURL(/#\/injuries$/);
});

test('the home page’s news file is there, and says only what the live site has', async ({ request }) => {
    const news = await (await request.get('/fantasy/news.json')).json();
    expect(news.items).toHaveLength(3);
    for (const item of news.items) expect(Object.keys(item)).toEqual(['title', 'text']);
});
