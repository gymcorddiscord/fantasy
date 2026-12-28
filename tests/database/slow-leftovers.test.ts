import { expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
const call = async (who: Person, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;

it('a slow leftover draft refuses her, and every automatic pick skips other teams', async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    const [host, jo] = [await addPlayer(t.db, 'Host'), await addPlayer(t.db, 'Jo')];
    const other = await addLeague(t.db, host, { draft_style: 'previously_drafted', roster_size: 10 });
    await addGymnasts(t.db, other.host, [1, 2, 3, 4, 5]);
    await addGymnasts(t.db, await addTeam(t.db, other, jo), [6, 7, 8, 9, 10]);
    const l = await addLeague(t.db, host, { draft_style: 'live', draft_order: 'fixed', random_draft_order: false, roster_size: 5, slow_draft: true, pool_limit: 'leftovers', autodraft_start_at: '2026-12-28T17:01:00Z' });
    const theirs = await addTeam(t.db, l, jo);
    await call(host, 'save_draft_list', l.host.id, [1, 7]);
    await call(jo, 'save_draft_list', theirs.id, [6, 2]);
    await t.setNow('2026-12-28T17:01:30Z');
    await t.value('select process_live_drafts()');
    expect(await t.value('select phase || slow::text from live_drafts where league_id = $1', [l.id])).toBe('livetrue');
    await expect(call(host, 'live_draft_pick', l.id, 0, 1)).rejects.toThrow(/leftover league/);
    let at = Date.parse('2026-12-28T17:01:30Z');
    for (let i = 0; i < 40 && (await t.value('select phase from live_drafts where league_id = $1', [l.id])) === 'live'; i++) {
        at += 13 * 3600e3;
        await t.setNow(new Date(at).toISOString());
        await t.value('select process_live_drafts()');
    }
    const [a, b] = [await roster(t.db, l.host), await roster(t.db, theirs)];
    expect([a.length, b.length]).toEqual([5, 5]);
    expect([a[0], b[0]]).toEqual([7, 2]);
    expect(a.some((g: number) => g <= 5)).toBe(false);
    expect(b.some((g: number) => g >= 6 && g <= 10)).toBe(false);
});
