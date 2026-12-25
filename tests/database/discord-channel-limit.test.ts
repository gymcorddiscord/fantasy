import { beforeEach, expect, it } from 'vitest';
import { addLeague, addPlayer } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person;
let made = 0;
const start = (who: Person, test: boolean, id: number) =>
    t.value('select discord_begin_post($1, $2, $3, $4, $5, true, 8, null)', [id, who.id, test, 'Fun', 'Normal']);
/** Posts a new league, gives it a channel as the bot would, then deletes it. */
async function postAndDelete(who: Person, test: boolean) {
    const name = `Probe ${++made}`;
    const l: any = await addLeague(t.db, who, { name, draft_style: 'previously_drafted', max_teams: 8 });
    await start(who, test, l.id);
    await t.db.query(`update league_discord set channel_id = '7', busy_since = null where league_id = $1`, [l.id]);
    await t.as(who, 'select delete_league($1, $2)', [l.id, name]);
}

beforeEach(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    await t.db.query('delete from leagues');
    await t.db.query('delete from league_discord_channels');
    await t.db.query(`update discord_settings set live_on = true, test_on = true, live_channel_id = '1', posts_per_day = 60`);
    host = await addPlayer(t.db, 'Host');
});

it('stops at 5 a day, also after deleting leagues or saying it’s the test site', async () => {
    await postAndDelete(host, false);
    for (let i = 0; i < 4; i++) await postAndDelete(host, true);
    await expect(postAndDelete(host, true)).rejects.toThrow('reached that limit. You can post again in about 24 hours.');
    await expect(postAndDelete(host, false)).rejects.toThrow('reached that limit. You can post again in about 24 hours.');
});

it('trying the same league again doesn’t count', async () => {
    const l: any = await addLeague(t.db, host, { draft_style: 'previously_drafted', max_teams: 8 });
    for (let i = 0; i < 5; i++) {
        await start(host, false, l.id);
        await t.db.query('update league_discord set busy_since = null');
    }
});

it('stops at 20 a day in all', async () => {
    for (let i = 0; i < 20; i++) await t.db.query('insert into league_discord_channels (league_id, host_id) values ($1, gen_random_uuid())', [9000 + i]);
    await expect(postAndDelete(host, false)).rejects.toThrow('taking a break');
});

it('changing a post that’s already up never counts', async () => {
    const l: any = await addLeague(t.db, host, { draft_style: 'previously_drafted', max_teams: 8 });
    await start(host, false, l.id);
    await t.db.query(`update league_discord set busy_since = null, post_message_id = '5' where league_id = $1`, [l.id]);
    await t.db.query('delete from league_discord_channels');
    for (let i = 0; i < 3; i++) await postAndDelete(host, false);
    await start(host, false, l.id);
});

it('other site admins stop at 5 too', async () => {
    const admin = await addPlayer(t.db, 'Admin', { admin: true });
    for (let i = 0; i < 5; i++) await postAndDelete(admin, false);
    await expect(postAndDelete(admin, false)).rejects.toThrow('reached that limit');
});

it('site admins trying things out don’t use up everyone’s share', async () => {
    const admin = await addPlayer(t.db, 'Admin', { admin: true });
    for (let i = 0; i < 20; i++) await t.db.query('insert into league_discord_channels (league_id, host_id) values ($1, $2)', [9000 + i, admin.id]);
    await postAndDelete(host, false);
});
