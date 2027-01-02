import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const LEFT = 'leftovers';
const t = useDatabase();
let host: Person;
let player: Person;

const call = async (who: Person, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;

/** Another league both play in, where the host has 1 to 5 and the player has 6 to 10. */
async function otherLeague() {
    const league = await addLeague(t.db, host, { draft_style: 'previously_drafted', roster_size: 10 });
    const theirs = await addTeam(t.db, league, player);
    await addGymnasts(t.db, league.host, [1, 2, 3, 4, 5]);
    await addGymnasts(t.db, theirs, [6, 7, 8, 9, 10]);
    return { league, theirs };
}
async function setUp(settings: object) {
    const league = await addLeague(t.db, host, { pool_limit: LEFT, ...settings });
    return { league, mine: league.host, theirs: await addTeam(t.db, league, player) };
}
beforeEach(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
    player = await addPlayer(t.db, 'Player');
});

describe('drafts', () => {
    it('the autodraft skips each player’s own other teams, on their list and after it', async () => {
        await otherLeague();
        const { league, mine, theirs } = await setUp({ draft_style: 'autodraft', roster_size: 20 });
        await call(host, 'save_draft_list', mine.id, [1, 6, 2, 7]);
        await call(player, 'save_draft_list', theirs.id, [6, 1, 7, 2]);
        await call(host, 'run_autodraft_now', league.id);
        const [a, b] = [await roster(t.db, mine), await roster(t.db, theirs)];
        expect([a.length, b.length]).toEqual([20, 20]);
        expect(a.slice(0, 2)).toEqual([6, 7]);
        expect(b.slice(0, 2)).toEqual([1, 2]);
        expect(a.filter((g: number) => g <= 5)).toEqual([]);
        expect(b.filter((g: number) => g >= 6 && g <= 10)).toEqual([]);
    });

    it('a live draft refuses her for one player and not the other, and autopick skips her', async () => {
        await otherLeague();
        const { league, mine, theirs } = await setUp({ draft_style: 'live', draft_order: 'fixed', random_draft_order: false, roster_size: 5 });
        await call(host, 'save_draft_list', mine.id, [2, 7]);
        await call(host, 'live_draft_start', league.id);
        await expect(call(host, 'live_draft_pick', league.id, 0, 1)).rejects.toThrow('Ada Archer is on another team run by the same player. This is a leftover league, so pick someone else.');
        expect(await t.value('select n from live_drafts where league_id = $1', [league.id])).toBe(0);
        await call(host, 'live_draft_pick', league.id, 0, 6);
        await call(player, 'live_draft_pick', league.id, 1, 1);
        for (const p of [host, player]) await call(p, 'live_draft_set_autopick', league.id, true);
        await t.setNow('2026-12-28T17:30:00Z');
        await t.value('select process_live_drafts()');
        expect((await roster(t.db, mine)).slice(0, 2)).toEqual([6, 7]);
        expect(await roster(t.db, theirs)).toHaveLength(5);
        expect((await roster(t.db, theirs)).some((g: number) => g >= 6 && g <= 10)).toBe(false);
    });

    it('someone drafting alone gets nobody from their other teams, from the site or by hand', async () => {
        await otherLeague();
        const league = await addLeague(t.db, host, { pool_limit: LEFT, draft_style: 'live', roster_size: 5 });
        await call(host, 'save_draft_list', league.host.id, [1, 2, 7]);
        await call(host, 'live_draft_start', league.id);
        await expect(call(host, 'live_draft_pick', league.id, 0, 3)).rejects.toThrow(/another team run by the same player/);
        await call(host, 'live_draft_sync', league.id); // the page is still open
        await t.setNow('2026-12-28T17:01:30Z');
        await t.value('select process_live_drafts()');
        expect(await roster(t.db, league.host)).toEqual([7]);
        for (const [n, g] of [6, 8, 9, 10].entries()) await call(host, 'live_draft_pick', league.id, n + 1, g);
        expect((await call(host, 'live_draft_sync', league.id)).phase).toBe('done');
    });

    it('goes with the other limits, and other leagues don’t follow it', async () => {
        await otherLeague();
        const { league, mine } = await setUp({ draft_style: 'autodraft', roster_size: 10, pool_limit: 'one_per_school+leftovers' });
        await call(host, 'run_autodraft_now', league.id);
        const r = await roster(t.db, mine);
        expect(new Set(r.map((g: number) => g % 10)).size).toBe(10);
        expect(r.filter((g: number) => g <= 5)).toEqual([]);
        const plain = await setUp({ draft_style: 'previously_drafted', pool_limit: null });
        await t.as(host, 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, 1)', [plain.league.id, plain.mine.id]);
    });
});

describe('after the draft', () => {
    async function season() {
        const other = await otherLeague();
        const made = await setUp({ draft_style: 'previously_drafted', manual_injury_trades: true, roster_size: 5 });
        await addGymnasts(t.db, made.mine, [11, 12, 13, 14, 15]);
        await t.setNow('2027-01-12T17:00:00Z');
        return { ...made, other };
    }
    const add = (who: Person, league: any, team: any, g: number) => t.as(who, 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, $3)', [league.id, team.id, g]);

    it('adding by hand', async () => {
        await otherLeague();
        const { league, mine, theirs } = await setUp({ draft_style: 'previously_drafted' });
        await expect(add(host, league, mine, 1)).rejects.toThrow(/leftover league/);
        await add(player, league, theirs, 1);
    });

    it('someone added to another team later stays on both, and the roster can still be reordered', async () => {
        const { league, mine, other } = await season();
        await addGymnasts(t.db, other.league.host, [11]);
        expect(await roster(t.db, mine)).toContain(11);
        await t.as(host, `insert into roster_gymnasts (league_id, league_member_id, gymnast_id, sort_order) values ($1, $2, 11, 3)
            on conflict (league_member_id, gymnast_id) do update set sort_order = excluded.sort_order`, [league.id, mine.id]);
    });

    it('claims are checked when they’re made and again when waivers run, without stopping the rest', async () => {
        const { league, mine, other } = await season();
        const claim = (g: number, drop: number, rank: number) =>
            t.as(host, `insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank, status) values ($1, $2, $3, $4, $5, 'pending')`, [league.id, mine.id, g, drop, rank]);
        await expect(claim(1, 11, 1)).rejects.toThrow(/leftover league/);
        await claim(21, 11, 1);
        await claim(22, 12, 2);
        await addGymnasts(t.db, other.league.host, [21]);
        await t.setNow('2027-01-14T12:00:00Z');
        await t.value('select process_due_waivers()');
        const { rows } = await t.db.query('select status, result_note from waiver_claims where league_id = $1 order by rank', [league.id]);
        expect(rows).toEqual([{ status: 'invalid', result_note: 'This gymnast joined another of your teams' }, expect.objectContaining({ status: 'won' })]);
        expect(new Set(await roster(t.db, mine))).toEqual(new Set([11, 13, 14, 15, 22]));
    });

    it('trade requests and host moves go by the team’s player, not the host', async () => {
        const { league, mine, theirs, other } = await season();
        await expect(call(host, 'request_trade', league.id, [11], [1], 'hurt her ankle')).rejects.toThrow(/leftover league/);
        const id = await call(host, 'request_trade', league.id, [11], [21], 'hurt her ankle');
        await addGymnasts(t.db, other.league.host, [21]);
        expect(await call(host, 'review_trade_request', id, true, null)).toBe('failed');
        const move = (team: any, g: number) => call(host, 'commissioner_roster_move', league.id, JSON.stringify([{ gymnast_id: g, to_member_id: team.id }]), 'a fix');
        await expect(move(theirs, 6)).rejects.toThrow(/leftover league/);
        await move(theirs, 1);
        expect(await roster(t.db, mine)).toContain(11);
    });

    it('a team that’s brought back gets everyone it had, and the rule still holds after', async () => {
        const { league, mine, theirs, other } = await season();
        await t.db.query('insert into removed_teams (league_id, league_member_id, user_id, season_year, team_name, gymnast_ids) select league_id, id, user_id, 2027, team_name, array[16, 17] from league_members where id = $1', [theirs.id]);
        await addGymnasts(t.db, other.theirs, [16]);
        const id = await t.value('select id from removed_teams where league_member_id = $1', [theirs.id]);
        await t.as(host, 'select restore_removed_team($1)', [id]);
        expect(new Set(await roster(t.db, theirs))).toEqual(new Set([16, 17]));
        await expect(call(host, 'commissioner_roster_move', league.id, JSON.stringify([{ gymnast_id: 11, from_member_id: mine.id }, { gymnast_id: 1, to_member_id: mine.id }]), 'a fix')).rejects.toThrow(/leftover league/);
    });
});

describe('choosing it', () => {
    const change = (league: any, pool_limit: string) => call(host, 'update_league_settings', league.id, JSON.stringify({ pool_limit }));

    it('is refused when a team already breaks it', async () => {
        await otherLeague();
        const { league, mine } = await setUp({ draft_style: 'previously_drafted', pool_limit: null });
        await addGymnasts(t.db, mine, [1]);
        await expect(change(league, LEFT)).rejects.toThrow('Ada Archer is already on two teams run by the same player');
        await change(league, 'one_per_school');
    });

    it('can still be changed in other ways after someone lands on both', async () => {
        const other = await otherLeague();
        const { league, mine } = await setUp({ draft_style: 'previously_drafted' });
        await addGymnasts(t.db, mine, [11]);
        await addGymnasts(t.db, other.league.host, [11]);
        await change(league, 'one_per_school+leftovers');
    });

    it('nobody can ask the database who’s on someone’s other teams, or save that part', async () => {
        const { league, mine } = await setUp({ draft_style: 'previously_drafted' });
        for (const fn of ['leftover_taken', 'other_teams_gymnasts'])
            for (const who of [host, null]) await expect(t.as(who, `select * from ${fn}($1)`, [mine.id])).rejects.toThrow(/permission denied/);
        await expect(change(league, 'leftovers+not:1,2')).rejects.toThrow();
        await expect(change(league, 'leftovers+leftovers')).rejects.toThrow();
    });
});

it('stays quick with long draft lists and players in many leagues', async () => {
    await t.db.query("insert into ncaa_teams (slug, name, short_name) select 'left-' || n, 'Left ' || n, 'Left ' || n from generate_series(1, 74) n");
    const more = (await t.db.query("insert into gymnasts (first_name, last_name, ncaa_team_id, class_year, active) select 'More', n::text, (select id from ncaa_teams where slug = 'left-' || (1 + n % 74)), 'SO', true from generate_series(1, 1500) n returning id::int")).rows.map((r) => r.id);
    const { league, mine, theirs } = await setUp({ draft_style: 'autodraft', roster_size: 20 });
    const teams = [mine, theirs];
    while (teams.length < 20) teams.push(await addTeam(t.db, league, await addPlayer(t.db)));
    for (let i = 0; i < 8; i++) {
        const other = await addLeague(t.db, host, { draft_style: 'previously_drafted', roster_size: 25 });
        await t.db.query('insert into roster_gymnasts (league_id, league_member_id, gymnast_id) select $1, $2, unnest($3::bigint[])', [other.id, other.host.id, more.slice(i * 25, i * 25 + 25)]);
    }
    await t.db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) select m, g, n from unnest($1::bigint[]) m, unnest($2::bigint[]) with ordinality x(g, n)', [teams.map((x) => x.id), more.slice(0, 900)]);
    const from = Date.now();
    await call(host, 'run_autodraft_now', league.id);
    // About 2 seconds alone. The room is for a busy computer; checking her other teams once per gymnast would take minutes.
    expect(Date.now() - from).toBeLessThan(40000);
    const got = await roster(t.db, mine);
    expect(got).toHaveLength(20);
    expect(got.filter((g: number) => more.slice(0, 200).includes(g))).toEqual([]);
}, 60000);

// Last, because it changes the database for every test after it.
it('undo puts every rule back as it was, and stops while a league uses it', async () => {
    const file = (name: string) => t.db.query(readFileSync(new URL(`../../db/migrations/20270322_leftover_leagues${name}.sql`, import.meta.url), 'utf8'));
    // Lists of gymnasts drafted elsewhere build on this, so they come off first.
    await t.db.query(readFileSync(new URL('../../db/migrations/20270417_drafted_elsewhere_UNDO.sql', import.meta.url), 'utf8'));
    const rules = async () => (await t.db.query(`select oid::regprocedure::text as fn, pg_get_functiondef(oid) as def from pg_proc where pronamespace = 'public'::regnamespace and prokind = 'f' order by 1`)).rows;
    const { league } = await setUp({ draft_style: 'previously_drafted' });
    await expect(file('_UNDO')).rejects.toThrow('Some leagues are leftover leagues');
    await t.db.query('rollback');
    // Leagues that already drafted can't change it themselves.
    await t.db.query("alter table leagues disable trigger user; update leagues set pool_limit = null where pool_limit ~ 'leftovers'; alter table leagues enable trigger user");
    // These came later and changed some of the same rules, so they're undone first.
    const later = async (name: string, back: string) => t.db.query(readFileSync(new URL(`../../db/migrations/${name}${back}.sql`, import.meta.url), 'utf8'));
    const all = await rules();
    await later('20270514_more_themes', '_UNDO');
    await later('20270512_draft_round_posts', '_UNDO');
    await later('20270511_keep_who_you_spin', '_UNDO');
    await later('20270509_injury_requests', '_UNDO');
    await later('20270507_same_school', '_UNDO');
    await later('20270503_pool_kinds', '_UNDO');
    await later('20270501_own_themes', '_UNDO');
    await later('20270429_theme_said_once', '_UNDO');
    await later('20270428_themes_rotate', '_UNDO');
    await later('20270427_waivers_keep_going', '_UNDO');
    await later('20270426_roster_adds', '_UNDO');
    await later('20270425_trade_wheel', '_UNDO');
    await later('20270425_slow_draft_when_full', '_UNDO');
    await later('20270424_slow_draft_deadline', '_UNDO');
    await later('20270423_hold_to_spin', '_UNDO');
    await later('20270421_alias_mode', '_UNDO');
    await later('20270420_wheel_setup', '_UNDO');
    await later('20270419_wheel_pick_anyone', '_UNDO');
    await later('20270416_round_themes', '_UNDO');
    await later('20270415_wheel_ready_only', '_UNDO');
    await later('20270408_every_team', '_UNDO');
    await later('20270407_themes', '_UNDO');
    const after = await rules();
    await file('_UNDO');
    const before = await rules();
    // The injury draft lets a team that's put back keep its gymnasts, with or without leftover leagues.
    // The wheel came later too, and has its own undo.
    expect(before.filter((r) => r.fn !== 'guard_injury_draft()' && !r.fn.startsWith('wheel_gymnasts') && /leftover|team_back/.test(r.def))).toEqual([]);
    expect(before.length).toBe(after.length - 2);
    await expect(call(host, 'update_league_settings', league.id, JSON.stringify({ pool_limit: LEFT }))).rejects.toThrow();
    await file('');
    expect(await rules()).toEqual(after);
    await later('20270407_themes', '');
    await later('20270408_every_team', '');
    await later('20270415_wheel_ready_only', '');
    await later('20270416_round_themes', '');
    await later('20270419_wheel_pick_anyone', '');
    await later('20270420_wheel_setup', '');
    await later('20270421_alias_mode', '');
    await later('20270423_hold_to_spin', '');
    await later('20270424_slow_draft_deadline', '');
    await later('20270425_slow_draft_when_full', '');
    await later('20270425_trade_wheel', '');
    await later('20270426_roster_adds', '');
    await later('20270427_waivers_keep_going', '');
    await later('20270428_themes_rotate', '');
    await later('20270429_theme_said_once', '');
    await later('20270501_own_themes', '');
    await later('20270503_pool_kinds', '');
    await later('20270507_same_school', '');
    await later('20270509_injury_requests', '');
    await later('20270511_keep_who_you_spin', '');
    await later('20270512_draft_round_posts', '');
    await later('20270514_more_themes', '');
    expect(await rules()).toEqual(all);
});
