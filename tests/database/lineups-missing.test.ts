import { beforeEach, describe, expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
/** Hours before Week 4 locks (Fri, Jan 29, 9 AM Eastern). Below zero is after. */
const before = (hours: number) => t.setNow(new Date(Date.UTC(2027, 0, 29, 14) - hours * 3600e3).toISOString());
const missing = async (who: Person | null, id = league.id) => (await t.as(who, 'select teams_without_lineup($1)::int as id', [id])).map((r: any) => r.id).sort();
let host: Person, player: Person, league: any, team: any;

beforeEach(async () => {
    host = await addPlayer(t.db, 'Host');
    player = await addPlayer(t.db, 'Player');
    league = await addLeague(t.db, host);
    team = await addTeam(t.db, league, player);
    await addGymnasts(t.db, league.host, [11, 12]);
    await addGymnasts(t.db, team, [21, 22]);
    await before(24);
});

describe('who still needs a lineup', () => {
    it('is only told in the last 2 days before the lock', async () => {
        await before(49);
        expect(await missing(player)).toEqual([]);
        await before(47);
        expect(await missing(player)).toEqual([league.host.id, team.id].sort());
        await before(-1);
        expect(await missing(player)).toEqual([]);
    });

    it('one gymnast on one event is enough, and other weeks don\u2019t count', async () => {
        await putUp(t.db, team, 5, 'vault', [21]);
        await putUp(t.db, team, 3, 'vault', [21]);
        expect(await missing(host)).toContain(team.id);
        await putUp(t.db, team, 4, 'beam', [21]);
        expect(await missing(host)).toEqual([league.host.id]);
    });

    it('works the same in Versus and Duel, and skips a host who doesn\u2019t play and teams without gymnasts', async () => {
        for (const settings of [{ format: 'duel' }, { format: 'versus', side_names: ['Sun', 'Moon'] }]) {
            const l = await addLeague(t.db, await addPlayer(t.db, 'Host'), settings);
            const [a, empty] = [await addTeam(t.db, l, player), await addTeam(t.db, l, host)];
            await addGymnasts(t.db, a, [1, 2]);
            await t.db.query('delete from league_members where id = $1', [l.host.id]);
            await t.db.query(`insert into league_members (league_id, user_id, team_name, is_playing) values ($1, $2, 'League host', false)`, [l.id, l.commissioner_id]);
            expect(await missing(host, l.id)).toEqual([a.id]);
            expect(await missing(host, l.id)).not.toContain(empty.id);
        }
    });

    it('starts with the league\u2019s own first week', async () => {
        await t.db.query('update leagues set first_week = 5 where id = $1', [league.id]);
        expect(await missing(player)).toEqual([]);
    });

    it('stays inside the league, and picks stay hidden', async () => {
        const outsider = await addPlayer(t.db, 'Outsider');
        expect(await missing(outsider)).toEqual([]);
        await expect(missing(null)).rejects.toThrow(/permission denied/);
        await putUp(t.db, team, 4, 'vault', [21]);
        expect(await t.as(host, 'select * from lineup_selections where league_member_id = $1 and week_number = 4', [team.id])).toEqual([]);
    });

    it('someone who left the Discord server is told nothing', async () => {
        const mode = await t.value('select membership_mode()');
        await t.db.query('update discord_membership set is_member = false where user_id = $1', [player.id]);
        if (mode === 'on') expect(await missing(player)).toEqual([]);
        expect(await missing(host)).toHaveLength(2);
    });

    it('test dates can\u2019t look ahead in a real league', async () => {
        await before(24 * 6);
        await t.as(player, `select set_time_travel(now() + interval '5 days')`, [], { testSite: true });
        const early = () => t.as(player, 'select teams_without_lineup($1)', [league.id], { testSite: true });
        expect(await t.as(player, 'select app_now() - now() > interval \'4 days\' as moved', [], { testSite: true })).toEqual([{ moved: true }]);
        expect(await early()).toEqual([]);
        await before(24);
        await t.as(player, `select set_time_travel(null)`, [], { testSite: true });
        expect(await early()).toHaveLength(2);
    });

    it('stops at the lock after the clocks change too', async () => {
        const lock = Date.UTC(2027, 2, 19, 13); // Week 11, 9 AM daylight time
        await t.setNow(new Date(lock - 60e3).toISOString());
        expect(await missing(player)).toHaveLength(2);
        await t.setNow(new Date(lock + 30 * 60e3).toISOString());
        expect(await missing(player)).toEqual([]);
    });

    it('is quiet once the season is over', async () => {
        await t.db.query('delete from ncaa_meet_teams where meet_id in (select id from ncaa_meets where week_number = 4 and season_year = 2027)');
        await t.db.query('delete from ncaa_meets where week_number = 4 and season_year = 2027');
        expect(await missing(player)).toEqual([]);
    });
});
