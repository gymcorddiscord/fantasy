import { beforeEach, describe, expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

/** After the draft and before Week 1 locks, teams can replace injured gymnasts once, like on the waiver wire. */
const t = useDatabase();
const NOW = '2026-12-28T17:00:00Z';
const RUN = '2027-01-04T17:00:00Z';
const [W, X, Y, Z] = [100, 101, 102, 103]; // nobody has them
let league: any, a: any, b: any, c: any;

const call = async (who: Person | null, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const open = (list = [1, 2, 11, 21], order: number[] | null = [c.id, b.id, a.id], at = RUN, who = a.player) => call(who, 'save_injury_draft', league.id, at, list, order);
const see = (who: Person | null = b.player) => call(who, 'injury_draft', league.id);
const submit = (team: any, ...trades: [number, number | null][]) =>
    t.as(team.player, `insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank) values ${trades.map(([g, d], i) => `(${league.id}, ${team.id}, ${g}, ${d}, ${i + 1})`).join(', ')}`);
const claims = async (team: any) => (await t.db.query('select add_gymnast_id::int a, drop_gymnast_id::int d, status, result_note note from waiver_claims where league_member_id = $1 order by rank, id', [team.id])).rows;
const run = async (at = '2027-01-04T17:03:00Z') => {
    await t.setNow(at);
    return t.value('select process_injury_drafts()');
};
const has = async (team: any) => (await roster(t.db, team)).sort((p: number, q: number) => p - q);
const add = (team: any, g: number, who = team.player) => t.as(who, 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, $3)', [league.id, team.id, g]);
const drop = (team: any, g: number) => t.as(team.player, 'delete from roster_gymnasts where league_member_id = $1 and gymnast_id = $2 returning id', [team.id, g]);

/** The host has 1 to 5, Bea 11 to 15 and Cat 21 to 25. 1, 2, 11 and 21 are marked injured. */
async function world(settings: object = {}) {
    await t.setNow(NOW);
    const host = await addPlayer(t.db, 'Host');
    league = await addLeague(t.db, host, { draft_style: 'live', ...settings });
    a = league.host;
    b = await addTeam(t.db, league, await addPlayer(t.db, 'Bea'));
    c = await addTeam(t.db, league, await addPlayer(t.db, 'Cat'));
    await t.db.query('update leagues set autodraft_completed_at = now() where id = $1', [league.id]);
    for (const [team, from] of [[a, 1], [b, 11], [c, 21]] as const) await addGymnasts(t.db, team, [0, 1, 2, 3, 4].map((i) => from + i));
}

beforeEach(async () => {
    // After a draft here teams can't drop anyone before Week 1 (20270509_injury_requests). The injury draft's own rules have to hold without that too.
    await t.db.query('create or replace function public.drafted_here_lock(p_league bigint) returns boolean language sql stable as $$ select false $$');
    await t.db.query('update injury_draft_settings set first_season = 2027');
    await t.db.query("update gymnasts set injury_status = case when id in (1, 2, 11, 21) then 'long_term' else 'healthy' end");
    await world();
});

describe('setting it up', () => {
    it('is for the league host, once, from Dec 15 until an hour before Week 1 locks', async () => {
        await expect(open(undefined, null, RUN, b.player)).rejects.toThrow('Only the league host');
        await expect(open(undefined, null, RUN, null as any)).rejects.toThrow('permission denied');
        await expect(open(undefined, null, '2027-01-08T13:30:00Z')).rejects.toThrow('an hour before Week 1 locks');
        await expect(open(undefined, null, '2026-12-28T17:30:00Z')).rejects.toThrow('at least an hour from now');
        await expect(open([])).rejects.toThrow('Pick at least one gymnast');
        await expect(open([1, W])).rejects.toThrow('isn\'t on a team in this league');
        await t.setNow('2026-12-15T04:00:00Z');
        await expect(open()).rejects.toThrow('from December 15');
        await t.setNow('2026-12-15T06:00:00Z');
        await open(undefined, undefined, '2027-01-08T13:00:00Z');
        await t.setNow('2027-01-08T14:01:00Z');
        await expect(open()).rejects.toThrow('Week 1 has locked');
    });
    it('says when a team has someone out long term, and lets the league go at the Week 1 lock if it never ran', async () => {
        expect((await see()).long_term).toBe(true);
        await t.db.query("update gymnasts set injury_status = 'short_term' where id in (1, 2, 11, 21)");
        expect((await see()).long_term).toBe(false);
        await open();
        await expect(t.value('select open_injury_draft($1)', [league.id])).resolves.not.toBeNull();
        await t.setNow('2027-01-08T14:01:00Z');
        expect(await t.value('select open_injury_draft($1)', [league.id])).toBeNull();
    });
    it('waits for the first draft, and for its season', async () => {
        await t.db.query('update leagues set autodraft_completed_at = null where id = $1', [league.id]);
        await expect(open()).rejects.toThrow('has to draft first');
        await t.db.query('update leagues set autodraft_completed_at = now() where id = $1', [league.id]);
        await t.db.query('update injury_draft_settings set first_season = 2028');
        await expect(open()).rejects.toThrow('aren\'t open yet');
        expect((await see()).on).toBe(false);
    });
    it('says who can be dropped, and who the host added or left out', async () => {
        await open([1, 3, 11, 21]);
        const { draft } = await see(c.player);
        expect(draft).toMatchObject({ status: 'open', order: [c.id, b.id, a.id] });
        const at = (id: number) => draft.gymnasts.find((g: any) => g.id === id);
        expect([at(1), at(2), at(3)]).toMatchObject([{ on_list: true, marked: true, team: a.id }, { on_list: false, marked: true }, { on_list: true, marked: false }]);
        const outsider = await addPlayer(t.db, 'Outsider');
        expect(await see(outsider)).toBeNull();
        await expect(see(null)).rejects.toThrow('permission denied');
        for (const table of ['injury_drafts', 'injury_draft_gymnasts', 'injury_draft_settings']) await expect(t.as(b.player, `select * from ${table}`)).rejects.toThrow('permission denied');
        for (const fn of ['process_injury_drafts()', 'run_injury_draft(1)', 'open_injury_draft(1)']) await expect(t.as(a.player, `select ${fn}`)).rejects.toThrow('permission denied');
    });
    it('goes last to first from the first round, and the host can choose another order', async () => {
        for (const [team, n] of [[a, 1], [b, 2], [c, 3]] as const) await t.db.query('update league_members set draft_position = $2 where id = $1', [team.id, n]);
        await open(undefined, null);
        expect((await see()).draft.order).toEqual([c.id, b.id, a.id]);
        await open(undefined, [b.id, a.id, c.id]);
        expect((await see()).draft.order).toEqual([b.id, a.id, c.id]);
        for (const bad of [[[b.id, a.id], [c.id, c.id]] as any, [b.id, a.id], [b.id, b.id, a.id], [b.id, a.id, c.id + 1000]]) await expect(open(undefined, bad)).rejects.toThrow('The teams have changed');
    });
    it('can’t be changed in the last hour, unless it moves to later', async () => {
        await open();
        await submit(b, [W, 11]);
        await t.setNow('2027-01-04T16:30:00Z');
        await expect(open([1])).rejects.toThrow('at least an hour from now');
        await open([1], null, '2027-01-04T18:00:00Z');
        expect((await claims(b))[0].status).toBe('invalid');
    });
    it('puts every change in History, and takes trades for a gymnast who’s off the list with it', async () => {
        await open();
        await submit(b, [W, 11]);
        await open([1, 2, 21, 12], null, '2027-01-05T17:00:00Z');
        expect(await claims(b)).toMatchObject([{ status: 'invalid', note: 'Your league host took her off the injury list' }]);
        await open([1, 2, 21, 12], null, '2027-01-05T17:00:00Z'); // nothing new, so nothing in History
        const { rows } = await t.db.query("select changes -> 0 as c from league_transactions where league_id = $1 and kind = 'rules' order by id", [league.id]);
        expect(rows).toHaveLength(2);
        expect(rows[0].c).toMatchObject({ what: 'injury_draft', count: 4 });
        expect(rows[1].c).toMatchObject({ what: 'injury_draft_changed', added: [expect.any(String)], removed: [expect.any(String)] });
        expect(rows[1].c.to).toContain('2027-01-05');
    });
    it('can be canceled, and set up again', async () => {
        await open();
        await submit(b, [W, 11]);
        await call(a.player, 'cancel_injury_draft', league.id);
        await expect(call(b.player, 'cancel_injury_draft', league.id)).rejects.toThrow('Only the league host');
        expect(await claims(b)).toMatchObject([{ status: 'cancelled' }]);
        expect(await drop(b, 12)).toHaveLength(1);
        await add(b, 12);
        await open();
        expect((await see()).draft.status).toBe('open');
    });
});

describe('while it’s open', () => {
    it('nobody can add or drop gymnasts, the host included, but a new roster order still saves', async () => {
        await drop(b, 15);
        await open();
        const closed = 'injury draft is open';
        await expect(add(b, W)).rejects.toThrow(closed);
        await expect(drop(b, 12)).rejects.toThrow(closed);
        await expect(add(a, W)).rejects.toThrow(closed);
        await expect(t.as(a.player, `select commissioner_roster_move($1, $2, 'Fixing it')`, [league.id, JSON.stringify([{ gymnast_id: W, to_member_id: a.id }])])).rejects.toThrow(closed);
        await t.as(b.player, 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id, sort_order) values ($1, $2, 11, 9) on conflict (league_id, gymnast_id) do update set sort_order = excluded.sort_order', [league.id, b.id]);
        // A player can still leave.
        await t.as(c.player, 'delete from league_members where id = $1', [c.id]);
        expect((await see()).draft.order).toEqual([b.id, a.id]);
    });
    it('takes trades only for the gymnasts on the list, and keeps them private', async () => {
        await expect(submit(b, [W, 11])).rejects.toThrow('open when the season starts');
        await open([1, 11]);
        await submit(b, [W, 11], [X, 11]);
        for (const d of [12, 21, null]) await expect(submit(b, [Y, d])).rejects.toThrow(/injury list/);
        await expect(submit(b, [22, 11])).rejects.toThrow('already on a team');
        await expect(t.as(b.player, 'update waiver_claims set drop_gymnast_id = 12 where league_member_id = $1', [b.id])).rejects.toThrow('injury list');
        expect(await t.as(a.player, 'select * from waiver_claims')).toEqual([]);
        expect(await t.as(b.player, 'select * from waiver_claims')).toHaveLength(2);
        await t.setNow('2027-01-04T17:00:30Z');
        await expect(submit(b, [Y, 11])).rejects.toThrow('running now');
        await expect(open([1])).rejects.toThrow('running now');
    });
    it('works in a league without waivers, and saving other settings leaves the lists alone', async () => {
        await world({ trade_mode: 'none' });
        await expect(submit(b, [W, 11])).rejects.toThrow('does not use the waiver wire');
        await open();
        await submit(b, [W, 11]);
        await t.as(a.player, 'select update_league_settings($1, $2)', [league.id, JSON.stringify({ theme_text: 'New theme' })]);
        expect(await claims(b)).toMatchObject([{ status: 'pending' }]);
        await run();
        expect(await has(b)).toEqual([12, 13, 14, 15, W]);
    });
});

describe('the run', () => {
    it('gives each team one trade a round, with backups, and turns the order around', async () => {
        await open();
        await submit(a, [W, 1], [X, 1], [Y, 1], [X, 2], [Z, 2]);
        await submit(b, [W, 11], [X, 11]);
        await submit(c, [W, 21]);
        expect(await run('2027-01-04T16:59:00Z')).toBe(0);
        expect(await run()).toBe(1);
        // Cat gets W, Bea her backup X, the host Y and then Z.
        expect([await has(a), await has(b), await has(c)]).toEqual([[3, 4, 5, Y, Z], [12, 13, 14, 15, X], [22, 23, 24, 25, W]]);
        expect((await claims(b)).map((r) => r.status)).toEqual(['lost', 'won']);
        const { draft } = await see();
        expect(draft).toMatchObject({ status: 'done' });
        expect(draft.gymnasts.filter((g: any) => g.swapped)).toHaveLength(4);
        const { rows } = await t.db.query("select x.kind, x.note, count(i.id)::int n from league_transactions x join league_transaction_items i on i.transaction_id = x.id where x.league_id = $1 and x.kind = 'waiver' group by x.id", [league.id]);
        expect(rows).toEqual(Array(4).fill({ kind: 'waiver', note: 'Injury draft', n: 2 }));
        expect(await run()).toBe(0);
        await expect(open()).rejects.toThrow('already had its injury draft');
    });
    it('the second round goes the other way', async () => {
        await open([1, 2, 21, 22], [c.id, b.id, a.id]);
        await submit(c, [W, 21], [Y, 22]);
        await submit(a, [X, 1], [Y, 2]);
        await run();
        expect(await has(a)).toContain(Y);
        expect(await has(c)).toEqual([22, 23, 24, 25, W]);
    });
    it('changes nothing for a team with no list, or when everyone they want is taken', async () => {
        await open();
        await submit(c, [W, 21]);
        await submit(b, [W, 11]);
        await run();
        expect([await has(a), await has(b)]).toEqual([[1, 2, 3, 4, 5], [11, 12, 13, 14, 15]]);
    });
    it('goes on when one trade breaks a league rule', async () => {
        await open();
        await submit(b, [W, 11], [X, 11]);
        await t.db.query('update gymnasts set active = false where id = $1', [W]);
        try {
            await run();
            expect(await claims(b)).toMatchObject([{ status: 'invalid' }, { status: 'won' }]);
        } finally {
            await t.db.query('update gymnasts set active = true where id = $1', [W]);
        }
    });
    it('is called off, with nobody moved, if it couldn’t run before Week 1 locked', async () => {
        await open();
        await submit(b, [W, 11]);
        await run('2027-01-08T14:05:00Z');
        expect(await has(b)).toEqual([11, 12, 13, 14, 15]);
        expect((await see()).draft).toMatchObject({ status: 'cancelled', note: expect.stringContaining('before Week 1 locked') });
        expect(await t.value("select count(*)::int from waiver_claims where status = 'pending' and league_id = $1", [league.id])).toBe(0);
    });
    it('the regular waiver run leaves its trades alone, and a trade request can’t be approved while it’s open', async () => {
        await world({ trade_mode: 'waiver', manual_injury_trades: true });
        await open();
        await submit(b, [W, 11]);
        const id = (await t.db.query("insert into trade_requests (league_id, league_member_id, drop_ids, add_ids, reason) values ($1, $2, '{12}', '{101}', 'Hurt') returning id", [league.id, b.id])).rows[0].id;
        await expect(call(a.player, 'review_trade_request', id, true, null)).rejects.toThrow('injury draft is open');
        await t.setNow('2027-01-08T14:01:00Z');
        await call(a.player, 'process_waivers_now', league.id, '00000000-0000-4000-8000-000000000002');
        expect(await claims(b)).toMatchObject([{ status: 'pending' }]);
        await run('2027-01-08T14:05:00Z');
        expect(await has(b)).toEqual([11, 12, 13, 14, 15]);
    });
    it('a list that’s saved just as it runs is either in or refused, never left waiting', async () => {
        await open([1, 2, 11, 21], undefined, '2026-12-28T18:01:00Z');
        await t.setNow('2026-12-28T18:00:59Z');
        const saves = Array.from({ length: 12 }, (_, i) => ({ who: b.player, sql: 'insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank) values ($1, $2, $3, 11, 1)', params: [league.id, b.id, 110 + i] }));
        const wait = (async () => {
            for (let i = 0; i < 20; i++) {
                await t.db.query('select process_injury_drafts()');
                await new Promise((r) => setTimeout(r, 100));
            }
        })();
        await t.together(saves);
        await wait;
        expect(await t.value("select count(*)::int from waiver_claims where status = 'pending' and league_id = $1", [league.id])).toBe(0);
    });
});

describe('after it', () => {
    beforeEach(async () => {
        await open();
        await submit(b, [W, 11]);
        await run();
    });
    it('someone who was swapped out can’t come back, except by the league host', async () => {
        await drop(b, 12);
        await expect(add(b, 11)).rejects.toThrow('swapped out in the injury draft');
        await drop(c, 22);
        await add(c, 11); // another team can have her
        await drop(c, 11);
        await t.setNow('2027-01-26T17:00:00Z');
        await expect(submit(b, [11, 13])).rejects.toThrow('swapped out in the injury draft');
        await submit(b, [X, 13]);
        await t.as(a.player, `select commissioner_roster_move($1, $2, 'She was never hurt')`, [league.id, JSON.stringify([{ gymnast_id: 11, to_member_id: b.id }])]);
        expect(await has(b)).toContain(11);
    });
    it('a waiver trade changed to her is refused, and one that got in doesn’t stop everyone else’s', async () => {
        await t.setNow('2027-01-26T17:00:00Z');
        await submit(b, [X, 13]);
        await submit(c, [Y, 22]);
        await expect(t.as(b.player, 'update waiver_claims set add_gymnast_id = 11 where league_member_id = $1 and status = $2', [b.id, 'pending'])).rejects.toThrow('swapped out in the injury draft');
        await t.db.query('alter table waiver_claims disable trigger user');
        await t.db.query("update waiver_claims set add_gymnast_id = 11 where league_member_id = $1 and status = 'pending'", [b.id]);
        await t.db.query('alter table waiver_claims enable trigger user');
        await call(a.player, 'process_waivers_now', league.id, '00000000-0000-4000-8000-000000000001');
        expect((await claims(b)).map((r) => r.note)).toContain('You swapped her out in the injury draft');
        expect(await has(c)).toContain(Y);
    });
    it('next season she can', async () => {
        await drop(b, 12);
        await t.setNow('2027-10-01T17:00:00Z');
        await add(b, 11);
        expect(await has(b)).toContain(11);
    });
    it('waivers start as usual', async () => {
        await t.setNow('2027-01-06T17:00:00Z');
        await expect(submit(b, [X, 12])).rejects.toThrow('open when the season starts');
    });
    it('comes back with a copy of the league', async () => {
        const before = await see();
        await t.db.query('select league_backups.take($1)', [league.id]);
        await t.db.query('delete from league_members where id = $1', [c.id]);
        await t.db.query('select league_backups.restore($1)', [league.id]);
        expect(await see()).toEqual(before);
        expect(await claims(b)).toMatchObject([{ status: 'won' }]);
    });
});
