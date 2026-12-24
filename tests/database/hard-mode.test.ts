import { beforeEach, expect, it } from 'vitest';
import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person;
const call = async (who: Person, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const change = (league: any, on: boolean, who = host) => call(who, 'update_league_settings', league.id, JSON.stringify({ hard_mode: on }));

beforeEach(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
});

async function setUp(settings: object) {
    const league = await addLeague(t.db, host, { draft_order: 'fixed', ...settings });
    return { league, other: await addTeam(t.db, league, await addPlayer(t.db)) };
}
/** What someone with no list gets in an ordinary league: the best averages. */
const BEST = [1, 3, 5, 7, 9];

it('autodraft: your list still counts, and without one you get healthy gymnasts at random', async () => {
    const { league, other } = await setUp({ draft_style: 'autodraft', hard_mode: true, roster_size: 20 });
    await call(other.player, 'save_draft_list', other.id, [20, 40, 60]);
    await call(host, 'run_autodraft_now', league.id);
    const mine = await roster(t.db, league.host);
    // The host picks first and at random, so now and then takes one of these before the list gets to it.
    const left = [20, 40, 60].filter((id) => !mine.includes(id));
    expect((await roster(t.db, other)).slice(0, left.length)).toEqual(left);
    expect(mine).toHaveLength(20);
    expect(mine.slice(0, 5)).not.toEqual(BEST);
    expect(await t.value("select count(*)::int from gymnasts where id = any($1) and injury_status <> 'healthy'", [mine])).toBe(0);
});

it('live draft: autopick without a list is random too', async () => {
    const { league } = await setUp({ draft_style: 'live', hard_mode: true, roster_size: 10 });
    await call(host, 'live_draft_start', league.id);
    await call(host, 'live_draft_set_autopick', league.id, true);
    for (let i = 1; i <= 25; i++) {
        await t.setNow(new Date(Date.parse('2026-12-28T17:00:00Z') + i * 90_000).toISOString());
        await call(host, 'live_draft_sync', league.id).catch(() => {});
        await t.value('select process_live_drafts()');
    }
    const mine = await roster(t.db, league.host);
    expect(mine.length).toBeGreaterThan(3);
    expect(mine.slice(0, 4)).not.toEqual(BEST.slice(0, 4));
});

it('only the host changes it, League History says so, and it locks when the draft starts', async () => {
    const { league, other } = await setUp({ draft_style: 'live' });
    const now = () => t.value('select hard_mode from leagues where id = $1', [league.id]);
    expect(await now()).toBe(false);
    await expect(change(league, true, other.player)).rejects.toThrow(/Only the league host/);
    await change(league, true);
    expect(await now()).toBe(true);
    const { rows } = await t.db.query("select changes from league_transactions where league_id = $1 and kind = 'rules'", [league.id]);
    expect(rows[0].changes).toEqual([{ what: 'hard_mode', from: false, to: true }]);
    await call(host, 'live_draft_start', league.id);
    await expect(change(league, false)).rejects.toThrow(/draft has started/);
    const auto = await setUp({ draft_style: 'autodraft', hard_mode: true });
    await call(host, 'run_autodraft_now', auto.league.id);
    await expect(change(auto.league, false)).rejects.toThrow(/draft has started/);
});

it('a league that drafts somewhere else can’t have it', async () => {
    const { league } = await setUp({ draft_style: 'previously_drafted' });
    await expect(change(league, true)).rejects.toThrow(/leagues_hard_mode_drafts_here/);
});
