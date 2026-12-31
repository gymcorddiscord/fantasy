import { beforeEach, describe, expect, it } from 'vitest';
import { hurryMessage } from '../../supabase/functions/discord-league/message.ts';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person, league: any;
// Mon Dec 28, noon Eastern. Everything has to be drafted by Thu Jan 7, noon Eastern.
const START = '2026-12-28T17:00:20Z';
const call = async (who: Person, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const job = () => t.value('select process_live_drafts()');
const row = async () => {
    const { rows } = await t.db.query(`select l.start_when_full as waits, l.autodraft_start_at as at, coalesce(d.phase, 'lobby') as phase from leagues l left join live_drafts d on d.league_id = l.id where l.id = $1`, [league.id]);
    return { ...rows[0], at: rows[0].at && new Date(rows[0].at).toISOString().slice(0, 16) };
};
const join = async (name: string) => addTeam(t.db, league, await addPlayer(t.db, name));

async function setUp(settings = {}) {
    await t.setNow(START);
    await t.db.query(`update discord_settings set live_on = true, test_on = true, live_channel_id = '300'`);
    host = await addPlayer(t.db, 'Host');
    league = await addLeague(t.db, host, { draft_style: 'live', slow_draft: true, draft_order: 'snake', roster_size: 10, max_teams: 4, autodraft_start_at: '2026-12-28T18:00:00Z', ...settings });
    await t.db.query(`insert into league_discord (league_id, status, channel_id) values ($1, 'closed', 'chan')`, [league.id]);
    await t.db.query(`update auth.identities set provider_id = '77' where user_id = $1`, [host.id]);
}
beforeEach(() => setUp());

describe('a slow draft with a start time', () => {
    it('starts then when the league is full', async () => {
        for (const n of ['Bo', 'Cy', 'Di']) await join(n);
        await t.setNow('2026-12-28T17:59:00Z');
        await job();
        expect(await row()).toMatchObject({ phase: 'lobby', waits: false });
        await t.setNow('2026-12-28T18:00:20Z');
        await job();
        expect(await row()).toMatchObject({ phase: 'live', waits: false });
    });

    it('waits when there are open spots, and starts half an hour after the last one is taken', async () => {
        await join('Bo');
        await join('Cy');
        await t.setNow('2026-12-28T18:00:20Z');
        await job();
        expect(await row()).toEqual({ phase: 'lobby', waits: true, at: null });
        expect(await t.value('select draft_reminders_due()')).toBeFalsy();
        await t.setNow('2026-12-30T09:10:20Z');
        await join('Di');
        await job();
        expect(await row()).toEqual({ phase: 'lobby', waits: true, at: '2026-12-30T09:40' });
        await t.setNow('2026-12-30T09:40:20Z');
        await job();
        expect((await row()).phase).toBe('live');
    });

    it('people can still join while it waits, and the bot still says so', async () => {
        await t.setNow('2026-12-28T18:00:20Z');
        await job();
        const state = (await t.value('select discord_league_state($1)', [league.id])) as any;
        expect(state.draft_over).toBe(false);
        expect(state.league).toMatchObject({ start_when_full: true, autodraft_start_at: null });
        const bo = await addPlayer(t.db, 'Bo');
        await call(bo, 'join_league', league.join_code ?? (await t.value('select join_code from leagues where id = $1', [league.id])), 'Bo Team', '#dc2626', '#f5f5fa', null, null);
        expect(Number(await t.value('select count(*) from league_members where league_id = $1', [league.id]))).toBe(2);
    });

    it('starts at its time in a league without a limit', async () => {
        await setUp({ max_teams: null });
        await join('Bo');
        await t.setNow('2026-12-28T18:00:20Z');
        await job();
        expect((await row()).phase).toBe('live');
    });

    it('an ordinary live draft is left alone', async () => {
        await setUp({ slow_draft: false });
        await join('Bo');
        await t.setNow('2026-12-28T18:00:20Z');
        await job();
        expect(await row()).toMatchObject({ waits: false, at: '2026-12-28T18:00' });
    });
});

describe('start when the league is full', () => {
    beforeEach(() => setUp({ autodraft_start_at: null, start_when_full: true }));

    it('goes back to waiting when someone leaves before it starts', async () => {
        await join('Bo');
        await join('Cy');
        const di = await join('Di');
        await job();
        expect((await row()).at).toBe('2026-12-28T17:30');
        await t.db.query('delete from league_members where id = $1', [di.id]);
        await t.setNow('2026-12-28T17:10:00Z');
        await job();
        expect(await row()).toEqual({ phase: 'lobby', waits: true, at: null });
    });

    it('the host can start with the teams that are in', async () => {
        await join('Bo');
        await call(host, 'live_draft_start', league.id);
        expect(await row()).toEqual({ phase: 'live', waits: false, at: START.slice(0, 16) });
        expect((await t.db.query('select 1 from league_transactions where league_id = $1 and kind = $2', [league.id, 'rules'])).rows).toEqual([]);
        await job();
        expect((await row()).phase).toBe('live');
    });

    it('the host can go back and forth between a time and a full league', async () => {
        await call(host, 'update_league_settings', league.id, { autodraft_start_at: '2026-12-29T17:00:00Z' });
        expect(await row()).toMatchObject({ waits: false, at: '2026-12-29T17:00' });
        await call(host, 'update_league_settings', league.id, { start_when_full: true });
        expect(await row()).toMatchObject({ waits: true, at: null });
        expect(((await call(host, 'live_draft_sync', league.id, null, null)) as any).when_full).toBe(true);
        await call(host, 'slow_draft_settings', league.id, false);
        expect(await row()).toMatchObject({ waits: false });
        await expect(call(host, 'update_league_settings', league.id, { start_when_full: true })).rejects.toThrow(/Only a slow draft/);
    });

    it('nobody but the host can change it', async () => {
        const bo = await join('Bo');
        await expect(call(bo.player, 'update_league_settings', league.id, { start_when_full: true })).rejects.toThrow();
        for (const fn of ['slow_drafts_wait()', 'slow_drafts_hurry_claim()']) await expect(t.as(bo.player, `select ${fn}`)).rejects.toThrow(/permission denied/);
    });

    it('a canceled draft waits for a new time from the host', async () => {
        for (const n of ['Bo', 'Cy', 'Di']) await join(n);
        await call(host, 'live_draft_start', league.id);
        await call(host, 'live_draft_pause', league.id, true);
        await call(host, 'live_draft_cancel', league.id, 0);
        await job();
        expect(await row()).toEqual({ phase: 'lobby', waits: false, at: null });
    });

    it('the bot nudges the host 3 days and 1 day before the deadline, once each', async () => {
        await join('Bo');
        const claim = async () => ((await t.value('select slow_drafts_hurry_claim()')) as any[]).filter((n) => n.league_id === Number(league.id));
        await t.setNow('2027-01-03T17:00:00Z');
        expect(await claim()).toEqual([]);
        await t.setNow('2027-01-05T17:00:00Z');
        const [note] = await claim();
        expect(note).toMatchObject({ league_id: Number(league.id), channel_id: 'chan', host: '77', teams: 2, spots: 4 });
        const said = hurryMessage(note, 'https://site.test/#/league/1');
        expect(said.content).toContain('waiting for 2 more players');
        expect(said.allowed_mentions).toEqual({ parse: [], users: ['77'] });
        expect(await claim()).toEqual([]);
        await t.setNow('2027-01-06T18:00:00Z');
        expect(await claim()).toHaveLength(1);
        expect(await claim()).toEqual([]);
    });

    it('everyone is told when the last spot is taken', async () => {
        await t.setNow('2026-12-30T17:00:20Z');
        for (const n of ['Bo', 'Cy', 'Di']) await join(n);
        await job();
        const { rows } = await t.db.query('select * from draft_reminders_due()');
        expect(JSON.stringify(rows)).toContain(String(league.id));
    });

    it('the post stays up while it waits, and comes down when the host starts it', async () => {
        await t.db.query(`update league_discord set post_message_id = '5', status = 'open' where league_id = $1`, [league.id]).catch(() => t.db.query(`update league_discord set post_message_id = '5' where league_id = $1`, [league.id]));
        const over = async () => ((await t.value('select discord_league_state($1)', [league.id])) as any).draft_over;
        const overdue = async () => (await t.db.query('select discord_overdue() o')).rows.map((r) => Number(r.o)).includes(Number(league.id));
        await join('Bo');
        // A set time that passes with open spots, before the job has looked at it.
        await t.db.query(`update leagues set start_when_full = false, autodraft_start_at = '2026-12-28T17:01:00Z' where id = $1`, [league.id]);
        await t.setNow('2026-12-28T17:02:00Z');
        expect([await over(), await overdue()]).toEqual([false, false]);
        await job();
        expect([await over(), await overdue()]).toEqual([false, false]);
        await call(host, 'live_draft_start', league.id);
        expect([await over(), await overdue()]).toEqual([true, true]);
    });

    it('stops nudging after the deadline', async () => {
        await join('Bo');
        await t.setNow('2027-01-13T17:00:00Z');
        expect((await t.db.query('select * from slow_drafts_hurry_due()')).rows).toEqual([]);
    });
});
