import { readFileSync } from 'node:fs';
import { beforeEach, expect, it } from 'vitest';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person, player: Person, league: any;
async function start(settings: object = {}, players = 2) {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
    league = await addLeague(t.db, host, settings);
    const teams = [league.host];
    for (let i = 0; i < players; i++) teams.push(await addTeam(t.db, league, (player = await addPlayer(t.db))));
    return teams;
}
const set = (who: Person | null, n: number | null) => t.as(who, 'select set_team_limit($1, $2)', [league.id, n]);
const max = () => t.value('select max_teams from leagues where id = $1', [league.id]);
const join = (who: Person) => t.as(who, `select * from join_league($1, 'New Team', '#dc2626', '#f5f5fa')`, [league.join_code]);

beforeEach(() => start());

it('only the host or a site admin can change it', async () => {
    for (const who of [player, await addPlayer(t.db, 'Stranger'), null]) await expect(set(who, 9)).rejects.toThrow(/Only the league host|permission denied/);
    expect(await max()).toBe(null);
    await set(await addPlayer(t.db, 'Admin', { admin: true }), 9);
    expect(await max()).toBe(9);
});

it('1 to 50, and never fewer than the teams already in', async () => {
    for (const n of [null, 0, 51]) await expect(set(host, n)).rejects.toThrow('between 1 and 50');
    await expect(set(host, 2)).rejects.toThrow('already has 3 teams');
    await set(host, 3);
    await expect(join(await addPlayer(t.db))).rejects.toThrow('This league is full');
    await set(host, 4);
    await join(await addPlayer(t.db));
});

it('a Solo league can be for one team, and nobody else gets in', async () => {
    await start({}, 0);
    await set(host, 1);
    expect(await max()).toBe(1);
    await expect(join(await addPlayer(t.db))).rejects.toThrow('This league is full');
    // Versus and Duel need two, so a new format makes room.
    await t.db.query(`update leagues set format = 'duel' where id = $1`, [league.id]);
    expect(await max()).toBe(2);
    await expect(set(host, 1)).rejects.toThrow('even number');
});

it('a slow draft needs two teams', async () => {
    await start({ draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2027-01-05T17:00:00Z', slow_draft: true }, 0);
    await expect(set(host, 1)).rejects.toThrow('A slow draft needs at least two teams');
    await set(host, 2);
});

it('someone joining at the same moment can’t end up over the limit', async () => {
    await set(host, 4);
    const joiner = await addPlayer(t.db);
    await t.together([
        { who: joiner, sql: `select join_league($1, 'New Team', '#dc2626', '#f5f5fa')`, params: [league.join_code] },
        { who: host, sql: 'select set_team_limit($1, 3)', params: [league.id] }
    ]);
    const n = await t.value('select count(*)::int from league_members where league_id = $1', [league.id]);
    expect(n).toBeLessThanOrEqual(await max() as number);
});

it('Versus and Duel need an even number, and room for the fuller side', async () => {
    await start({ format: 'duel' }, 1);
    await expect(set(host, 5)).rejects.toThrow('even number');
    await set(host, 6);
    const teams = await start({ format: 'versus', side_names: ['Sun', 'Moon'], max_teams: 8 }, 3);
    for (const team of teams.slice(0, 3)) await t.as(team.player, 'select pick_side($1, 1)', [team.id]);
    await expect(set(host, 4)).rejects.toThrow('at least 6');
    await set(host, 6);
    expect(await max()).toBe(6);
});

it('waits while a live draft is running', async () => {
    await start({ draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2027-01-05T17:00:00Z' });
    await t.db.query(`insert into live_drafts (league_id, phase) values ($1, 'live') on conflict (league_id) do update set phase = 'live'`, [league.id]);
    await expect(set(host, 9)).rejects.toThrow('The draft is running');
});

it('shows in League history, and the same number again doesn’t', async () => {
    await set(host, 9);
    await set(host, 9);
    expect((await t.db.query('select changes from league_transactions where league_id = $1', [league.id])).rows).toEqual([{ changes: [{ what: 'max_teams', from: null, to: 9 }] }]);
});

it('the undo file works', async () => {
    const run = (f: string) => t.db.query(readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), 'utf8'));
    await run('20270320_team_limit_UNDO.sql');
    await expect(set(host, 9)).rejects.toThrow('does not exist');
    await run('20270320_team_limit.sql');
    await run('20270330_one_team_limit.sql');
    await set(host, 9);
});

it('the undo file for one team works', async () => {
    const run = (f: string) => t.db.query(readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), 'utf8'));
    await start({}, 0);
    await set(host, 1);
    await run('20270330_one_team_limit_UNDO.sql');
    expect(await max()).toBe(2);
    await expect(set(host, 1)).rejects.toThrow('between 2 and 50');
    await run('20270330_one_team_limit.sql');
    await set(host, 1);
});
