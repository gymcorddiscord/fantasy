import { addGymnasts, addLeague, addPlayer, roster } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'preseason' });

test('your roster shows school logos, scores and what the team could score', async ({ visit, db, isMobile }) => {
    const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'previously_drafted', roster_size: 6, up_count: 3, count_score: 2 });
    // Averages go down with the number: 11 is 9.920, 13 is 9.914, 12 is 9.917.
    await addGymnasts(db, league.host, [13, 11, 12]);
    const page = await visit(`/leagues/${league.host.id}`, league.host.player);
    await expect(page.getByRole('heading', { name: '3 of 6 gymnasts' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add gymnasts' })).toBeVisible();

    const rows = page.locator('.dls__list > li');
    const { rows: people } = await db.query(`select g.id, first_name || ' ' || last_name as name, short_name as school from gymnasts g join ncaa_teams t on t.id = ncaa_team_id where g.id in (11, 12, 13)`);
    const of = (id: number) => people.find((p: { id: string }) => Number(p.id) === id);
    await expect(rows.nth(0)).toContainText(of(13).name);
    await expect(rows.nth(0).locator('.school-logo')).toBeVisible();
    // The logo says which school, so its name isn't written out. Screen readers still hear it.
    await expect(rows.nth(0).locator('.school-logo')).toHaveAccessibleName(of(13).school);
    await expect(rows.nth(0)).not.toContainText(of(13).school);
    const potential = page.getByRole('button', { name: /^Scoring potential \d+\.\d\d$/ });
    // The X is really drawn: an icon missing from the design system comes out empty.
    expect(await rows.nth(0).locator('.dl-remove svg').evaluate((svg: SVGSVGElement) => svg.getBBox().width)).toBeGreaterThan(50);
    // The league drafted itself, so there's no order to set.
    await expect(page.locator('.dls__grip')).toHaveCount(0);
    // Every score sits under its heading.
    const ends = (selector: string) => page.locator(selector).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().right)));
    expect(await ends('.dls__list > li:first-child .tr-g__evs > *')).toEqual(await ends('.ev-heads button'));
    // Closed at first where it sits above the roster, open beside it.
    await expect(potential).toHaveAttribute('aria-expanded', String(!isMobile));
    if (isMobile) await potential.click();
    await expect(page.getByRole('list', { name: 'Scoring potential by event' })).toBeVisible();
    await fitsAcross(page);

    await page.getByRole('button', { name: 'BB, sort by beam' }).click();
    await expect(rows.nth(0)).toContainText(of(11).name);
    await page.getByRole('button', { name: 'Clear sort' }).click();
    await expect(rows.nth(0)).toContainText(of(13).name);

    await page.getByRole('button', { name: of(13).name, exact: true }).click();
    await expect(page.getByRole('dialog', { name: of(13).name })).toBeVisible();
    await page.keyboard.press('Escape');

    // Share shows a picture of the team first.
    await page.getByRole('button', { name: 'Share team stats' }).click();
    const share = page.getByRole('dialog', { name: 'Share team stats' });
    await expect(share.getByRole('img', { name: /^Host Team: scoring potential by average [\d.]+/ })).toBeVisible();
    const saved = page.waitForEvent('download');
    await share.getByRole('button', { name: 'Download' }).click();
    expect((await saved).suggestedFilename()).toBe('host-team-roster.png');
    await expect(share.getByText('Saved to your downloads.')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(share).toHaveCount(0);

    // The search icon finds someone by name or school.
    await page.getByRole('button', { name: 'Search your gymnasts' }).click();
    const search = page.getByPlaceholder('Search your gymnasts');
    await expect(search).toBeFocused();
    await search.fill(of(12).school);
    await expect(rows).toHaveCount(1);
    await expect(rows.nth(0)).toContainText(of(12).name);
    await search.fill('zzzz');
    await expect(page.getByText('No gymnasts match.')).toBeVisible();
    await search.press('Escape');
    await expect(search).toHaveCount(0);
    await expect(rows).toHaveCount(3);

    // The X asks first, and nothing happens on Cancel.
    const ask = page.getByRole('dialog', { name: 'Remove gymnast' });
    await page.getByRole('button', { name: `Remove ${of(11).name}` }).click();
    await expect(ask).toContainText(`Are you sure you want to remove ${of(11).name} from your league?`);
    await ask.getByRole('button', { name: 'Cancel' }).click();
    await expect(ask).toHaveCount(0);
    await expect(rows).toHaveCount(3);
    expect(await roster(db, league.host)).toEqual([13, 11, 12]);

    // Removing can be undone, and she goes back to her own spot.
    await page.getByRole('button', { name: `Remove ${of(11).name}` }).click();
    await ask.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(rows).toHaveCount(2);
    await expect.poll(() => roster(db, league.host)).toEqual([13, 12]);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(rows).toHaveCount(3);
    await expect.poll(() => roster(db, league.host)).toEqual([13, 11, 12]);
});

for (const style of ['autodraft', 'live']) {
    test(`the X doesn't ask first in ${style === 'live' ? 'a live draft' : 'an autodraft'} league`, async ({ visit, db }) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: style, autodraft_start_at: '2027-01-05T01:00:00Z' });
        await db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) values ($1, 11, 1), ($1, 12, 2)', [league.host.id]);
        const page = await visit(`/leagues/${league.host.id}`, league.host.player);
        const remove = page.getByRole('button', { name: /^Remove [A-Z]/ });
        await expect(remove).toHaveCount(2);
        await remove.first().click();
        await expect(remove).toHaveCount(1);
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
    });
}
