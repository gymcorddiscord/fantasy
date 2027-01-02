import { beforeEach, expect, it } from 'vitest';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let boss: Person, host: Person, bo: Person, league: any, team: any;

const flip = (who: Person | null, closed: boolean, message: string | null = null) => t.as(who, 'select set_site_closed($1, $2) as v', [closed, message]);
const status = async (who: Person | null) => (await t.as(who, 'select site_status() as v'))[0].v;
const draft = async () => (await t.db.query('select phase, n, paused_ms, auto_paused, auto_at from live_drafts where league_id = $1', [league.id])).rows[0];
const CLOSED = /closed for an update/;

beforeEach(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    await t.db.query('update site_switch set closed = false');
    boss = await addPlayer(t.db, 'Boss', { admin: true });
    host = await addPlayer(t.db, 'Host');
    bo = await addPlayer(t.db, 'Bo');
    league = await addLeague(t.db, host, { draft_style: 'live', draft_order: 'snake' });
    team = await addTeam(t.db, league, bo);
});

it('starts open, and everyone can see that, logged in or not', async () => {
    expect((await status(null)).closed).toBe(false);
    expect((await status(bo)).closed).toBe(false);
});

it('only a site admin can flip it, and nobody can change the table directly', async () => {
    for (const who of [bo, host, null]) await expect(flip(who, true)).rejects.toThrow(/admin|permission denied/);
    for (const who of [bo, boss, null]) await expect(t.as(who, 'update site_switch set closed = true')).rejects.toThrow(/permission denied/);
    await expect(t.as(bo, 'select * from site_switch')).rejects.toThrow(/permission denied/);
    await flip(boss, true, '  Back at 9 PM ET  ');
    expect(await status(null)).toEqual({ closed: true, message: 'Back at 9 PM ET' });
});

it('refuses players’ changes while closed, lets an admin’s through, and takes them again once open', async () => {
    const rename = (who: Person, id: number) => t.as(who, `update league_members set team_name = 'New name ' || id where id = $1 returning id`, [id]);
    const saveList = () => t.as(bo, 'select save_draft_list($1, $2)', [team.id, [40, 41]]);
    const bossTeam = await addTeam(t.db, league, boss);
    await flip(boss, true);
    await expect(rename(bo, team.id)).rejects.toThrow(CLOSED);
    await expect(saveList()).rejects.toThrow(CLOSED);
    await expect(t.as(host, 'select live_draft_start($1)', [league.id])).rejects.toThrow(CLOSED);
    expect(await rename(boss, bossTeam.id)).toHaveLength(1);
    await flip(boss, false);
    expect(await rename(bo, team.id)).toHaveLength(1);
    await saveList();
});

it('still lets the scheduled jobs and the bot write', async () => {
    await flip(boss, true);
    await t.db.query(`update league_members set team_name = 'Set by a job' where id = $1`, [team.id]);
    expect(await t.value('select team_name from league_members where id = $1', [team.id])).toBe('Set by a job');
});

it('pauses a running draft without losing a pick, and any player can resume it with a full clock', async () => {
    await t.as(host, 'select live_draft_start($1)', [league.id]);
    await t.as(host, 'select live_draft_pick($1, 0, 10)', [league.id]);
    await t.setNow('2026-12-28T17:00:40Z');
    await flip(boss, true);
    expect(await draft()).toMatchObject({ phase: 'live', n: 1, paused_ms: 60000, auto_paused: true, auto_at: null });
    // The room keeps asking for news. That still works, and nothing moves.
    await t.setNow('2026-12-28T18:00:00Z');
    await t.as(host, 'select live_draft_sync($1)', [league.id]);
    await t.value('select process_live_drafts()');
    await expect(t.as(bo, 'select live_draft_pause($1, false)', [league.id])).rejects.toThrow(CLOSED);
    expect(await draft()).toMatchObject({ n: 1, paused_ms: 60000 });
    await flip(boss, false);
    expect(await draft()).toMatchObject({ n: 1, paused_ms: 60000, auto_paused: true });
    await t.as(bo, 'select live_draft_pause($1, false)', [league.id]);
    expect(await draft()).toMatchObject({ n: 1, paused_ms: null, auto_paused: false });
    expect(await t.value('select round(extract(epoch from auto_at - clock_timestamp())) from live_drafts where league_id = $1', [league.id])).toBe('60');
});

it('leaves a draft the host paused exactly as it was', async () => {
    await t.as(host, 'select live_draft_start($1)', [league.id]);
    await t.setNow('2026-12-28T17:00:40Z');
    await t.as(host, 'select live_draft_pause($1, true)', [league.id]);
    const before = await draft();
    await flip(boss, true);
    await flip(boss, false);
    expect(await draft()).toEqual(before);
    expect(before.auto_paused).toBe(false);
});

it('makes the timed waivers, drafts, team removals and missed lineups wait, and nothing else', async () => {
    const { rows } = await t.db.query(`select jobname, command from cron.job where command like '%site_is_closed%' order by 1`);
    expect(rows.map((r) => r.jobname)).toEqual(['gymcord-autodraft', 'gymcord-draft-rounds', 'gymcord-inactive-teams', 'gymcord-injury-drafts', 'gymcord-live-drafts', 'gymcord-missed-lineups', 'gymcord-slow-draft-turns', 'gymcord-waivers']);
    // These call the bot on the internet, which these tests can't do.
    const here = rows.filter((r) => !['gymcord-slow-draft-turns', 'gymcord-draft-rounds'].includes(r.jobname));
    await flip(boss, true);
    for (const { command } of here) expect((await t.db.query(command)).rows).toEqual([]);
    await flip(boss, false);
    for (const { command } of here) expect((await t.db.query(command)).rows).toHaveLength(1);
});
