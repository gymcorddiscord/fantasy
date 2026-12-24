import { beforeAll, expect, it } from 'vitest';
import { addPlayer } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let member: Person, stranger: Person;
const read = (who: Person | null) => t.as(who, 'select gymnast_id::int, home_state from gymnast_facts');

beforeAll(async () => {
    member = await addPlayer(t.db, 'Member');
    stranger = await addPlayer(t.db, 'Stranger', { member: false });
    await t.db.query(`update membership_settings set live_mode = 'on', test_mode = 'on'`);
    await t.db.query(`insert into gymnast_facts (gymnast_id, home_state) values (1, 'Ohio')`);
});

it('only signed-in members can read where gymnasts are from', async () => {
    expect(await read(member)).toEqual([{ gymnast_id: 1, home_state: 'Ohio' }]);
    expect(await read(stranger)).toEqual([]);
    expect(await read(null)).toEqual([]);
});

it('nobody can change it from the site', async () => {
    for (const who of [member, null]) {
        await expect(t.as(who, `update gymnast_facts set home_state = 'Iowa'`)).rejects.toThrow('permission denied');
        await expect(t.as(who, `insert into gymnast_facts (gymnast_id) values (2)`)).rejects.toThrow('permission denied');
        await expect(t.as(who, 'delete from gymnast_facts')).rejects.toThrow('permission denied');
    }
});

it('takes a state or a country, not both', async () => {
    await expect(t.db.query(`insert into gymnast_facts (gymnast_id, home_state, home_country) values (3, 'Ohio', 'Canada')`)).rejects.toThrow('check constraint');
});
