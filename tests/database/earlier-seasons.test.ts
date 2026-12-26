import { beforeAll, expect, it } from 'vitest';
import { addPlayer } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let member: Person, stranger: Person;
const read = (who: Person | null) => t.as(who, 'select gymnast_id::int, season_year from gymnast_earlier_seasons');

beforeAll(async () => {
    member = await addPlayer(t.db, 'Member');
    stranger = await addPlayer(t.db, 'Stranger', { member: false });
    await t.db.query(`update membership_settings set live_mode = 'on', test_mode = 'on'`);
});

it('only signed-in members can read an earlier season, and nobody can change one from the site', async () => {
    await t.db.query(`insert into gymnast_earlier_seasons values (1, 2025, null, 10, '{}', '[]')`);
    expect(await read(member)).toEqual([{ gymnast_id: 1, season_year: 2025 }]);
    expect(await read(stranger)).toEqual([]);
    expect(await read(null)).toEqual([]);
    for (const who of [member, null]) {
        await expect(t.as(who, 'update gymnast_earlier_seasons set team_meets = 1')).rejects.toThrow('permission denied');
        await expect(t.as(who, `insert into gymnast_earlier_seasons values (2, 2025, null, 10, '{}', '[]')`)).rejects.toThrow('permission denied');
        await expect(t.as(who, 'delete from gymnast_earlier_seasons')).rejects.toThrow('permission denied');
    }
});

it('never reaches the scores, averages or NQS that drafts and teams use', async () => {
    const { rows } = await t.db.query(`select distinct c.relname from pg_depend d join pg_rewrite r on r.oid = d.objid join pg_class c on c.oid = r.ev_class
        where d.refobjid = 'gymnast_earlier_seasons'::regclass and c.relname <> 'gymnast_earlier_seasons'`);
    expect(rows).toEqual([]);
    expect(await t.value(`select count(*)::int from pg_proc where prosrc ilike '%gymnast_earlier_seasons%'`)).toBe(0);
});
