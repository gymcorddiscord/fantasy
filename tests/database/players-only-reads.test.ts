import { beforeAll, expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person, stranger: Person;
const PRIVATE = ['leagues', 'league_members', 'roster_gymnasts', 'league_scoring_periods', 'league_transactions', 'league_transaction_items', 'waiver_runs', 'lineup_selections'];
const rows = async (who: Person | null, table: string) => (await t.as(who, `select count(*)::int as n from ${table}`))[0].n;

beforeAll(async () => {
    await t.setNow('2027-01-27T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
    stranger = await addPlayer(t.db, 'Stranger', { member: false });
    const league = await addLeague(t.db, host);
    await addGymnasts(t.db, league.host, [11]);
    // A week that has locked, so everyone in the league can see it.
    await t.db.query(`insert into lineup_selections (league_id, league_member_id, season_year, week_number, gymnast_id, event) values ($1, $2, 2027, 1, 11, 'beam')`, [league.id, league.host.id]);
    await t.db.query(`update membership_settings set live_mode = 'on', test_mode = 'on'`);
});

it('players still see leagues, teams and names', async () => {
    for (const table of ['leagues', 'league_members', 'public_profiles', 'lineup_selections', 'team_week_scores', 'team_week_event_results']) expect(await rows(host, table), table).toBeGreaterThan(0);
});

it('logged out, or not in the Discord, league data and names are hidden', async () => {
    for (const table of PRIVATE) {
        expect(await rows(null, table), table).toBe(0);
        expect(await rows(stranger, table), table).toBe(0);
    }
    for (const view of ['public_profiles', 'team_week_scores', 'team_week_event_results']) expect(await rows(stranger, view), view).toBe(0);
    for (const view of ['public_profiles', 'team_week_scores', 'team_week_event_results']) await expect(rows(null, view)).rejects.toThrow('permission denied');
});

it('the live draft and the waiver order are for members too', async () => {
    const id = await t.value('select id from leagues limit 1');
    const order = async (who: Person | null) => (await t.as(who, 'select waiver_base_order($1) as o', [id]))[0].o.length;
    expect(await order(host)).toBe(1);
    expect(await order(stranger)).toBe(0);
    await expect(order(null)).rejects.toThrow('permission denied');
    expect(await t.value('select cardinality(waiver_base_order($1))', [id])).toBe(1);
    expect(await t.as(host, 'select live_draft_sync($1)', [id])).toHaveLength(1);
    for (const who of [stranger, null]) await expect(t.as(who, 'select live_draft_sync($1)', [id])).rejects.toThrow();
});

it('waivers and other database functions still read every league with nobody signed in', async () => {
    for (const view of ['public_profiles', 'team_week_scores', 'team_week_event_results']) expect(await t.value(`select count(*)::int from ${view}`), view).toBeGreaterThan(0);
});

it('logged out, schools, meets and invite links still work', async () => {
    for (const table of ['ncaa_teams', 'ncaa_meets']) expect(await rows(null, table), table).toBeGreaterThan(0);
    const code = await t.value('select join_code from leagues limit 1');
    expect((await t.as(null, 'select league_by_code($1) as l', [code]))[0].l.name).toBeTruthy();
});

it('can be undone', async () => {
    const { readFileSync } = await import('node:fs');
    const def = () => t.value(`select pg_get_viewdef('team_week_event_results'::regclass)`);
    expect(await def()).toContain('may_read_leagues');
    const fns = () => t.value(`select string_agg(pg_get_functiondef(p.oid), '') from pg_proc p where proname in ('live_draft_sync', 'waiver_base_order')`);
    expect(await fns()).toContain('may_read_leagues');
    // Newest first.
    await t.db.query(readFileSync(new URL('../../db/migrations/20270509_injury_requests_UNDO.sql', import.meta.url), 'utf8'));
    await t.db.query(readFileSync(new URL('../../db/migrations/20270507_same_school_UNDO.sql', import.meta.url), 'utf8'));
    await t.db.query(readFileSync(new URL('../../db/migrations/20270417_drafted_elsewhere_UNDO.sql', import.meta.url), 'utf8'));
    await t.db.query(readFileSync(new URL('../../db/migrations/20270328_partner_swaps_UNDO.sql', import.meta.url), 'utf8'));
    // Gymnast facts, earlier seasons and stats use may_read_leagues() too, so they go first.
    await t.db.query(readFileSync(new URL('../../db/migrations/20270318_earlier_seasons_UNDO.sql', import.meta.url), 'utf8'));
    await t.db.query(readFileSync(new URL('../../db/migrations/20270210_gymnast_facts_UNDO.sql', import.meta.url), 'utf8'));
    await t.db.query(readFileSync(new URL('../../db/migrations/20270510_waiver_order_choice_UNDO.sql', import.meta.url), 'utf8'));
    await t.db.query(readFileSync(new URL('../../db/migrations/20270202_stats_page_UNDO.sql', import.meta.url), 'utf8'));
    await t.db.query(readFileSync(new URL('../../db/migrations/20270201_stats_for_members_UNDO.sql', import.meta.url), 'utf8'));
    await t.db.query(readFileSync(new URL('../../db/migrations/20270125_players_only_reads_UNDO.sql', import.meta.url), 'utf8'));
    for (const table of ['leagues', 'league_members', 'public_profiles', 'lineup_selections', 'team_week_scores']) expect(await rows(null, table), table).toBeGreaterThan(0);
    expect(await def()).not.toContain('may_read_leagues');
    expect(await fns()).not.toContain('may_read_leagues');
});
