import { beforeEach, describe, expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person, player: Person, league: any, team: any;

const add = (who: Person, to: any, gymnast: number) => t.as(who, 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, $3)', [to.leagueId, to.id, gymnast]);
const drop = (who: Person, from: any, gymnast: number) => t.as(who, 'delete from roster_gymnasts where league_member_id = $1 and gymnast_id = $2', [from.id, gymnast]);
const lock = (who: Person, on = true) => t.as(who, 'select set_placeholders($1, $2)', [league.id, on]);
const LOCKED = 'The league host locked rosters';

async function setUp(settings = {}) {
    league = await addLeague(t.db, host, { draft_style: 'previously_drafted', trade_mode: 'none', ...settings });
    team = await addTeam(t.db, league, player);
    await addGymnasts(t.db, league.host, [1, 2, 3, 4, 5]);
    await addGymnasts(t.db, team, [11, 12, 13]);
}

beforeEach(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
    player = await addPlayer(t.db, 'Player');
    await setUp();
});

describe('placeholders for picks who aren’t on a roster', () => {
    it.each(['none', 'waiver', 'no_trades'])('keeps a short team as it is, host included (trades: %s)', async (trade_mode) => {
        await setUp({ trade_mode, late_roster_adds: true });
        await lock(host);
        await expect(add(player, team, 14)).rejects.toThrow(LOCKED);
        await expect(drop(player, team, 11)).rejects.toThrow(LOCKED);
        await expect(drop(host, league.host, 1)).rejects.toThrow(LOCKED);
        expect(await roster(t.db, team)).toEqual([11, 12, 13]);
        // Filling open spots after Week 1 stays off too.
        await t.setNow('2027-01-26T17:00:00Z');
        await expect(add(player, team, 14)).rejects.toThrow();
        expect(await roster(t.db, team)).toEqual([11, 12, 13]);
    });

    it('lets the host fix a team, and shows it in History', async () => {
        await lock(host);
        await t.as(host, 'select commissioner_roster_move($1, $2, $3)', [league.id, JSON.stringify([{ gymnast_id: 14, from_member_id: null, to_member_id: team.id }]), 'She committed after all']);
        expect(await roster(t.db, team)).toEqual([11, 12, 13, 14]);
        const changes = await t.value(`select changes from league_transactions where league_id = $1 and kind = 'rules'`, [league.id]);
        expect(changes).toEqual([{ what: 'placeholders', from: null, to: true }]);
    });

    it('can be turned off again until Week 1 locks', async () => {
        await lock(host);
        await lock(host, false);
        await add(player, team, 14);
        await t.setNow('2027-01-08T14:00:05Z');
        await expect(lock(host)).rejects.toThrow('Week 1 has locked');
    });

    it('is only for the host, and only for drafts held elsewhere', async () => {
        await expect(lock(player)).rejects.toThrow('Only the league host');
        await expect(t.as(null, 'select set_placeholders($1, true)', [league.id])).rejects.toThrow('permission denied');
        await t.as(player, 'update leagues set placeholders = true where id = $1', [league.id]).catch(() => {});
        expect(await t.value('select placeholders from leagues where id = $1', [league.id])).toBeNull();
        league = await addLeague(t.db, host, { draft_style: 'autodraft', autodraft_start_at: '2027-01-05T01:00:00Z' });
        await expect(lock(host)).rejects.toThrow('only for leagues that draft somewhere else');
    });

    it('doesn’t stop a player from leaving, or a team from changing hands', async () => {
        await lock(host);
        const other = await addPlayer(t.db, 'Other');
        await t.db.query('update league_members set user_id = $1 where id = $2', [other.id, team.id]);
        expect(await roster(t.db, team)).toEqual([11, 12, 13]);
        await t.as(other, 'delete from league_members where id = $1', [team.id]);
        expect(await roster(t.db, team)).toEqual([]);
    });
});
