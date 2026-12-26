import fs from 'node:fs';
import type { Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'preseason' });

const from = async (db: any, seconds: number) => new Date(Number((await db.query('select extract(epoch from now()) * 1000 as t')).rows[0].t) + seconds * 1000).toISOString();
const shot = async (page: Page, name: string) => void (process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-${name}.png` })));
const DAYS = 2 * 86400 + 5 * 3600;
const LEAGUE = { name: 'Tuesday Tumblers', draft_order: 'snake', random_draft_order: true, max_teams: 8, roster_size: 20 };
const more = (page: Page) => page.getByRole('button', { name: 'More', exact: true });
const add = (page: Page) => page.getByRole('menuitem', { name: 'Add draft to calendar' });
/** The start and end in a calendar file, in ms. */
const times = (ics: string) => ['DTSTART', 'DTEND'].map((k) => Date.parse(ics.match(new RegExp(`${k}:(.*)`))![1].trim().replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, '$1-$2-$3T$4:$5:$6Z')));

for (const kind of ['live', 'autodraft'])
    test(`add a draft to a calendar from the More menu: ${kind}`, async ({ visit, db }, info) => {
        const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LEAGUE, draft_style: kind, autodraft_start_at: await from(db, DAYS) });
        const jo = await addTeam(db, league, await addPlayer(db, 'Jo'));
        for (const [who, team] of [['host', league.host], ['player', jo]] as const) {
            const page = await visit(`/leagues/${team.id}`, team.player);
            await more(page).click();
            await expect(add(page)).toBeVisible();
            await page.waitForTimeout(300);
            await shot(page, `${kind}-${who}-menu`);
            await add(page).click();
            const google = page.locator('a').filter({ hasText: 'Google Calendar' });
            const href = (await google.getAttribute('href'))!;
            expect(href).toMatch(info.project.name === 'phone' ? /^intent:/ : /^https:\/\/calendar\.google\.com\//);
            expect(href).not.toContain(league.join_code);
            await fitsAcross(page);
            expect(await problems(page, `Add draft to calendar, ${kind}`)).toEqual([]);
            await page.waitForTimeout(300);
            await shot(page, `${kind}-${who}-open`);
            // The host moves the draft while this page is open. The entry gets the new time.
            const at = await from(db, DAYS + 86400);
            await db.query('update leagues set autodraft_start_at = $2 where id = $1', [league.id, at]);
            await add(page).click();
            await expect(google).toHaveCount(0);
            await add(page).click();
            const saving = page.waitForEvent('download');
            await page.getByRole('menuitem', { name: 'Apple or Outlook' }).click();
            const file = await saving;
            expect(file.suggestedFilename()).toBe('draft.ics');
            const ics = fs.readFileSync((await file.path())!, 'utf8');
            expect(ics).toContain(`SUMMARY:${kind === 'live' ? 'Live draft' : 'Autodraft'}: Tuesday Tumblers`);
            expect(ics).not.toContain(league.join_code);
            const [start, end] = times(ics);
            expect(Math.abs(start - Date.parse(at))).toBeLessThan(1000);
            // 8 teams, 20 gymnasts, 60 seconds: half of it is 80 minutes, so 90.
            expect((end - start) / 60_000).toBe(kind === 'live' ? 90 : 15);
            await expect(page.getByText('Calendar file saved. Open it to add the draft.')).toBeVisible();
            await expect(add(page)).toHaveCount(0);
        }
        // Looking at the menu from another page doesn't count as being here for the draft.
        if (kind === 'live') {
            const kim = await addTeam(db, league, await addPlayer(db, 'Kim'));
            const page = await visit(`/leagues/${kim.id}/trades`, kim.player);
            await more(page).click();
            await add(page).click();
            await expect(page.getByRole('menuitem', { name: 'Apple or Outlook' })).toBeEnabled();
            expect((await db.query('select 1 from live_draft_seats where league_member_id = $1', [kim.id])).rows).toHaveLength(0);
        }
    });

test('no calendar choice when the draft is about to start, has no time, or is over', async ({ visit, db }) => {
    const soon = await from(db, 300);
    const later = await from(db, DAYS);
    for (const extra of [{ autodraft_start_at: soon }, { autodraft_start_at: null }, { autodraft_start_at: later, autodraft_completed_at: soon }]) {
        const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LEAGUE, draft_style: 'live', ...extra });
        const page = await visit(`/leagues/${league.host.id}/info`, league.host.player);
        await more(page).click();
        await expect(page.getByRole('menuitem', { name: 'League info' })).toBeVisible();
        await expect(add(page)).toHaveCount(0);
    }
});
