import { readFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let member: Person, unchecked: Person, admin: Person, stranger: Person;
const TABLES = ['gymnasts', 'scores', 'gymnast_club_highs', 'gymnast_club_seasons'];
const VIEWS = ['gymnast_event_week_scores', 'gymnast_aa_week_scores', 'gymnast_event_scores_all', 'gymnast_event_season_metrics', 'gymnast_meet_schedule', 'team_scores_in'];
const count = async (who: Person | null, from: string, testSite = false) => (await t.as(who, `select count(*)::int as n from ${from}`, [], { testSite }))[0].n;
const everything = (from: string) => t.value(`select count(*)::int from ${from}`);
const file = (f: string) => t.db.query(readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), 'utf8'));

beforeAll(async () => {
    await t.setNow('2027-01-27T17:00:00Z');
    member = await addPlayer(t.db, 'Member');
    admin = await addPlayer(t.db, 'Admin', { admin: true });
    stranger = await addPlayer(t.db, 'Stranger', { member: false });
    unchecked = await addPlayer(t.db, 'Unchecked');
    await t.db.query('delete from discord_membership where user_id = $1', [unchecked.id]);
    await t.db.query(`insert into gymnast_club_highs (gymnast_id, level, beam, source_url) values (1, '10', 9.8, 'https://example.com') on conflict do nothing`);
    await t.db.query(`insert into gymnast_club_seasons (gymnast_id, level, season, source_url, vault_meets, bars_meets, beam_meets, floor_meets) values (1, '10', 2026, 'https://example.com', 0, 0, 0, 0) on conflict do nothing`);
    await t.db.query(`update membership_settings set live_mode = 'on', test_mode = 'on'`);
});

it('logged out, or not in the Discord, nobody gets gymnasts or scores on either site', async () => {
    for (const testSite of [false, true])
        for (const from of [...TABLES, ...VIEWS]) {
            expect(await count(null, from, testSite), `${from}, logged out`).toBe(0);
            expect(await count(stranger, from, testSite), `${from}, not a member`).toBe(0);
        }
    for (const pool of [null, 'freshmen']) {
        const ask = async (who: Person | null) => (await t.as(who, 'select count(*)::int as n from pool_gymnasts($1)', [pool]))[0].n;
        expect(await ask(member), `pool ${pool}`).toBeGreaterThan(0);
        expect([await ask(null), await ask(stranger)], `pool ${pool}`).toEqual([0, 0]);
    }
});

it('members get every one of them, also before Discord has answered', async () => {
    for (const from of [...TABLES, ...VIEWS]) {
        const all = await everything(from);
        expect(all, from).toBeGreaterThan(0);
        for (const who of [member, unchecked, admin]) expect(await count(who, from), `${from}, ${who.name}`).toBe(all);
    }
});

it('waivers and standings, with nobody signed in, still see what a team scored', async () => {
    const league = await addLeague(t.db, member);
    await addGymnasts(t.db, league.host, [11]);
    await t.db.query(`insert into lineup_selections (league_id, league_member_id, season_year, week_number, gymnast_id, event) values ($1, $2, 2027, 1, 11, 'beam')`, [league.id, league.host.id]);
    const score = () => t.value('select sum(total)::float from team_week_scores where league_member_id = $1', [league.host.id]);
    expect(await score()).toBeGreaterThan(9);
    expect((await t.as(member, 'select sum(total)::float as n from team_week_scores where league_member_id = $1', [league.host.id]))[0].n).toBe(await score());
});

it('nothing else a browser can read has gymnasts in it for people who aren’t members', async () => {
    const { rows } = await t.db.query(`select c.oid::regclass::text as name from pg_class c where relnamespace = 'public'::regnamespace and relkind in ('r', 'v', 'm')
        and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'select'))
        and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname in ('gymnast_id', 'score', 'average_score', 'injury_status') and not a.attisdropped)`);
    expect(rows.length).toBeGreaterThan(8);
    for (const { name } of rows)
        for (const who of [null, stranger]) {
            const n = await count(who, name).catch((e) => (/permission denied/.test(e.message) ? 0 : Promise.reject(e)));
            expect(n, `${name}, ${who ? 'not a member' : 'logged out'}`).toBe(0);
        }
});

it('schools and the meet schedule stay open', async () => {
    for (const from of ['ncaa_teams', 'ncaa_meets', 'ncaa_meet_teams']) expect(await count(null, from), from).toBeGreaterThan(0);
});

it('an admin can still save and correct a score', async () => {
    await t.as(admin, `insert into scores (gymnast_id, event, season_year, week_number, score, meet_date) values (2, 'vault', 2027, 9, 9.7, '2027-01-02') returning id`);
    await t.as(admin, `update scores set score = 9.75 where gymnast_id = 2 and season_year = 2027 and week_number = 9 returning id`);
    expect(Number(await t.value(`select score from scores where gymnast_id = 2 and season_year = 2027 and week_number = 9`))).toBe(9.75);
});

it('can be undone, and put back', async () => {
    const view = () => t.value(`select pg_get_viewdef('gymnast_event_week_scores'::regclass)`);
    const on = await view();
    await file('20270201_stats_for_members_UNDO.sql');
    expect(await view()).not.toContain('may_read_leagues');
    for (const from of [...TABLES, ...VIEWS]) expect(await count(null, from), from).toBeGreaterThan(0);
    await file('20270201_stats_for_members.sql');
    expect(await view()).toBe(on);
    for (const from of [...TABLES, ...VIEWS]) expect(await count(null, from), from).toBe(0);
});
