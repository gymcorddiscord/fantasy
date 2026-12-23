import { beforeEach, expect, it } from 'vitest';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person;
const call = async (who: Person, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;

async function live(settings: object, players = 5) {
    const league = await addLeague(t.db, host, { draft_style: 'live', draft_order: 'snake', ...settings });
    const teams = [league.host];
    for (let i = 0; i < players; i++) teams.push(await addTeam(t.db, league, await addPlayer(t.db)));
    return { league, ids: teams.map((x) => x.id) };
}
beforeEach(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
});

it('a live draft draws the team order when it starts, with everyone in it', async () => {
    const orders = new Set<string>();
    for (let i = 0; i < 4; i++) {
        const { league, ids } = await live({ random_draft_order: true });
        expect((await call(host, 'live_draft_sync', league.id)).random).toBe(true);
        const { teams } = await call(host, 'live_draft_start', league.id);
        expect([...teams].sort((a, b) => a - b)).toEqual(ids);
        // Starting again doesn't draw again.
        expect((await call(host, 'live_draft_start', league.id)).teams).toEqual(teams);
        const saved = await t.db.query('select id from league_members where league_id = $1 order by draft_position', [league.id]);
        expect(saved.rows.map((r: any) => Number(r.id))).toEqual(teams);
        orders.add(teams.map((x: number) => ids.indexOf(x)).join());
    }
    expect(orders.size).toBeGreaterThan(1);
});

it('without it, teams go in the order they joined, or the one the host set', async () => {
    const { league, ids } = await live({});
    expect((await call(host, 'live_draft_start', league.id)).teams).toEqual(ids);
    const other = await live({ random_draft_order: true });
    const mine = [...other.ids].reverse();
    const v = await call(host, 'live_draft_settings', other.league.id, mine);
    expect([v.random, v.teams]).toEqual([false, mine]);
    expect((await call(host, 'live_draft_start', other.league.id)).teams).toEqual(mine);
});

it('the host can turn it on until the draft starts, and no one else can', async () => {
    const { league } = await live({});
    await expect(call(await addPlayer(t.db), 'use_random_draft_order', league.id)).rejects.toThrow(/league host/);
    await call(host, 'use_random_draft_order', league.id);
    expect((await call(host, 'live_draft_sync', league.id)).random).toBe(true);
    await call(host, 'live_draft_start', league.id);
    await expect(call(host, 'use_random_draft_order', league.id)).rejects.toThrow(/hasn't started/);
});
