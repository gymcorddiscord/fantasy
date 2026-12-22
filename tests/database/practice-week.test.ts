import { beforeEach, describe, expect, it } from 'vitest';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person, player: Person;
beforeEach(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
    player = await addPlayer(t.db, 'Player');
});

/** One vault score a week for each team, set directly: gymnast 201 is the host's, 202 the player's. */
async function leagueWith(scores: { host: number[]; player: number[] }, settings = {}) {
    const league = await addLeague(t.db, host, settings);
    const team = await addTeam(t.db, league, player);
    for (const [m, g, list] of [[league.host, 201, scores.host], [team, 202, scores.player]] as const) {
        await t.db.query('insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, $3)', [league.id, m.id, g]);
        for (const [i, s] of list.entries()) {
            await t.db.query(`update scores set score = $1 where gymnast_id = $2 and event = 'vault' and season_year = 2027 and week_number = $3`, [s, g, i + 1]);
            await t.db.query(`insert into lineup_selections (league_id, league_member_id, gymnast_id, event, season_year, week_number) values ($1, $2, $3, 'vault', 2027, $4)`, [league.id, m.id, g, i + 1]);
        }
    }
    const order = async () => ((await t.value('select waiver_base_order($1)', [league.id])) as any[]).map((id) => (Number(id) === team.id ? 'player' : 'host'));
    return { league, team, order };
}
const TUESDAY_AFTER_WEEK = (w: number) => new Date(Date.UTC(2027, 0, 12 + (w - 1) * 7, 17)).toISOString();

describe('waiver order with a practice week and a dropped week', () => {
    it('ignores the practice week, so the last team in the draft order goes first', async () => {
        const { order, league } = await leagueWith({ host: [5], player: [9] });
        await t.setNow(TUESDAY_AFTER_WEEK(1));
        expect(await order()).toEqual(['player', 'host']);
        await t.db.query('update leagues set practice_and_drop = false where id = $1', [league.id]);
        expect(await order()).toEqual(['host', 'player']);
    });
    it('drops each team’s lowest finished week, but not the one being played', async () => {
        // Finished weeks 2 and 3: host keeps 9, player keeps 8. The host's 1 in Week 4 is still being played, so it only adds.
        const { order } = await leagueWith({ host: [5, 9, 2, 1], player: [5, 8, 7.5, 1] });
        await t.setNow(TUESDAY_AFTER_WEEK(4));
        expect(await order()).toEqual(['player', 'host']);
        // Without the drop the host would be lowest.
        await t.db.query('update leagues set practice_and_drop = false');
        expect(await order()).toEqual(['host', 'player']);
    });
    it('treats an empty setting, as in an old league copy, as on', async () => {
        const { order, league } = await leagueWith({ host: [5], player: [9] });
        await t.db.query('update leagues set practice_and_drop = null where id = $1', [league.id]);
        await t.setNow(TUESDAY_AFTER_WEEK(1));
        expect(await order()).toEqual(['player', 'host']);
    });
    it('starts from the league’s own first week', async () => {
        // First week 2: Week 1 never counts, Week 2 is practice, and Weeks 3 and 4 have finished.
        const { order } = await leagueWith({ host: [9, 9, 8, 3, 0], player: [1, 1, 7, 7, 0] }, { first_week: 2 });
        await t.setNow(TUESDAY_AFTER_WEEK(5));
        expect(await order()).toEqual(['player', 'host']);
        await t.db.query('update leagues set practice_and_drop = false');
        expect(await order()).toEqual(['player', 'host']);
        await t.db.query('update leagues set first_week = 3');
        expect(await order()).toEqual(['host', 'player']);
    });
    it('stops counting weeks when the season does', async () => {
        const { order } = await leagueWith({ host: [5, 9, 9], player: [5, 8, 8] });
        await t.setNow('2027-06-01T17:00:00Z');
        expect(await order()).toEqual(['player', 'host']);
    });
});

describe('the host’s switch', () => {
    const save = (who: Person, league: any, on: boolean) => t.as(who, 'select update_league_settings($1, $2)', [league.id, { practice_and_drop: on }]);
    it('is on for a new league, and only the host can change it', async () => {
        const { league } = await leagueWith({ host: [], player: [] });
        expect(await t.as(player, 'select practice_and_drop from leagues where id = $1', [league.id])).toEqual([{ practice_and_drop: true }]);
        await expect(save(player, league, false)).rejects.toThrow('Only the league host');
        await save(host, league, false);
        expect(await t.value('select practice_and_drop from leagues where id = $1', [league.id])).toBe(false);
        await t.as(host, 'select update_league_settings($1, $2)', [league.id, { name: 'New name' }]);
        expect(await t.value('select practice_and_drop from leagues where id = $1', [league.id])).toBe(false);
    });
    it('shows in League History', async () => {
        const { league } = await leagueWith({ host: [], player: [] });
        await save(host, league, false);
        expect(await t.value(`select changes from league_transactions where league_id = $1 and kind = 'rules'`, [league.id])).toEqual([{ what: 'practice_and_drop', from: true, to: false }]);
    });
});
