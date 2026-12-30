import { beforeAll, beforeEach, expect, it } from 'vitest';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person, bo: Person;

const crash = (who: Person | null, page = '/lineups', message = 'TypeError: x is undefined', opts = {}) =>
    t.as(who, 'select report_page_crash($1, $2, $3, $4)', [page, message, 'v0.3.282', 'Lineups-Ab_1.js:3:4512'], opts);
const crashes = async () => (await t.db.query('select page, message, version, place, test, times from page_crashes order by id')).rows;
const health = async (who: Person | null = null) => (await t.as(who, 'select site_health() as v'))[0].v;
/** Runs the check, then says what a visitor would be told is wrong. */
const problems = async () => {
    await t.db.query('select check_site_health()');
    return (await health()).problems.map(({ since, ...p }: any) => p);
};
const ran = (job: string, status: string, ago: string) =>
    t.db.query(`insert into cron.job_run_details (jobid, status, return_message, start_time) select jobid, $2, 'secret words', now() - $3::interval from cron.job where jobname = $1`, [job, status, ago]);

// Score loading isn't part of the test copy, so this stands in for the tables it uses.
beforeAll(async () => {
    await t.db.query(`create table if not exists rtn_sync_settings (id int primary key, enabled boolean);
        insert into rtn_sync_settings values (1, false) on conflict do nothing;
        create table if not exists rtn_meet_sync (meet_id bigint primary key);
        alter table rtn_meet_sync add column if not exists attempts int not null default 0, add column if not exists last_http_status int,
            add column if not exists last_error text, add column if not exists done boolean not null default false;
        create or replace function rtn_meet_due_at(d date, t text) returns timestamptz language sql immutable as $$ select (d + time '23:00') at time zone 'America/New_York' $$`);
});

beforeEach(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    await t.db.query(`truncate page_crashes, site_problems, cron.job_run_details; update site_switch set closed = false; update leagues set autodraft_completed_at = now() where autodraft_completed_at is null;
        update rtn_sync_settings set enabled = false; update site_health_answer set checked_at = '-infinity', problems = '[]'`);
    host ??= await addPlayer(t.db, 'Host');
    bo ??= await addPlayer(t.db, 'Bo');
});

it('has nothing to say when all is well', async () => {
    expect(await problems()).toEqual([]);
    expect((await health()).fresh).toBe(true);
});

it('says so itself when the check has stopped running', async () => {
    await problems();
    await t.setNow('2026-12-28T17:20:00Z');
    expect((await health()).fresh).toBe(false);
});

it('a timed job counts as broken after 15 minutes without a good run, and not for one hiccup', async () => {
    await ran('gymcord-waivers', 'succeeded', '10 minutes');
    await ran('gymcord-waivers', 'failed', '5 minutes');
    expect(await problems()).toEqual([]);
    await t.db.query('truncate cron.job_run_details');
    await ran('gymcord-waivers', 'succeeded', '20 minutes');
    await ran('gymcord-waivers', 'failed', '5 minutes');
    expect(await problems()).toEqual([{ code: 'job_failing', count: 1 }]);
    await ran('gymcord-waivers', 'succeeded', '0 minutes');
    expect(await problems()).toEqual([]);
});

it('a nightly job counts as broken at its first failure', async () => {
    await ran('gymcord-waivers', 'succeeded', '1 day');
    await ran('gymcord-waivers', 'failed', '1 minute');
    expect(await problems()).toEqual([{ code: 'job_failing', count: 1 }]);
});

it('notices an autodraft that never ran, but not while the site is closed', async () => {
    await addLeague(t.db, host, { draft_style: 'autodraft', autodraft_start_at: '2026-12-28T16:50:00Z' });
    expect(await problems()).toEqual([]); // it runs every 5 minutes, so 10 minutes is fine
    await t.setNow('2026-12-28T17:10:00Z');
    expect(await problems()).toEqual([]); // the job gets one more turn
    await t.setNow('2026-12-28T17:17:00Z');
    expect(await problems()).toEqual([{ code: 'autodraft_late', count: 1 }]);
    expect((await health()).closed).toBe(false);
    await t.db.query('update site_switch set closed = true');
    expect(await problems()).toEqual([]);
    expect((await health()).closed).toBe(true);
});

it('notices a live draft that stopped moving, and not a paused one', async () => {
    const league = await addLeague(t.db, host, { draft_style: 'live', draft_order: 'snake' });
    await addTeam(t.db, league, bo);
    await t.as(host, 'select live_draft_start($1)', [league.id]);
    expect(await problems()).toEqual([]);
    await t.db.query(`update live_drafts set auto_at = now() - interval '6 minutes' where league_id = $1`, [league.id]);
    expect(await problems()).toEqual([{ code: 'live_draft_stuck', count: 1 }]);
    await t.db.query(`update live_drafts set paused_ms = 1000 where league_id = $1`, [league.id]);
    expect(await problems()).toEqual([]);
    await t.db.query('delete from live_drafts where league_id = $1', [league.id]);
});

it('notices waivers that were due and never ran', async () => {
    await t.setNow('2027-01-20T18:00:00Z');
    await t.db.query('delete from waiver_runs');
    const { rows } = await t.db.query(`select count(*)::int n from site_problems_now() where code = 'waivers_late'`);
    const league = await addLeague(t.db, host, { waiver_process_day: 'tue_2359' });
    await t.db.query(`alter table leagues disable trigger user`);
    await t.db.query(`update leagues set waiver_schedule_set_at = '2027-01-01' where id = $1`, [league.id]);
    await t.db.query(`alter table leagues enable trigger user`);
    await problems();
    await t.setNow('2027-01-20T18:07:00Z');
    expect((await problems()).find((p: any) => p.code === 'waivers_late').count).toBe(rows[0].n + 1);
    await t.db.query('select process_due_waivers()');
    expect((await problems()).filter((p: any) => p.code === 'waivers_late')).toEqual([]);
});

it('notices scores that keep failing to load', async () => {
    await t.setNow('2027-01-12T18:00:00Z');
    await t.db.query('update rtn_sync_settings set enabled = true');
    const { rows } = await t.db.query(`insert into ncaa_meets (external_id, meet_date, season_year) values ('rtn:999001', '2027-01-11', 2027) returning id`);
    await t.db.query(`insert into rtn_meet_sync (meet_id, attempts, last_error) values ($1, 2, 'timeout')`, [rows[0].id]);
    const late = async () => (await problems()).filter((p: any) => p.code === 'scores_late');
    const before = (await late())[0]?.count ?? 0;
    await t.db.query('update rtn_meet_sync set attempts = 3 where meet_id = $1', [rows[0].id]);
    expect((await late())[0].count).toBe(before + 1);
    await t.db.query('delete from rtn_meet_sync where meet_id = $1; '.replace('$1', String(rows[0].id)));
    expect((await late())[0].count).toBe(before + 1); // nobody ever asked for it
    await t.db.query(`delete from ncaa_meets where id = ${rows[0].id}`);
});

it('still answers when the check itself breaks', async () => {
    await t.db.query('alter function draft_waits_for(bigint) rename to draft_waits_for_gone');
    await addLeague(t.db, host, { draft_style: 'autodraft', autodraft_start_at: '2026-12-28T16:00:00Z' });
    expect(await problems()).toEqual([{ code: 'check_failing', count: 1 }]);
    await t.db.query('alter function draft_waits_for_gone(bigint) rename to draft_waits_for');
});

it('keeps page crashes without names, and one alone is not an alert', async () => {
    await crash(bo, '/league/123?x=1', `TypeError: "Bo's Team" is not a "gymnast" bo@mail.com at https://a.b/c 42 'Zed'`);
    expect(await crashes()).toEqual([
        { page: 'league', message: 'TypeError: [...] is not a [...] [...] at [...] # [...]', version: 'v0.3.282', place: 'Lineups-Ab_1.js:3:4512', test: false, times: 1 }
    ]);
    expect(await problems()).toEqual([]);
    await crash(host, '/league/9', `TypeError: "Other" is not a "x" a@b.c at https://q 7 'y'`);
    expect(await problems()).toEqual([{ code: 'page_crash', page: 'league', count: 2 }]);
});

it('crashes on the test site are kept but never an alert', async () => {
    for (let i = 0; i < 3; i++) await crash(bo, '/lineups', 'Error: a', { testSite: true });
    expect(await crashes()).toMatchObject([{ test: true, times: 3 }]);
    expect(await problems()).toEqual([]);
});

it('nothing typed by a visitor can reach the alert', async () => {
    for (let i = 0; i < 2; i++) await crash(bo, '/some-person-cheats', '@everyone');
    expect(await problems()).toEqual([{ code: 'page_crash', page: 'other', count: 2 }]);
});

it('takes 20 different crashes per page a day at most, and none from people who are logged out or not members', async () => {
    const outsider = await addPlayer(t.db, 'Out', { member: false });
    await crash(outsider);
    await expect(crash(null)).rejects.toThrow(/permission denied/);
    expect(await crashes()).toEqual([]);
    const letters = (n: number) => String.fromCharCode(97 + (n % 26)) + String.fromCharCode(97 + Math.floor(n / 26));
    for (let i = 0; i < 25; i++) await crash(bo, '/lineups', `Error: ${letters(i)}`);
    await crash(bo, '/trades');
    expect(await crashes()).toHaveLength(21);
});

it('nobody but the database can see or run the rest', async () => {
    for (const who of [null, bo]) {
        for (const table of ['page_crashes', 'site_problems', 'site_health_answer']) {
            await expect(t.as(who, `select * from ${table}`)).rejects.toThrow(/permission denied/);
            await expect(t.as(who, `delete from ${table}`)).rejects.toThrow(/permission denied/);
        }
        for (const f of ['check_site_health()', 'site_problems_now()']) await expect(t.as(who, `select ${f}`)).rejects.toThrow(/permission denied/);
    }
    await ran('gymcord-waivers', 'failed', '1 minute');
    await problems();
    expect(JSON.stringify(await health(null))).not.toMatch(/secret|gymcord-/);
});

it('knows its pages, and never passes on an invite code', async () => {
    for (const path of ['/leagues/12/lineups/3', '/leagues/12', '/join/KQXMRBTZ', '/public/gymnasts', '/', '/leagues/12/draft/practice', '/admin/scores-import']) await crash(bo, path);
    expect((await crashes()).map((c) => c.page)).toEqual(['lineups', 'league', 'join', 'gymnasts', 'start', 'draft', 'admin']);
});

it('a page file that did not download takes five', async () => {
    const lost = () => crash(bo, '/trades', 'TypeError: Failed to fetch dynamically imported module: https://x.y/z.js');
    for (let i = 0; i < 4; i++) await lost();
    expect(await problems()).toEqual([]);
    await lost();
    expect(await problems()).toEqual([{ code: 'page_crash', page: 'trades', count: 5 }]);
});

it('notices a Thursday lineup reminder that did not go out', async () => {
    await t.db.query(`update discord_settings set live_on = true, reminders_on = true, live_channel_id = coalesce(live_channel_id, '1'); delete from lineup_reminders`);
    const late = async () => (await problems()).filter((p: any) => p.code === 'bot_late');
    await t.setNow('2027-01-07T23:10:00Z');
    expect(await late()).toEqual([]);
    await t.setNow('2027-01-07T23:25:00Z');
    expect(await late()).toEqual([{ code: 'bot_late', count: 1 }]);
    await t.db.query('insert into lineup_reminders (season_year, week_number, sent_at) values (2027, 1, now())');
    expect(await late()).toEqual([]);
});
