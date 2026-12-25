import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { useDatabase } from './db';

const t = useDatabase();
const sql = (name: string) => readFileSync(new URL(`../../db/migrations/${name}.sql`, import.meta.url), 'utf8');
const list = Array.from({ length: 90 }, (_, i) => 20 + i);
const LIMITS = [null, 'one_per_school', 'conference:Conference 1', 'freshmen+one_per_school', `only:${list.join(',')}`, `only:${list.join(',')}+one_per_school`];

/** The same league each time, with long lists that also name gymnasts outside the pool. Returns who each team got, in order. */
async function draft(style: string, limit: string | null): Promise<number[][]> {
    const host = await addPlayer(t.db, 'Host');
    const league = await addLeague(t.db, host, { draft_style: style, draft_order: 'snake', random_draft_order: false, pool_limit: limit, roster_size: 5, up_count: 3, count_score: 2 });
    const teams = [league.host, await addTeam(t.db, league, await addPlayer(t.db)), await addTeam(t.db, league, await addPlayer(t.db))];
    for (const [i, team] of teams.entries())
        await t.db.query('insert into draft_list_entries (league_member_id, gymnast_id, rank) select $1, id, row_number() over (order by (id * $2::int) % 211, id) from gymnasts where id <= 200', [team.id, 7 + i * 6]);
    if (style === 'autodraft') await t.as(host, 'select run_autodraft_now($1)', [league.id]);
    else {
        await t.as(host, 'select live_draft_start($1)', [league.id]);
        await t.db.query('insert into live_draft_seats (league_member_id, seen_at) select id, now() from league_members where league_id = $1 on conflict (league_member_id) do update set seen_at = now()', [league.id]);
        for (let i = 0; i < 15; i++) await t.db.query('select live_draft_autopick($1)', [league.id]);
    }
    const got = [];
    for (const team of teams) got.push((await t.db.query('select gymnast_id::int as id from roster_gymnasts where league_member_id = $1 order by id', [team.id])).rows.map((r: any) => r.id));
    await t.db.query('delete from leagues where id = $1', [league.id]);
    return got;
}

it('picks exactly who the slower version picked', async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    for (const style of ['autodraft', 'live']) {
        for (const limit of LIMITS) {
            const now = await draft(style, limit);
            expect(now.map((r) => r.length), `${style} ${limit}`).toEqual([5, 5, 5]);
            await t.db.query(sql('20270302_faster_drafts_UNDO'));
            const before = await draft(style, limit);
            await t.db.query(sql('20270302_faster_drafts'));
            expect(now, `${style} ${limit}`).toEqual(before);
        }
    }
}, 120_000);
