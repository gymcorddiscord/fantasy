import { expect, it } from 'vitest';
import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
const call = async (who: Person, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const LIVE = { draft_style: 'live', draft_order: 'snake', roster_size: 5, up_count: 2, count_score: 1 };

async function alone(settings = {}) {
    await t.setNow('2026-12-28T17:00:00Z');
    const host = await addPlayer(t.db, 'Host');
    return { host, league: await addLeague(t.db, host, { ...LIVE, ...settings }) };
}

it.each(['snake', 'rotating', 'fixed'])('one team drafts its whole roster alone, %s order', async (draft_order) => {
    const { host, league } = await alone({ draft_order });
    await call(host, 'live_draft_start', league.id);
    for (let n = 0; n < 5; n++) await call(host, 'live_draft_pick', league.id, n, 200 + n);
    expect((await call(host, 'live_draft_sync', league.id)).phase).toBe('done');
    expect(await roster(t.db, league.host)).toEqual([200, 201, 202, 203, 204]);
    expect(await t.value('select autodraft_completed_at is not null from leagues where id = $1', [league.id])).toBe(true);
});

it('an autodraft runs for one team too', async () => {
    const { league } = await alone({ draft_style: 'autodraft', autodraft_start_at: '2026-12-28T16:59:00Z' });
    await t.value('select process_due_autodrafts()');
    expect(await roster(t.db, league.host)).toHaveLength(5);
});

it.each([
    ['versus', { side_names: ['Sun', 'Moon'] }],
    ['duel', {}]
])('%s still needs a second team', async (format, extra) => {
    const { host, league } = await alone({ format, ...extra });
    await expect(call(host, 'live_draft_start', league.id)).rejects.toThrow(/needs an even number of teams/);
});

it('Versus and Duel stay closed to one team right before Week 1, when uneven leagues may start', async () => {
    const { host, league } = await alone({ format: 'duel' });
    await t.setNow('2027-01-08T13:00:00Z');
    expect(await t.value('select draft_waits_for($1)', [league.id])).toBe(null);
    await expect(call(host, 'live_draft_start', league.id)).rejects.toThrow(/aren't enough teams/);
});

it('walking away pauses the draft after one automatic pick, and autopick you chose keeps going', async () => {
    const { host, league } = await alone();
    const start = Date.parse('2026-12-28T17:00:00Z');
    const later = async (seconds: number) => {
        await call(host, 'live_draft_sync', league.id); // the page is still open
        await t.setNow(new Date(start + seconds * 1000).toISOString());
        await t.value('select process_live_drafts()');
        return t.value('select n || case when paused_ms is null then \'\' else \' paused\' end from live_drafts where league_id = $1', [league.id]);
    };
    await call(host, 'live_draft_start', league.id);
    expect(await later(90)).toBe('1');
    expect(await later(180)).toBe('1 paused');
    expect(await later(600)).toBe('1 paused');
    await call(host, 'live_draft_pause', league.id, false);
    await call(host, 'live_draft_pick', league.id, 1, 200);
    // A pick of your own starts the count over.
    expect(await later(700)).toBe('3');
    await call(host, 'live_draft_set_autopick', league.id, true);
    await later(800);
    await later(900);
    expect(await roster(t.db, league.host)).toHaveLength(5);
});

it('a league where nobody plays can’t draft, and only the host starts a draft', async () => {
    const { host, league } = await alone();
    const jo = await addPlayer(t.db, 'Jo');
    await expect(call(jo, 'live_draft_start', league.id)).rejects.toThrow(/Only the league host/);
    await t.db.query('delete from league_members where id = $1', [league.host.id]);
    await t.db.query(`insert into league_members (league_id, user_id, team_name, is_playing) values ($1, $2, 'Host', false)`, [league.id, host.id]);
    await expect(call(host, 'live_draft_start', league.id)).rejects.toThrow(/aren't enough teams/);
    await addTeam(t.db, league, jo);
    await call(host, 'live_draft_start', league.id);
});

it('a team playing alone is never removed for missing lineups', async () => {
    const { league } = await alone();
    expect(await t.value('select removes_inactive_teams($1)', [league.id])).toBe(false);
});
