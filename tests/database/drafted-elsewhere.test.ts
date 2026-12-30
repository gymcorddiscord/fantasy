import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person;
let player: Person;
const call = async (who: Person | null, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const save = (who: Person | null, team: { id: number }, ids: number[]) => call(who, 'save_elsewhere_gymnasts', team.id, ids);
async function setUp(settings: object = {}) {
    const league = await addLeague(t.db, host, { pool_limit: 'leftovers', draft_style: 'autodraft', roster_size: 5, ...settings });
    return { league, mine: league.host, theirs: await addTeam(t.db, league, player) };
}
const LIVE = { draft_style: 'live', draft_order: 'fixed', random_draft_order: false };
beforeEach(async () => {
    await t.setNow('2026-12-30T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
    player = await addPlayer(t.db, 'Player');
});

describe('the draft', () => {
    it('an autodraft skips the names for that player only', async () => {
        const { league, mine, theirs } = await setUp();
        await call(host, 'save_draft_list', mine.id, [1, 2, 3, 4, 5, 6, 7]);
        await call(player, 'save_draft_list', theirs.id, [1, 2]);
        expect(await save(host, mine, [1, 2, 2])).toBe(2);
        await call(host, 'run_autodraft_now', league.id);
        expect((await roster(t.db, mine)).slice(0, 3)).toEqual([3, 4, 5]);
        expect((await roster(t.db, theirs)).slice(0, 2)).toEqual([1, 2]);
    });

    it('a live draft refuses them, and autopick skips them on and off the list', async () => {
        const { league, mine, theirs } = await setUp(LIVE);
        const best = (await t.db.query("select id::int from gymnasts where active and injury_status = 'healthy' order by season_average desc nulls last, id limit 3")).rows.map((r) => r.id);
        await save(host, mine, [1, ...best]);
        await call(host, 'save_draft_list', mine.id, [1]);
        await call(host, 'live_draft_start', league.id);
        await expect(call(host, 'live_draft_pick', league.id, 0, 1)).rejects.toThrow(/leftover league/);
        for (const p of [host, player]) await call(p, 'live_draft_set_autopick', league.id, true);
        await t.setNow('2026-12-30T17:30:00Z');
        await t.value('select process_live_drafts()');
        const got = await roster(t.db, mine);
        expect(got).toHaveLength(5);
        expect(got.filter((g: number) => [1, ...best].includes(g))).toEqual([]);
        expect(await roster(t.db, theirs)).toHaveLength(5);
    });

    it('only counts for the draft: she can be added later', async () => {
        const { league, mine } = await setUp();
        await save(host, mine, [1]);
        await call(host, 'run_autodraft_now', league.id);
        const [drop] = await roster(t.db, mine);
        await t.db.query('delete from roster_gymnasts where league_id = $1 and gymnast_id = 1', [league.id]);
        await call(host, 'commissioner_roster_move', league.id, JSON.stringify([{ gymnast_id: drop, from_member_id: mine.id }, { gymnast_id: 1, to_member_id: mine.id }]), 'a fix');
        expect(await roster(t.db, mine)).toContain(1);
    });

    it('does nothing once the league isn’t a leftover league', async () => {
        const { league, mine } = await setUp();
        await save(host, mine, [1]);
        await call(host, 'save_draft_list', mine.id, [1]);
        await call(host, 'update_league_settings', league.id, JSON.stringify({ pool_limit: null }));
        await call(host, 'run_autodraft_now', league.id);
        expect(await roster(t.db, mine)).toContain(1);
    });
});

describe('saving it', () => {
    it('can change until the draft starts', async () => {
        const { league, mine } = await setUp(LIVE);
        await save(host, mine, [1, 2]);
        await save(host, mine, [2]);
        await call(host, 'live_draft_start', league.id);
        await expect(save(host, mine, [])).rejects.toThrow('The draft has started');
        const auto = await setUp();
        await call(host, 'run_autodraft_now', auto.league.id);
        await expect(save(host, auto.mine, [1])).rejects.toThrow('The draft has started');
    });

    it('is only for leftover leagues that draft here', async () => {
        await expect(save(host, (await setUp({ pool_limit: null })).mine, [1])).rejects.toThrow('isn’t a leftover league'.replace('’', "'"));
        await expect(save(host, (await setUp({ draft_style: 'previously_drafted' })).mine, [1])).rejects.toThrow('drafts somewhere else');
    });

    it('is refused when it could leave someone without a pick, but names can always come off', async () => {
        const { league, mine } = await setUp({ max_teams: 4 });
        const all = (await t.db.query('select id::int from gymnasts where active order by id')).rows.map((r) => r.id);
        await expect(save(host, mine, all.slice(0, all.length - 19))).rejects.toThrow('your draft pool has 19 gymnasts. A league of 4 teams needs 20');
        expect(await t.value('select count(*)::int from elsewhere_gymnasts where league_member_id = $1', [mine.id])).toBe(0);
        const fits = all.slice(0, all.length - 20);
        await save(host, mine, fits);
        await t.db.query('update leagues set max_teams = 6 where id = $1', [league.id]);
        await save(host, mine, fits.slice(1));
        await expect(save(host, mine, fits)).rejects.toThrow('paste fewer names');
        const schools = await setUp({ pool_limit: 'one_per_school+leftovers' });
        await expect(save(host, schools.mine, all.filter((id: number) => id % 10 !== 0 && id % 10 < 7))).rejects.toThrow('enough schools');
    });
});

describe('when the league changes after it’s saved', () => {
    for (const settings of [{}, LIVE])
        it(`drops a list that’s become too long, so nobody ends up with an empty team (${'draft_style' in settings ? 'live draft' : 'autodraft'})`, async () => {
            const { league, mine, theirs } = await setUp(settings);
            const all = (await t.db.query('select id::int from gymnasts where active order by id')).rows.map((r) => r.id);
            await save(host, mine, all.slice(0, 280));
            await save(player, theirs, [1]);
            await call(host, 'update_league_settings', league.id, JSON.stringify({ pool_limit: `only:${all.slice(0, 40).join(',')}+leftovers` }));
            if ('draft_style' in settings) {
                await call(host, 'live_draft_start', league.id);
                for (const p of [host, player]) await call(p, 'live_draft_set_autopick', league.id, true);
                await t.setNow('2026-12-30T17:30:00Z');
                await t.value('select process_live_drafts()');
            } else await call(host, 'run_autodraft_now', league.id);
            expect(await roster(t.db, mine)).toHaveLength(5);
            expect(await roster(t.db, theirs)).toHaveLength(5);
            expect(await roster(t.db, theirs)).not.toContain(1);
        });
});

describe('who can see and change it', () => {
    it('is only the player, not the host or anyone logged out', async () => {
        const { mine, theirs } = await setUp();
        await save(player, theirs, [1, 2]);
        const read = (who: Person | null) => t.as(who, 'select gymnast_ids from elsewhere_gymnasts');
        expect(await read(player)).toHaveLength(1);
        expect(await read(host)).toEqual([]);
        await expect(read(null)).rejects.toThrow('permission denied');
        await expect(save(host, theirs, [3])).rejects.toThrow("That isn't your team");
        await expect(save(null, mine, [3])).rejects.toThrow('permission denied');
        for (const fn of [`elsewhere_problem(${mine.id}, 2)`, 'drop_long_elsewhere_lists(1)']) await expect(t.as(host, `select ${fn}`)).rejects.toThrow('permission denied');
        for (const sql of ['delete from elsewhere_gymnasts', "update elsewhere_gymnasts set gymnast_ids = '{3}'", `insert into elsewhere_gymnasts (league_member_id, league_id, user_id, gymnast_ids) select id, league_id, user_id, '{3}' from league_members where id = ${theirs.id}`])
            await expect(t.as(player, sql)).rejects.toThrow('permission denied');
    });

    it('goes with the team, and a copy of the league has it', async () => {
        const { league, mine, theirs } = await setUp();
        await save(player, theirs, [1, 2]);
        await save(host, mine, [3]);
        await t.db.query('select league_backups.take($1)', [league.id]);
        await t.db.query('delete from league_members where id = $1', [theirs.id]);
        const saved = () => t.value('select count(*)::int from elsewhere_gymnasts where league_id = $1', [league.id]);
        expect(await saved()).toBe(1);
        await t.db.query('select league_backups.restore($1)', [league.id]);
        expect(await saved()).toBe(2);
    });
});

// Last, because it changes the database for every test after it.
it('undo puts everything back as it was', async () => {
    const file = (name: string) => t.db.query(readFileSync(new URL(`../../db/migrations/20270417_drafted_elsewhere${name}.sql`, import.meta.url), 'utf8'));
    const rules = async () => (await t.db.query(`select p.oid::regprocedure::text as fn, pg_get_functiondef(p.oid) as def from pg_proc p where pronamespace in ('public'::regnamespace, 'league_backups'::regnamespace) and prokind = 'f' order by 1`)).rows;
    const after = await rules();
    await file('_UNDO');
    const before = await rules();
    expect(before.filter((r) => /elsewhere/.test(r.def))).toEqual([]);
    expect(before).toHaveLength(after.length - 3);
    await file('');
    expect(await rules()).toEqual(after);
});
