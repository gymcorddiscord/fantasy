import { beforeAll, beforeEach, expect, it } from 'vitest';
import { addPlayer } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let admin: Person, player: Person, helper: Person, meet: number;
// The seed's meets are on Saturdays, two schools each: 1 and 2 meet first, and 1 hosts.
const DAY = '2027-01-23';
const HER = 1;

beforeAll(async () => {
    await t.setNow('2027-01-26T17:00:00Z');
    admin = await addPlayer(t.db, 'Admin', { admin: true });
    player = await addPlayer(t.db, 'Player');
    helper = await addPlayer(t.db, 'Helper');
    await t.db.query('delete from site_owner');
    await t.db.query('insert into site_owner (user_id) values ($1)', [admin.id]);
    await t.as(admin, 'select owner_set_score_access($1, true)', [helper.id]);
    meet = Number(await t.value('select id from ncaa_meets where meet_date = $1 and host_team_id = 1', [DAY]));
});
beforeEach(() => t.db.query('delete from scores where meet_date = $1', [DAY]));

const type = async (score: number | null, { who = admin as Person | null, gymnast = HER, event = 'vault', at = meet } = {}) =>
    (await t.as(who, 'select admin_type_score($1, $2, $3, $4) as v', [at, gymnast, event, score]))[0].v;
/** What the Road to Nationals loader runs for each score it reads. */
const rtn = (score: number) =>
    t.db.query(
        `insert into scores (gymnast_id, event, season_year, week_number, score, meet_date, meet_name) values ($1, 'vault', 2027, 3, $2, $3, 'RTN')
         on conflict (gymnast_id, event, meet_date) where meet_date is not null
         do update set score = excluded.score, source_score = case when scores.typed_at is not null then excluded.score end, meet_name = coalesce(scores.meet_name, excluded.meet_name)
         where scores.score is distinct from excluded.score or (scores.typed_at is not null and scores.source_score is distinct from excluded.score)`,
        [HER, score, DAY]
    );
const rows = async () => (await t.db.query('select score::float, typed_score::float as typed, source_score::float as source, week_number, location, meet_name, opponent from scores where meet_date = $1', [DAY])).rows;
const counts = () => t.value(`select score::float from gymnast_event_week_scores where gymnast_id = $1 and event = 'vault' and season_year = 2027 and week_number = 3`, [HER]);

it('a typed score counts right away, with the meet’s own details', async () => {
    expect(await type(9.875)).toEqual({ score: 9.875, typed: 9.875, source: null });
    expect(await rows()).toEqual([{ score: 9.875, typed: 9.875, source: null, week_number: 3, location: 'home', meet_name: 'Meet 3-1', opponent: 'Birchwood' }]);
    expect(await counts()).toBe(9.875);
    await type(9.9);
    expect((await rows()).map((r) => r.score)).toEqual([9.9]);
    await type(9.9, { gymnast: 2 });
    expect((await rows()).map((r) => r.location).sort()).toEqual(['away', 'home']);
});

it('Road to Nationals never makes it count twice, and its score wins when it’s different', async () => {
    await type(9.875);
    await rtn(9.875);
    expect(await rows()).toMatchObject([{ score: 9.875, source: 9.875 }]);
    await rtn(9.85);
    expect(await rows()).toMatchObject([{ score: 9.85, typed: 9.875, source: 9.85 }]);
    // Typing hers again after that keeps it, also when Road to Nationals is read again.
    await type(9.875);
    await rtn(9.85);
    expect(await rows()).toMatchObject([{ score: 9.875, typed: 9.875, source: 9.85 }]);
    // Unless Road to Nationals changes its own score.
    await rtn(9.8);
    expect(await rows()).toMatchObject([{ score: 9.8, typed: 9.875, source: 9.8 }]);
});

it('correcting a Road to Nationals score lasts, and clearing it brings theirs back', async () => {
    await rtn(9.1);
    await type(9.9);
    await rtn(9.1);
    expect(await rows()).toMatchObject([{ score: 9.9, typed: 9.9, source: 9.1 }]);
    expect(await type(null)).toEqual({ score: 9.1, typed: null, source: null });
    await rtn(9.2); // back to normal: Road to Nationals updates its own scores
    expect(await rows()).toMatchObject([{ score: 9.2, typed: null, source: null }]);
});

it('a correction also lasts when Road to Nationals agreed with the first try', async () => {
    await type(9.875);
    await rtn(9.875);
    await type(9.9);
    await rtn(9.875);
    expect(await rows()).toMatchObject([{ score: 9.9, typed: 9.9, source: 9.875 }]);
    expect(await type(null)).toMatchObject({ score: 9.875 });
});

it('clearing takes away typed scores only', async () => {
    await type(9.875);
    expect(await type(null)).toEqual({ score: null, typed: null, source: null });
    expect(await rows()).toEqual([]);
    await rtn(9.5);
    expect(await type(null)).toMatchObject({ score: 9.5 });
    expect(await type(9.5)).toEqual({ score: 9.5, typed: null, source: null }); // the same score isn't a correction
});

it('only people with access can, for a gymnast in the meet, a real score and a meet that has started', async () => {
    for (const who of [player, null]) {
        await expect(type(9.9, { who })).rejects.toThrow(/have access|permission denied/);
        await expect(t.as(who, 'select admin_score_meets(2027, 3)')).rejects.toThrow(/have access|permission denied/);
    }
    await expect(type(9.9, { gymnast: 3 })).rejects.toThrow(/isn't in this meet/);
    await expect(type(9.9, { event: 'aa' })).rejects.toThrow(/isn't an event/);
    for (const bad of [0, -1, 10.05, 98.75, 9.87512, NaN]) await expect(type(bad), String(bad)).rejects.toThrow(/between 0 and 10/);
    const next = Number(await t.value(`select id from ncaa_meets where meet_date = '2027-01-30' and host_team_id = 1`));
    await expect(type(9.9, { at: next })).rejects.toThrow(/hasn't started/);
    // A test date on beta doesn't open it: both sites share the scores.
    await t.db.query(`insert into qa_time_travel (user_id, offset_interval) values ($1, '10 days')`, [admin.id]);
    await expect(t.as(admin, 'select admin_type_score($1, 1, $2, 9.9)', [next, 'vault'], { testSite: true })).rejects.toThrow(/hasn't started/);
    expect(await rows()).toEqual([]);
});

it('lists a week’s meets with how many scores each has', async () => {
    await type(9.9);
    await t.db.query('insert into rtn_meet_sync (meet_id, done) select id, true from ncaa_meets where week_number = 3 and host_team_id = 3');
    const list = (await t.as(admin, 'select admin_score_meets(2027, 3) as v'))[0].v;
    expect(list).toHaveLength(5);
    expect(list[0]).toMatchObject({ id: meet, date: DAY, host: 1, open: true, done: false, scores: 1 });
    expect(list[0].teams.sort()).toEqual([1, 2]);
    expect(list[1]).toMatchObject({ done: true, scores: 0 });
    expect((await t.as(admin, 'select admin_score_meets(2027, 4) as v'))[0].v[0]).toMatchObject({ open: false });
});

it('a meet added by hand lands in the right week, and more than one can be added', async () => {
    const save = async (m: object) => Number((await t.as(admin, 'select admin_save_meet($1) as id', [m]))[0].id);
    const first = await save({ season_year: 2027, meet_date: '2027-01-24', team_ids: [3, 4], host_team_id: 3 });
    const second = await save({ season_year: 2027, meet_date: '2027-01-25', team_ids: [5] });
    expect(second).not.toBe(first);
    expect(await type(9.75, { gymnast: 3, at: first })).toMatchObject({ score: 9.75 });
    expect(await t.value('select week_number from ncaa_meets where id = $1', [first])).toBe(3);
    const moved = { id: first, season_year: 2027, meet_date: '2027-01-16', team_ids: [3, 4] };
    await expect(save(moved)).rejects.toThrow(/has scores, so its date can't change/);
    await save({ ...moved, meet_date: '2027-01-24', venue: 'Same day' });
    await type(null, { gymnast: 3, at: first });
    await save(moved);
    expect(await t.value('select week_number from ncaa_meets where id = $1', [first])).toBe(2);
});

it('a sheet opens 5 minutes before the meet, or with the day when nobody knows the time', async () => {
    const opens = (time: string | null) => t.value(`select to_char(score_sheet_opens_at('2027-01-08', $1) at time zone 'America/New_York', 'MM-DD HH24:MI')`, [time]);
    for (const time of ['7:00 PM ET', '7 PM', '07:00 p.m.']) expect(await opens(time), time).toBe('01-08 18:55');
    expect(await opens('12:00 PM ET')).toBe('01-08 11:55');
    expect(await opens('12:02 AM')).toBe('01-07 23:57');
    for (const time of [null, '', 'TBA', '19:00', '99:99 PM', '13 PM']) expect(await opens(time), String(time)).toBe('01-08 00:00');

    // The tests' clock says Jan 26, noon in New York.
    const at = async (time: string) => {
        await t.db.query('update ncaa_meets set meet_time = $1 where id = $2', [time, later]);
        return type(9.9, { at: later });
    };
    const later = Number(await t.value(`insert into ncaa_meets (season_year, meet_date, week_number, host_team_id) values (2027, '2027-01-26', 3, 1) returning id`));
    await t.db.query('insert into ncaa_meet_teams values ($1, 1)', [later]);
    await expect(at('12:30 PM ET')).rejects.toThrow(/hasn't started/);
    expect(await at('12:04 PM ET')).toMatchObject({ score: 9.9 });
    const listed = (await t.as(admin, 'select admin_score_meets(2027, 3) as v'))[0].v.find((m: { id: number }) => m.id === later);
    expect(listed).toMatchObject({ open: true });
    expect(new Date(listed.opens).toISOString()).toBe('2027-01-26T16:59:00.000Z');
    await t.db.query(`delete from scores where meet_date = '2027-01-26'`);
    await t.db.query('delete from ncaa_meet_teams where meet_id = $1', [later]);
    await t.db.query('delete from ncaa_meets where id = $1', [later]);
});

it('someone with access adds and fixes typed scores, but leaves Road to Nationals’ alone', async () => {
    expect(await type(9.8, { who: helper })).toMatchObject({ score: 9.8 });
    expect(await type(9.85, { who: helper })).toMatchObject({ score: 9.85 });
    expect(await type(null, { who: helper })).toMatchObject({ score: null });
    await type(9.85, { who: helper });
    await rtn(9.8);
    for (const score of [9.85, null]) await expect(type(score, { who: helper })).rejects.toThrow(/already gave/);
    await t.db.query('delete from scores where meet_date = $1', [DAY]);
    await rtn(9.7);
    await expect(type(9.95, { who: helper })).rejects.toThrow(/already gave/);
    expect(await type(9.95)).toMatchObject({ score: 9.95 }); // admins still can
    // Who typed what is kept, and nobody reads it from a browser.
    expect((await t.db.query('select score::float from typed_scores where user_id = $1 order by id', [helper.id])).rows.map((r) => r.score)).toEqual([9.8, 9.85, null, 9.85]);
    for (const who of [admin, helper, null]) await expect(t.as(who, 'select * from typed_scores')).rejects.toThrow(/permission denied/);
});

it('an admin’s score stays, and a sheet closes for everyone else once the meet is in or 3 days old', async () => {
    await type(10, { who: helper });
    await type(9.1);
    for (const score of [10, null]) await expect(type(score, { who: helper })).rejects.toThrow(/An admin set/);
    await type(null);
    expect(await type(9.2, { who: helper })).toMatchObject({ score: 9.2 }); // taken away, so it's open again

    const listed = async (who: Person, week: number) => (await t.as(who, 'select admin_score_meets(2027, $1) as v', [week]))[0].v[0];
    expect(await listed(helper, 3)).toMatchObject({ open: true, over: false });
    await t.db.query('insert into rtn_meet_sync (meet_id, done) values ($1, true) on conflict (meet_id) do update set done = true', [meet]);
    await expect(type(9.9, { who: helper, gymnast: 2 })).rejects.toThrow(/closed/);
    expect(await listed(helper, 3)).toMatchObject({ open: false, over: true });
    expect(await listed(admin, 3)).toMatchObject({ open: true, over: false });
    expect(await type(9.9, { gymnast: 2 })).toMatchObject({ score: 9.9 });
    await t.db.query('delete from rtn_meet_sync where meet_id = $1', [meet]);

    const old = Number(await t.value(`select id from ncaa_meets where meet_date = '2027-01-16' and host_team_id = 1`));
    const gone = (await t.db.query(`delete from scores where gymnast_id = 1 and event = 'vault' and meet_date = '2027-01-16' returning *`)).rows;
    expect(gone).toHaveLength(1);
    await expect(type(10, { who: helper, at: old })).rejects.toThrow(/closed/);
    expect(await listed(helper, 2)).toMatchObject({ open: false, over: true });
});

it('access to scores is access to nothing else', async () => {
    expect(await t.value('select is_admin($1)', [helper.id])).toBe(false);
    await expect(t.as(helper, `select admin_save_meet('{"season_year": 2027, "meet_date": "2027-01-24", "team_ids": [3]}')`)).rejects.toThrow(/Admins only/);
    await expect(t.as(helper, `insert into scores (gymnast_id, event, season_year, week_number, score, meet_date) values (1, 'vault', 2027, 3, 10, '2027-01-24')`)).rejects.toThrow(/policy|permission denied/);
    // An update without rights finds nothing to change.
    await rtn(9.7);
    await t.as(helper, 'update scores set score = 10 where meet_date = $1', [DAY]).catch(() => null);
    expect((await rows())[0].score).toBe(9.7);
    for (const who of [helper, player]) {
        await expect(t.as(who, `update profiles set role = 'admin' where id = $1`, [who.id])).rejects.toThrow(/permission denied/);
        await expect(t.as(who, 'select owner_set_score_access($1, true)', [player.id])).rejects.toThrow(/site's owner/);
        await expect(t.as(who, 'select owner_score_people()')).rejects.toThrow(/site's owner/);
    }
    await expect(t.as(null, 'select owner_score_people()')).rejects.toThrow(/permission denied/);
    // Someone who left the Discord server can't either.
    await t.db.query('update discord_membership set is_member = false where user_id = $1', [helper.id]);
    await t.db.query(`update membership_settings set live_mode = 'on'`);
    await expect(type(9.9, { who: helper, gymnast: 2 })).rejects.toThrow(/have access/);
    await t.db.query('update discord_membership set is_member = true where user_id = $1', [helper.id]);
});

it('only the site’s owner gives access and takes it away, and never touches an admin', async () => {
    const people = async (q?: string) => (await t.as(admin, 'select owner_score_people($1) as v', [q ?? null]))[0].v;
    const second = await addPlayer(t.db, 'Second', { admin: true });
    await expect(t.as(second, 'select owner_set_score_access($1, true)', [player.id])).rejects.toThrow(/site's owner/);
    await expect(t.as(admin, 'select owner_set_score_access($1, false)', [second.id])).rejects.toThrow(/isn't a player/);
    expect((await people()).map((p: Person) => p.id)).toEqual([helper.id]);
    expect(await people(player.name.toUpperCase())).toMatchObject([{ id: player.id, access: false, typed: 0 }]);
    expect(await people('%')).toEqual([]);
    // A saved team's stand-in account has no Discord login.
    await t.db.query('delete from auth.identities where user_id = $1', [player.id]);
    expect(await people(player.name)).toEqual([]);
    await t.db.query(`insert into auth.identities (user_id, provider, provider_id) values ($1, 'discord', 'x')`, [player.id]);
    await t.as(admin, 'select owner_set_score_access($1, true)', [player.id]);
    expect(await type(9.9, { who: player })).toMatchObject({ score: 9.9 });
    await t.as(admin, 'select owner_set_score_access($1, false)', [player.id]);
    await expect(type(9.8, { who: player })).rejects.toThrow(/have access/);
});
