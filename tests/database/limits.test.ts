import { beforeAll, describe, expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person, player: Person, league: any, team: any;

beforeAll(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
    player = await addPlayer(t.db, 'Player');
    league = await addLeague(t.db, host);
    team = await addTeam(t.db, league, player, 'Beam Queens');
});

describe('one person can’t', () => {
    it('start more than 10 leagues a day', async () => {
        const start = (n: number) => t.as(player, `insert into leagues (name, join_code, commissioner_id) values ('League', $2, $1)`, [player.id, `LIMIT${n}`]);
        for (let n = 1; n <= 10; n++) await start(n);
        await expect(start(11)).rejects.toThrow('You can start 10 leagues a day');
        await t.setNow('2026-12-29T18:00:00Z');
        await start(12);
    });
});

describe('team names', () => {
    const rename = (name: string) => t.as(player, 'update league_members set team_name = $2 where id = $1 returning team_name', [team.id, name]);

    it('can use other languages, accents and emoji', async () => {
        for (const name of ['Équipe Élan', '体操チーム', 'टीम', 'فريق', '🤸‍♀️ Tumblers']) expect(await rename(name)).toHaveLength(1);
    });
    it('can’t be invisible, or pass for the host or another team', async () => {
        for (const name of ['\u200b', '\u2800', 'Abc\u202e']) await expect(rename(name), JSON.stringify(name)).rejects.toThrow(/team_name_readable/);
        await expect(rename('League host')).rejects.toThrow(/not_host_label/);
        await expect(rename('HOST TEAM')).rejects.toThrow(/league_id_team_name/);
    });
});

describe('daily league copies', () => {
    const read = (id: number) => t.value('select md5(league_backups.read_league($1)::text)', [id]);

    it('bring back a damaged league exactly, and leave others alone', async () => {
        const other = await addLeague(t.db, host);
        await addGymnasts(t.db, team, [11, 12, 13]);
        await t.db.query('select league_backups.take()');
        const before = await read(league.id);
        await t.db.query('delete from leagues where id = $1', [league.id]);
        await t.db.query(`update leagues set name = 'Changed since' where id = $1`, [other.id]);
        await t.db.query('select league_backups.restore($1)', [league.id]);
        expect(await read(league.id)).toBe(before);
        expect(await t.value('select name from leagues where id = $1', [other.id])).toBe('Changed since');
        expect(await t.value(`select count(*)::int from pg_trigger where tgenabled = 'D'`)).toBe(0);
    });
    it('cover every table that belongs to a league', async () => {
        const { rows } = await t.db.query(`
            select distinct c.conrelid::regclass::text as name from pg_constraint c
             where c.contype = 'f' and c.confrelid in ('leagues'::regclass, 'league_members'::regclass)
               and c.conrelid::regclass::text not in (select t from league_backups.tables())
               -- A copy could bring back a spec link that the host has turned off since.
               and c.conrelid <> 'draft_watch_links'::regclass`);
        expect(rows, 'add new league tables to league_backups.tables()').toEqual([]);
    });
    it('are out of reach for everyone who uses the site', async () => {
        await expect(t.as(host, 'select * from league_backups.copies')).rejects.toThrow(/permission denied/);
        await expect(t.as(host, 'select league_backups.restore($1)', [league.id])).rejects.toThrow(/permission denied/);
    });
});
