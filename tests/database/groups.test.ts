import { beforeEach, describe, expect, it } from 'vitest';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person;
const call = async (who: Person, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const VERSUS = { format: 'versus', side_names: ['Sun', 'Moon'] };
const DUEL = { format: 'duel' };
const AUTO = { draft_style: 'autodraft', draft_order: 'snake' };

async function setUp(settings: object, players = 3) {
    const league = await addLeague(t.db, host, settings);
    const teams = [league.host];
    for (let i = 0; i < players; i++) teams.push(await addTeam(t.db, league, await addPlayer(t.db)));
    return { league, teams };
}
const groups = async (league: any): Promise<(number | null)[]> => (await t.db.query('select group_no from league_members where league_id = $1 order by id', [league.id])).rows.map((r) => r.group_no);
const join = async (who: Person, code: string, name: string, side: number | null = null, ask: number | null = null) =>
    (await t.as(who, `select * from join_league($1, $2, '#dc2626', '#f5f5fa', $3, $4)`, [code, name, side, ask]))[0];
const save = (who: Person, league: any, format: string, placed: string, map: Record<number, number>, names: string[] | null = null) =>
    call(who, 'set_league_format', league.id, format, names, placed, JSON.stringify(map));
const lock = async (minutes: number) => t.setNow(new Date(+new Date((await t.value('select lineup_lock_at(current_season(), 1)')) as string) + minutes * 60000).toISOString());

beforeEach(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
});

describe('Versus', () => {
    it('lets people pick a side when they join, until it’s full', async () => {
        const { league } = await setUp({ ...VERSUS, max_teams: 4 }, 0);
        await call(host, 'pick_side', league.host.id, 1);
        const [a, b, c] = [await addPlayer(t.db), await addPlayer(t.db), await addPlayer(t.db)];
        expect((await join(a, league.join_code, 'A', 1)).group_no).toBe(1);
        await expect(join(b, league.join_code, 'B', 1)).rejects.toThrow('Sun is full. Pick the other side.');
        await join(b, league.join_code, 'B', 2);
        // The older site doesn't ask.
        await t.as(c, `select join_league($1, 'C', '#dc2626', '#f5f5fa')`, [league.join_code]);
        expect(await groups(league)).toEqual([1, 1, 2, null]);
    });

    it('two people can’t both take the last spot', async () => {
        const { league, teams } = await setUp({ ...VERSUS, max_teams: 6 }, 3);
        await call(teams[0].player, 'pick_side', teams[0].id, 1);
        await call(teams[1].player, 'pick_side', teams[1].id, 1);
        const results = await t.together([2, 3].map((i) => ({ who: teams[i].player, sql: 'select pick_side($1, 1)', params: [teams[i].id] })));
        expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    });

    it('only your own team, and only when players pick', async () => {
        const { league, teams } = await setUp({ ...VERSUS, max_teams: 4 });
        await expect(call(teams[1].player, 'pick_side', teams[2].id, 1)).rejects.toThrow('isn\'t your team');
        await expect(call(teams[1].player, 'pick_side', teams[1].id, 3)).rejects.toThrow('one of the two sides');
        await expect(t.as(teams[1].player, 'update league_members set group_no = 1 where id = $1', [teams[1].id])).rejects.toThrow(/permission denied/);
        await expect(save(teams[1].player, league, 'versus', 'host', {})).rejects.toThrow();
        await save(host, league, 'versus', 'host', {}, ['Sun', 'Moon']);
        await expect(call(teams[1].player, 'pick_side', teams[1].id, 1)).rejects.toThrow('don\'t pick their own side');
        const d = await addPlayer(t.db);
        await t.db.query('update leagues set max_teams = 6 where id = $1', [league.id]);
        expect((await join(d, league.join_code, 'D', 1)).group_no).toBe(null);
    });

    it('needs two different names people can read, and even teams', async () => {
        const make = (s: object) => addLeague(t.db, host, { format: 'versus', ...s });
        expect((await make({ side_names: [' ', 'Moon '] })).side_names).toEqual(['Side 1', 'Moon']);
        await expect(make({ side_names: ['Sun', 'sun'] })).rejects.toThrow('different names');
        await expect(make({ side_names: ['\u200b\u200b', 'x'] })).rejects.toThrow('people can read');
        await expect(make({ side_names: ['x'.repeat(31), 'y'] })).rejects.toThrow('30 characters');
        await expect(make({ max_teams: 7 })).rejects.toThrow('even number');
        const { league } = await setUp({ max_teams: 7 });
        await save(host, league, 'versus', 'players', {}, ['Sun', 'Moon']);
        expect(await t.value('select max_teams from leagues where id = $1', [league.id])).toBe(8);
    });

    it('the autodraft fills in both sides evenly', async () => {
        const { league, teams } = await setUp({ ...VERSUS, ...AUTO }, 5);
        await call(teams[1].player, 'pick_side', teams[1].id, 2);
        await call(teams[2].player, 'pick_side', teams[2].id, 2);
        await call(host, 'run_autodraft_now', league.id);
        const g = await groups(league);
        expect([g[1], g[2]]).toEqual([2, 2]);
        expect(g.filter((x) => x === 1)).toHaveLength(3);
        await expect(call(teams[1].player, 'pick_side', teams[1].id, 1)).rejects.toThrow('too late');
    });

    it('waits while one side has too many', async () => {
        const { league, teams } = await setUp({ ...VERSUS, ...AUTO }, 3);
        for (const x of teams.slice(0, 3)) await call(x.player, 'pick_side', x.id, 1);
        await expect(call(host, 'run_autodraft_now', league.id)).rejects.toThrow('Sun has 3 and Moon has 0');
        await save(host, league, 'versus', 'players', { [teams[0].id]: 1, [teams[1].id]: 2, [teams[2].id]: 1 }, ['Sun', 'Moon']);
        await call(host, 'run_autodraft_now', league.id);
        expect(await groups(league)).toEqual([1, 2, 1, 2]);
    });
});

describe('Duel', () => {
    it('partners ask, answer, change their mind and split up', async () => {
        const { league, teams: [a, b, c, d] } = await setUp(DUEL);
        expect(await call(a.player, 'ask_partner', a.id, b.id)).toBe(false);
        expect(await call(c.player, 'ask_partner', c.id, b.id)).toBe(false);
        await call(b.player, 'answer_partner', b.id, a.id, false);
        await expect(call(b.player, 'answer_partner', b.id, a.id, true)).rejects.toThrow('aren\'t asking');
        await call(b.player, 'answer_partner', b.id, c.id, true);
        expect(await groups(league)).toEqual([null, 1, 1, null]);
        await expect(call(a.player, 'ask_partner', a.id, b.id)).rejects.toThrow('already has a partner');
        // Asking someone who asked you is a yes.
        await call(a.player, 'ask_partner', a.id, d.id);
        expect(await call(d.player, 'ask_partner', d.id, a.id)).toBe(true);
        expect(await groups(league)).toEqual([2, 1, 1, 2]);
        await call(c.player, 'leave_partner', c.id);
        expect(await groups(league)).toEqual([2, null, null, 2]);
        await call(b.player, 'ask_partner', b.id, c.id);
        await call(b.player, 'ask_partner', b.id, null);
        await expect(call(c.player, 'answer_partner', c.id, b.id, true)).rejects.toThrow('aren\'t asking');
    });

    it('nobody answers for someone else, or asks across leagues', async () => {
        const { teams: [a, b] } = await setUp(DUEL);
        const other = await setUp(DUEL);
        await call(a.player, 'ask_partner', a.id, b.id);
        await expect(call(a.player, 'answer_partner', b.id, a.id, true)).rejects.toThrow('isn\'t your team');
        await expect(call(a.player, 'ask_partner', a.id, other.teams[1].id)).rejects.toThrow('isn\'t in this league');
        await expect(call(a.player, 'ask_partner', a.id, a.id)).rejects.toThrow('isn\'t in this league');
    });

    it('someone who’s in two asks at once ends up with one partner', async () => {
        const { league, teams: [a, b, c] } = await setUp(DUEL);
        await call(a.player, 'ask_partner', a.id, b.id);
        await call(b.player, 'ask_partner', b.id, c.id);
        await t.together([
            { who: b.player, sql: 'select answer_partner($1, $2, true)', params: [b.id, a.id] },
            { who: c.player, sql: 'select answer_partner($1, $2, true)', params: [c.id, b.id] }
        ]);
        const g = (await groups(league)).filter((x) => x !== null);
        expect(g).toHaveLength(2);
        expect(await t.value('select count(*)::int from league_members where league_id = $1 and partner_ask is not null', [league.id])).toBe(0);
    });

    it('a partner link lets one person in, without showing the invite code', async () => {
        const { league, teams: [a, b] } = await setUp(DUEL, 1);
        const code = await call(b.player, 'my_partner_link', b.id);
        expect(await call(b.player, 'my_partner_link', b.id)).toBe(code);
        const seen = await call(await addPlayer(t.db), 'league_by_code', code.toLowerCase());
        expect([seen.id, seen.partner, seen.join_code]).toEqual([league.id, b.id, undefined]);
        await expect(t.as(host, 'select * from partner_links')).rejects.toThrow(/permission denied/);
        await expect(t.as(host, 'select join_code from leagues')).rejects.toThrow(/permission denied/);
        expect((await join(await addPlayer(t.db), code, 'Friend')).group_no).toBe(1);
        expect(await groups(league)).toEqual([null, 1, 1]);
        await expect(join(await addPlayer(t.db), code, 'Late')).rejects.toThrow('No league has that code');
        expect((await call(host, 'league_by_code', league.join_code)).partner).toBe(null);
        await expect(call(b.player, 'my_partner_link', b.id)).rejects.toThrow('already have a partner');
        // Someone already in the league can open one too.
        const { teams: [c, d] } = await setUp(DUEL, 1);
        const link = await call(c.player, 'my_partner_link', c.id);
        expect(Number(await call(d.player, 'use_partner_link', link))).toBe(d.id);
        expect(await t.value('select group_no from league_members where id = $1', [c.id])).toBe(1);
        expect(await call(a.player, 'use_partner_link', code)).toBe(null);
    });

    it('can ask someone while joining, and leaving frees the partner', async () => {
        const { league, teams: [a, b] } = await setUp(DUEL, 1);
        const p = await addPlayer(t.db);
        const row = await join(p, league.join_code, 'Asker', null, b.id);
        expect(Number(row.partner_ask)).toBe(b.id);
        await call(b.player, 'answer_partner', b.id, Number(row.id), true);
        await call(a.player, 'my_partner_link', a.id);
        await t.as(p, 'delete from league_members where id = $1', [row.id]);
        expect(await groups(league)).toEqual([null, null]);
    });

    it('the draft waits for an even number, but not past the night before Week 1', async () => {
        const { league, teams } = await setUp({ ...DUEL, ...AUTO, autodraft_start_at: '2026-12-29T17:00:00Z' }, 2);
        await t.setNow('2026-12-29T17:05:00Z');
        await t.value('select process_due_autodrafts()');
        const done = () => t.value('select autodraft_completed_at is not null from leagues where id = $1', [league.id]);
        expect(await done()).toBe(false);
        await expect(call(host, 'run_autodraft_now', league.id)).rejects.toThrow('this league has 3');
        await addTeam(t.db, league, await addPlayer(t.db));
        await t.value('select process_due_autodrafts()');
        expect(await done()).toBe(true);
        expect((await groups(league)).sort()).toEqual([1, 1, 2, 2]);

        const odd = await setUp({ ...DUEL, ...AUTO, autodraft_start_at: '2026-12-29T18:00:00Z' }, 2);
        await lock(-60);
        await t.value('select process_due_autodrafts()');
        expect((await groups(odd.league)).filter((x) => x === 1)).toHaveLength(2);
        expect(await t.value('select autodraft_completed_at is not null from leagues where id = $1', [odd.league.id])).toBe(true);
        void teams;
    });

    it('a live draft waits too, then pairs everyone', async () => {
        const { league } = await setUp({ ...DUEL, draft_style: 'live', draft_order: 'snake' }, 2);
        await expect(call(host, 'live_draft_start', league.id)).rejects.toThrow('Duel needs an even number of teams, and this league has 3');
        await addTeam(t.db, league, await addPlayer(t.db));
        await call(host, 'live_draft_start', league.id);
        expect((await groups(league)).sort()).toEqual([1, 1, 2, 2]);
    });

    it('leagues that draft elsewhere are paired when Week 1 locks', async () => {
        const { league } = await setUp({ ...DUEL, draft_style: 'previously_drafted' });
        await lock(5);
        await t.value('select process_due_autodrafts()');
        expect((await groups(league)).sort()).toEqual([1, 1, 2, 2]);
    });
});

describe('the host', () => {
    it('can turn a drafted league into Versus or Duel until Week 1 locks, if everyone has a place', async () => {
        const { league, teams: [a, b, c, d] } = await setUp(AUTO);
        await call(host, 'run_autodraft_now', league.id);
        await expect(save(host, league, 'versus', 'host', { [a.id]: 1, [b.id]: 1, [c.id]: 1 })).rejects.toThrow('Both sides need the same number');
        await save(host, league, 'versus', 'host', { [a.id]: 1, [b.id]: 1, [c.id]: 2, [d.id]: 2 }, ['Sun', 'Moon']);
        await expect(save(host, league, 'duel', 'host', { [a.id]: 1, [b.id]: 1, [c.id]: 1 })).rejects.toThrow('come in twos');
        await lock(5);
        await expect(save(host, league, 'solo', 'host', {})).rejects.toThrow('format can\'t change');
        await expect(save(host, league, 'versus', 'host', { [a.id]: 2, [b.id]: 1, [c.id]: 1, [d.id]: 2 })).rejects.toThrow('can\'t change sides');
        await save(host, league, 'versus', 'host', { [a.id]: 1, [b.id]: 1, [c.id]: 2, [d.id]: 2 }, ['Day', 'Night']);
        expect(await t.value('select side_names from leagues where id = $1', [league.id])).toEqual(['Day', 'Night']);
    });

    it('switching format clears what no longer fits, and League History says what changed', async () => {
        const { league, teams: [a, b, c] } = await setUp(DUEL);
        await call(a.player, 'ask_partner', a.id, b.id);
        await call(c.player, 'my_partner_link', c.id);
        await save(host, league, 'versus', 'players', { [a.id]: 1 }, ['Sun', 'Moon']);
        expect(await groups(league)).toEqual([1, null, null, null]);
        expect(await t.value('select count(*)::int from league_members where league_id = $1 and partner_ask is not null', [league.id])).toBe(0);
        expect(await t.value('select count(*)::int from partner_links where league_member_id = $1', [c.id])).toBe(0);
        await save(host, league, 'versus', 'players', { [b.id]: 1 }, ['Sun', 'Moon']);
        const { rows } = await t.db.query('select changes from league_transactions where league_id = $1 order by id', [league.id]);
        expect(rows.flatMap((r) => r.changes.map((x: any) => x.what)).sort()).toEqual(['format', 'side_names', 'sides']);
        await save(host, league, 'solo', 'players', {});
        expect(await groups(league)).toEqual([null, null, null, null]);
    });

    it('saving doesn’t undo a side someone picked while the page was open', async () => {
        const { league, teams: [a, b] } = await setUp({ ...VERSUS, max_teams: 8 });
        await call(b.player, 'pick_side', b.id, 2);
        await save(host, league, 'versus', 'players', { [a.id]: 1 }, ['Sun', 'Moon']);
        expect(await groups(league)).toEqual([1, 2, null, null]);
        await t.db.query('update league_members set group_no = 2 where id = $1', [a.id]);
        await t.as(host, `select set_league_format($1, 'versus', '{Sun,Moon}', 'players', $2)`, [league.id, JSON.stringify({ [a.id]: null })]);
        expect(await groups(league)).toEqual([null, 2, null, null]);
    });

    it('starting a league, picks their own side', async () => {
        const [l] = await t.as(host, `insert into leagues (name, join_code, commissioner_id, format, side_names, placed_by, max_teams) values ('V', 'VSVSVSVS', $1, 'versus', '{Sun,Moon}', 'players', 8) returning id`, [host.id]);
        const [m] = await t.as(host, `insert into league_members (league_id, user_id, team_name, team_color_1, team_color_2, group_no) values ($1, $2, 'Mine', '#dc2626', '#f5f5fa', 2) returning group_no`, [l.id, host.id]);
        expect(m.group_no).toBe(2);
    });

    it('gets sides, partners and links back from a daily copy', async () => {
        const { league, teams: [a, b, c] } = await setUp(DUEL);
        await call(a.player, 'ask_partner', a.id, b.id);
        await call(b.player, 'answer_partner', b.id, a.id, true);
        await call(c.player, 'my_partner_link', c.id);
        const read = () => t.value('select md5(league_backups.read_league($1)::text)', [league.id]);
        await t.db.query('select league_backups.take()');
        const before = await read();
        await t.db.query('delete from leagues where id = $1', [league.id]);
        await t.db.query('select league_backups.restore($1)', [league.id]);
        expect(await read()).toBe(before);
    });
});

it('Solo leagues work as before', async () => {
    const { league, teams } = await setUp({ ...AUTO, max_teams: 5 }, 2);
    await expect(call(teams[1].player, 'pick_side', teams[1].id, 1)).rejects.toThrow('changed how this league is played');
    await call(host, 'run_autodraft_now', league.id);
    expect(await groups(league)).toEqual([null, null, null]);
});
