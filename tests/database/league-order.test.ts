import { beforeAll, expect, it } from 'vitest';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let me: Person, host: Person, mine: number[], hosts: number;
const save = (who: Person | null, ids: number[] | null) => t.as(who, 'select set_league_order($1)', [ids]);
const order = async (who: Person) => (await t.db.query('select id from league_members where user_id = $1 order by my_order nulls first, id desc', [who.id])).rows.map((r) => Number(r.id));

beforeAll(async () => {
    me = await addPlayer(t.db, 'Me');
    host = await addPlayer(t.db, 'Host');
    mine = [];
    for (let i = 0; i < 3; i++) {
        const league = await addLeague(t.db, host);
        if (i === 0) hosts = league.host.id;
        mine.push((await addTeam(t.db, league, me)).id);
    }
});

it('keeps your order, and a league joined later goes on top', async () => {
    const [a, b, c] = mine;
    expect(await order(me)).toEqual([c, b, a]);
    await save(me, [c, a, b]);
    expect(await order(me)).toEqual([c, a, b]);
    const later = await addTeam(t.db, await addLeague(t.db, host), me);
    expect(await order(me)).toEqual([later.id, c, a, b]);
    await save(me, [later.id, b, c, a]);
    expect(await order(me)).toEqual([later.id, b, c, a]);
});

it('never touches anyone else’s leagues', async () => {
    await save(me, [hosts, mine[0], 999999, mine[1], mine[2]]);
    expect(await t.value('select my_order from league_members where id = $1', [hosts])).toBeNull();
    // The league left off the list counts as new, so it goes on top.
    expect((await order(me)).slice(1)).toEqual(mine);
    await expect(save(null, mine)).rejects.toThrow(/permission denied/);
    // The column can't be written directly, not even on your own team.
    await expect(t.as(me, 'update league_members set my_order = 1 where id = $1', [mine[0]])).rejects.toThrow(/permission denied/);
});

it('copes with an empty list and refuses a huge one', async () => {
    const before = await order(me);
    await save(me, []);
    await save(me, null);
    expect(await order(me)).toEqual(before);
    await expect(save(me, Array.from({ length: 501 }, (_, i) => i))).rejects.toThrow(/too many/);
});
