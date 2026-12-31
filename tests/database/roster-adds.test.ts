import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person, bo: Person, league: any, a: any, b: any;
const ADD = 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, $3)';

async function setUp(patch: object = {}) {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
    bo = await addPlayer(t.db, 'Bo');
    league = await addLeague(t.db, host, { draft_style: 'previously_drafted', trade_mode: 'waiver', ...patch });
    a = league.host;
    b = await addTeam(t.db, league, bo);
    await addGymnasts(t.db, a, [1, 2, 3]);
    await addGymnasts(t.db, b, [4, 5, 6]);
    await t.setNow('2027-01-11T17:00:00Z');
}

/** Drops her the way a waiver run or an approved trade does, and has Bo ask for her before that's saved. */
async function meanwhile(from: any, gymnast: number, end = 'commit', into = league.id) {
    await t.db.query('begin');
    await t.db.query(`select set_config('gymcord.privileged', 'on', true)`);
    await t.db.query('delete from roster_gymnasts where league_member_id = $1 and gymnast_id = $2', [from.id, gymnast]);
    const adding = t.together([{ who: bo, sql: ADD, params: [into, b.id, gymnast] }]);
    await new Promise((done) => setTimeout(done, 400));
    await t.db.query(end);
    const [r] = await adding;
    return r.status === 'rejected' ? String(r.reason) : 'added';
}

it('nobody gets a gymnast at the moment another team drops her', async () => {
    await setUp();
    expect(await meanwhile(a, 1)).toMatch('Rosters are locked for the season');
    expect(await roster(t.db, b)).toHaveLength(3);
});

it('nobody keeps a gymnast their own trade drops', async () => {
    await setUp();
    expect(await meanwhile(b, 4)).toMatch('Rosters are locked for the season');
    expect(await roster(t.db, b)).toHaveLength(2);
});

it('naming another league doesn’t get around the wait', async () => {
    await setUp();
    const other = await addLeague(t.db, host, { draft_style: 'previously_drafted' });
    expect(await meanwhile(b, 4, 'commit', other.id)).toMatch('That team is not in this league');
    expect(await roster(t.db, b)).toHaveLength(2);
    await expect(t.as(bo, ADD, [other.id, b.id, 5])).rejects.toThrow('That team is not in this league');
});

it('a full team stays full', async () => {
    await setUp({ trade_mode: 'no_trades', late_roster_adds: true, roster_size: 5 });
    await addGymnasts(t.db, b, [7, 8]);
    expect(await meanwhile(a, 1)).toMatch('Roster is full');
});

it('a drop that doesn’t go through changes nothing', async () => {
    await setUp();
    expect(await meanwhile(a, 1, 'rollback')).toMatch('Rosters are locked for the season');
    expect(await meanwhile(b, 4, 'rollback')).toMatch(/duplicate key/);
    expect(await roster(t.db, a)).toHaveLength(3);
    expect(await roster(t.db, b)).toHaveLength(3);
});

it('two saves of a roster order at once both go through', async () => {
    await setUp();
    const save = (ids: number[]) => ({
        who: bo,
        sql: `insert into roster_gymnasts (league_id, league_member_id, gymnast_id, sort_order) select $1, $2, g, i from unnest($3::bigint[]) with ordinality u(g, i)
              on conflict (league_id, gymnast_id) do update set league_id = excluded.league_id, league_member_id = excluded.league_member_id, gymnast_id = excluded.gymnast_id, sort_order = excluded.sort_order`,
        params: [league.id, b.id, ids]
    });
    for (let i = 0; i < 40; i++) {
        const both = await t.together([save([4, 5, 6]), save([4, 5, 6])]);
        expect(both.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
    }
});

it('pasting a list skips gymnasts who are taken', async () => {
    await setUp({ roster_size: 5 });
    await t.setNow('2026-12-28T17:00:00Z');
    const got = await t.as(bo, `insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, 1), ($1, $2, 7), ($1, $2, 8) on conflict (league_id, gymnast_id) do nothing returning gymnast_id::int as g`, [league.id, b.id]);
    expect(got.map((r: any) => r.g)).toEqual([7, 8]);
});

it('an open spot can still be filled, and a new order still saves', async () => {
    await setUp({ trade_mode: 'no_trades', late_roster_adds: true });
    await t.as(bo, ADD, [league.id, b.id, 9]);
    await t.as(bo, `insert into roster_gymnasts (league_id, league_member_id, gymnast_id, sort_order) values ($1, $2, 9, 1), ($1, $2, 4, 2), ($1, $2, 5, 3), ($1, $2, 6, 4)
                    on conflict (league_id, gymnast_id) do update set sort_order = excluded.sort_order`, [league.id, b.id]);
    expect((await t.db.query('select gymnast_id::int as g from roster_gymnasts where league_member_id = $1 order by sort_order', [b.id])).rows.map((r: any) => r.g)).toEqual([9, 4, 5, 6]);
});

it('can be taken back', async () => {
    const file = (f: string) => t.db.query(readFileSync(new URL(`../../db/migrations/20270426_roster_adds${f}.sql`, import.meta.url), 'utf8'));
    await file('_UNDO');
    await setUp();
    expect(await meanwhile(a, 1)).toBe('added'); // what it's for
    await file('');
});
