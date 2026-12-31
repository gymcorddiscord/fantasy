import { beforeEach, expect, it } from 'vitest';
import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let host: Person;
const call = async (who: Person, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const NAMES = ['Pikachu', 'Eevee', 'Snorlax', 'Mew', 'Ditto', 'Onix', 'Abra', 'Seel', 'Jynx', 'Gengar'];
/** Gymnasts for them, best average first, so an order that leaks would show. */
const IDS = [1, 3, 5, 7, 9, 11, 13, 15, 17, 19];

/** The site draws from ten more than there are aliases, so nobody can work out who's left. */
const DRAWN = [...IDS, 21, 23, 25, 27, 29, 31, 33, 35, 37, 39];

beforeEach(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
});

/** Two teams of five. With 'host' the host has no team. */
async function setUp(mode: 'host' | 'site', settings: object = {}, fill = true) {
    const league = await addLeague(t.db, host, { draft_order: 'fixed', draft_style: 'live', ...settings });
    if (mode === 'host') {
        await t.db.query('delete from league_members where id = $1', [league.host.id]);
        await t.db.query("insert into league_members (league_id, user_id, team_name, is_playing) values ($1, $2, 'Host', false)", [league.id, host.id]);
    }
    await call(host, 'update_league_settings', league.id, JSON.stringify({ alias_mode: mode }));
    const one = mode === 'host' ? await addTeam(t.db, league, await addPlayer(t.db)) : league.host;
    const two = await addTeam(t.db, league, await addPlayer(t.db));
    if (fill) await call(host, 'save_aliases', league.id, JSON.stringify(mode === 'host' ? { add: NAMES.map((name, i) => ({ name, gymnast_id: IDS[i] })) } : { add: NAMES.map((name) => ({ name })), gymnasts: DRAWN }));
    return { league, one, two };
}
const aliasId = async (league: any, name: string) => Number(await t.value('select id from league_aliases where league_id = $1 and name = $2', [league.id, name]));
const order = [0, 1, 0, 1, 0, 1, 0, 1, 0, 1];

it('nobody but a host without a team can see who an alias is, and only until the draft ends', async () => {
    const { league, one } = await setUp('host');
    const seen = await call(host, 'host_aliases', league.id);
    expect(seen.aliases.map((a: any) => [a.name, a.gymnast_id])).toEqual(NAMES.map((n, i) => [n, IDS[i]]));
    const admin = await addPlayer(t.db, 'Admin', { admin: true });
    for (const who of [one.player, admin]) {
        await expect(call(who, 'host_aliases', league.id)).rejects.toThrow(/Only the league host/);
        await expect(call(who, 'save_aliases', league.id, '{}')).rejects.toThrow(/Only the league host/);
        for (const table of ['league_aliases', 'league_alias_gymnasts', 'alias_list_entries', 'live_draft_picks']) await expect(t.as(who, `select * from ${table}`)).rejects.toThrow(/permission denied/);
        const pool = await call(who, 'alias_pool', league.id);
        expect(pool.revealed).toBe(false);
        expect(pool.aliases.map((a: any[]) => a[1])).toEqual([...NAMES].sort());
        expect(pool.aliases.every((a: any[]) => a.length === 2)).toBe(true);
    }
    for (const fn of ['alias_reveal($1, null)', 'alias_choice($1, 1)', "alias_autodraft($1, '{}')", 'alias_waits_for($1)']) await expect(t.as(one.player, `select ${fn}`, [league.id])).rejects.toThrow(/permission denied/);
    await expect(t.as(null, 'select alias_pool($1)', [league.id])).rejects.toThrow(/permission denied/);
    // Ids say nothing about the order the host typed them in.
    const ids = await Promise.all(NAMES.map((n) => aliasId(league, n)));
    expect(ids).not.toEqual([...ids].sort((a, b) => a - b));
});

it('a host who picks the matches can’t get a team', async () => {
    const { league, one } = await setUp('host');
    await t.db.query('delete from league_members where league_id = $1 and user_id = $2', [league.id, host.id]);
    await expect(call(host, 'join_league', league.join_code, 'Sneaky', '#dc2626', '#f5f5fa')).rejects.toThrow(/know who every alias is/);
    // The site matching them instead makes the host forget: the matches are gone, the gymnasts stay.
    await call(host, 'update_league_settings', league.id, JSON.stringify({ alias_mode: 'site' }));
    const now = await call(host, 'host_aliases', league.id);
    expect(now.aliases.every((a: any) => a.gymnast_id === null)).toBe(true);
    expect(now.gymnasts).toEqual(IDS);
    await call(host, 'join_league', league.join_code, 'Fair', '#dc2626', '#f5f5fa');
    await expect(call(host, 'update_league_settings', league.id, JSON.stringify({ alias_mode: 'host' }))).rejects.toThrow(/You have a team/);
});

it('the draft waits until there are enough, every one matched', async () => {
    const { league } = await setUp('host', {}, false);
    const start = () => call(host, 'live_draft_start', league.id);
    await expect(start()).rejects.toThrow(/needs 10 aliases, and there are 0/);
    await call(host, 'save_aliases', league.id, JSON.stringify({ add: NAMES.map((name, i) => ({ name, gymnast_id: i ? IDS[i] : null })) }));
    await expect(start()).rejects.toThrow(/1 of the aliases has no gymnast/);
    await expect(call(host, 'save_aliases', league.id, JSON.stringify({ add: [{ name: 'pikachu', gymnast_id: 3 }] }))).rejects.toThrow(/already is Eevee/);
    await call(host, 'save_aliases', league.id, JSON.stringify({ add: [{ name: ' pikachu ', gymnast_id: 1 }] }));
    expect(await t.value('select count(*)::int from league_aliases where league_id = $1', [league.id])).toBe(10);
    await expect(call(host, 'save_aliases', league.id, JSON.stringify({ change: { id: await aliasId(league, 'Mew'), name: 'DITTO' } }))).rejects.toThrow(/already have an alias/);
    // Someone who left her team counts as nobody.
    await t.db.query('update gymnasts set active = false where id = 3');
    await expect(start()).rejects.toThrow(/has no gymnast/);
    await t.db.query('update gymnasts set active = true where id = 3');
    await start();
    await expect(call(host, 'save_aliases', league.id, JSON.stringify({ add: [{ name: 'Late' }] }))).rejects.toThrow(/draft has started/);
    await expect(call(host, 'update_league_settings', league.id, JSON.stringify({ alias_mode: '' }))).rejects.toThrow(/draft has started/);
});

it('a live draft shows aliases, then everyone at once', async () => {
    const { league, one, two } = await setUp('host');
    await call(two.player, 'save_draft_list', two.id, [-(await aliasId(league, 'Seel')), -(await aliasId(league, 'Mew'))]);
    // A page from before aliases can't empty the list without a word.
    await expect(call(two.player, 'save_draft_list', two.id, [7])).rejects.toThrow(/drafts aliases/);
    expect(await call(two.player, 'my_alias_list', two.id)).toEqual([String(-(await aliasId(league, 'Seel'))), String(-(await aliasId(league, 'Mew')))]);
    expect(await call(one.player, 'my_alias_list', two.id)).toEqual([]);
    await call(host, 'live_draft_start', league.id);
    const teams = [one, two];
    let view: any;
    for (const [n, seat] of order.entries()) {
        const who = teams[seat];
        if (n === 1) {
            await expect(call(host, 'live_draft_pick', league.id, n, -(await aliasId(league, NAMES[1])))).rejects.toThrow(/only the player can make this pick/);
            await expect(call(who.player, 'live_draft_pick', league.id, n, -(await aliasId(league, NAMES[0])))).rejects.toThrow(/Pikachu is already taken/);
            // Trying real gymnasts says nothing about who's in it.
            for (const id of [1, 2, 3]) await expect(call(who.player, 'live_draft_pick', league.id, n, id)).rejects.toThrow('That alias isn\'t in this draft');
        }
        if (n === 5) {
            const last = await call(host, 'live_draft_undo', league.id, n);
            expect(last.picks).toHaveLength(4);
            if (last.paused_ms !== null) await call(host, 'live_draft_pause', league.id, false);
            await call(teams[order[4]].player, 'live_draft_pick', league.id, 4, -(await aliasId(league, NAMES[4])));
        }
        view = await call(who.player, 'live_draft_pick', league.id, n, -(await aliasId(league, NAMES[n])), n, n >= 5 ? 1 : 0);
        if (n < 9) {
            expect(view.picks.every((p: any[]) => p[1] < 0)).toBe(true);
            expect(await t.value('select count(*)::int from roster_gymnasts where league_id = $1', [league.id])).toBe(0);
            expect(await t.value('select count(*)::int from live_draft_picks where league_id = $1 and gymnast_id is not null', [league.id])).toBe(0);
            expect(await t.value('select count(*)::int from league_transaction_items i join league_transactions x on x.id = i.transaction_id where x.league_id = $1', [league.id])).toBe(0);
        }
    }
    expect(view.phase).toBe('done');
    expect(view.from).toBe(0);
    expect(view.picks.map((p: any[]) => p[1])).toEqual(IDS);
    expect(await roster(t.db, one)).toEqual([1, 5, 9, 13, 17]);
    expect(await roster(t.db, two)).toEqual([3, 7, 11, 15, 19]);
    const pool = await call(two.player, 'alias_pool', league.id);
    expect(pool.aliases.find((a: any[]) => a[1] === 'Eevee').slice(2)).toEqual([3, two.id]);
    const { rows } = await t.db.query('select i.gymnast_id from league_transaction_items i join league_transactions x on x.id = i.transaction_id where x.league_id = $1 order by i.id', [league.id]);
    expect(rows.map((r) => Number(r.gymnast_id))).toEqual(IDS);
});

it('canceling gives nothing away', async () => {
    const { league, one } = await setUp('host');
    await call(host, 'live_draft_start', league.id);
    await call(one.player, 'live_draft_pick', league.id, 0, -(await aliasId(league, 'Mew')));
    await call(host, 'live_draft_pause', league.id, true);
    expect((await call(host, 'live_draft_cancel', league.id, 1)).phase).toBe('lobby');
    expect((await call(one.player, 'alias_pool', league.id)).revealed).toBe(false);
    await call(host, 'live_draft_start', league.id);
});

it('the site matches them at random, after the last pick, so there is nothing to find before', async () => {
    const seen = new Set<string>();
    for (let i = 0; i < 4; i++) {
        const { league, one, two } = await setUp('site', { draft_style: 'autodraft' });
        await call(two.player, 'save_draft_list', two.id, [-(await aliasId(league, 'Abra')), -(await aliasId(league, 'Seel'))]);
        expect((await call(host, 'host_aliases', league.id)).aliases.every((a: any) => a.gymnast_id === null)).toBe(true);
        expect(await t.value('select count(gymnast_id)::int from league_aliases where league_id = $1', [league.id])).toBe(0);
        await call(host, 'run_autodraft_now', league.id);
        const all = [...(await roster(t.db, one)), ...(await roster(t.db, two))];
        expect(new Set(all).size).toBe(10);
        expect(all.every((g) => DRAWN.includes(g))).toBe(true);
        const mine = (await call(two.player, 'alias_pool', league.id)).aliases.filter((a: any[]) => a[3] === two.id).map((a: any[]) => a[1]);
        // The host picks first and at random, so may have taken one of the two.
        expect(mine.includes('Abra') || mine.includes('Seel')).toBe(true);
        seen.add(all.join());
        await t.db.query('delete from leagues where id = $1', [league.id]);
    }
    expect(seen.size).toBeGreaterThan(1);
});

it('someone who leaves her team during a slow draft doesn’t stop it from ending', async () => {
    const { league, one, two } = await setUp('host');
    await call(host, 'live_draft_start', league.id);
    await t.db.query('update gymnasts set active = false where id = 5');
    for (const [n, seat] of order.entries()) await call([one, two][seat].player, 'live_draft_pick', league.id, n, -(await aliasId(league, NAMES[n])));
    const mine = await roster(t.db, one);
    expect(mine).toHaveLength(5);
    expect(mine).not.toContain(5);
    await t.db.query('update gymnasts set active = true where id = 5');
});

it('autopick, the bot and spec mode only know aliases', async () => {
    const { league, one, two } = await setUp('host');
    const code = (await t.as(host, 'select set_draft_watch_link($1, true) v', [league.id]))[0].v;
    await call(one.player, 'save_draft_list', one.id, [-(await aliasId(league, 'Jynx'))]);
    await call(host, 'live_draft_start', league.id);
    await call(one.player, 'live_draft_set_autopick', league.id, true);
    await call(two.player, 'live_draft_sync', league.id);
    await t.setNow('2026-12-28T17:03:00Z');
    await t.value('select process_live_drafts()');
    expect(Number(await t.value('select alias_id from live_draft_picks where league_id = $1 and n = 0', [league.id]))).toBe(await aliasId(league, 'Jynx'));
    const watcher = await addPlayer(t.db, 'Watcher');
    const v = await call(watcher, 'draft_watch', code);
    expect(v.picks[0][1]).toBe(-(await aliasId(league, 'Jynx')));
    expect(v.league.aliases).toHaveLength(10);
    expect(v.league.aliases.every((a: any[]) => a.length === 2)).toBe(true);
});

it('the bot never says an alias’s school in a slow draft, not even once everyone knows who she is', async () => {
    const { league, one, two } = await setUp('host', { slow_draft: true, autodraft_start_at: '2026-12-28T16:59:00Z' });
    await t.db.query(`update discord_settings set live_on = true, test_on = true, live_channel_id = '300'`);
    await t.db.query(`insert into league_discord (league_id, status, channel_id) values ($1, 'closed', 'chan')`, [league.id]);
    await t.value('select process_live_drafts()');
    const picks: any[] = [];
    let kind = '';
    for (const [n, seat] of order.entries()) {
        await call([one, two][seat].player, 'live_draft_pick', league.id, n, -(await aliasId(league, NAMES[n])));
        const m = (await t.value('select slow_draft_next_message($1)', [league.id])) as any;
        kind = m.kind;
        picks.push(...m.picks);
    }
    expect(kind).toBe('done');
    expect(picks.map((p) => p.gymnast)).toEqual(NAMES);
    expect(picks.every((p) => p.school === null)).toBe(true);
});

it('limits and hard mode go off with it', async () => {
    const league = await addLeague(t.db, host, { draft_style: 'live', pool_limit: 'one_per_school', hard_mode: true });
    await call(host, 'update_league_settings', league.id, JSON.stringify({ alias_mode: 'site' }));
    expect((await t.db.query('select pool_limit, hard_mode, alias_mode from leagues where id = $1', [league.id])).rows[0]).toEqual({ pool_limit: null, hard_mode: false, alias_mode: 'site' });
});

it('a backup brings aliases, lists and picks back', async () => {
    const { league, one } = await setUp('host');
    await call(one.player, 'save_draft_list', one.id, [-(await aliasId(league, 'Mew'))]);
    await call(host, 'live_draft_start', league.id);
    await call(one.player, 'live_draft_pick', league.id, 0, -(await aliasId(league, 'Mew')));
    await t.db.query('select league_backups.take($1)', [league.id]);
    await t.db.query('delete from leagues where id = $1', [league.id]);
    await t.db.query('select league_backups.restore($1)', [league.id]);
    expect(await t.value('select count(*)::int from league_aliases where league_id = $1', [league.id])).toBe(10);
    expect(await t.value('select count(alias_id)::int from live_draft_picks where league_id = $1', [league.id])).toBe(1);
    expect(await t.value('select count(*)::int from alias_list_entries where league_id = $1', [league.id])).toBe(1);
});

it('handing over the league makes the matches nobody’s to know', async () => {
    const { league, one } = await setUp('host');
    await call(host, 'hand_over_league', one.id);
    expect(await t.value('select alias_mode from leagues where id = $1', [league.id])).toBe('site');
    const now = await call(one.player, 'host_aliases', league.id);
    expect(now.aliases.every((a: any) => a.gymnast_id === null)).toBe(true);
    expect(now.gymnasts).toEqual(IDS);
});

/** A drafted league with two spare aliases, in Week 2, when waivers are open. */
async function drafted(mode: 'host' | 'site') {
    const x = await setUp(mode, { draft_style: 'autodraft', trade_mode: 'waiver', waiver_start_week: 2 });
    await call(host, 'save_aliases', x.league.id, JSON.stringify(mode === 'host' ? { add: [{ name: 'Mewtwo', gymnast_id: 2 }, { name: 'Zubat', gymnast_id: 4 }] } : { add: [{ name: 'Mewtwo' }, { name: 'Zubat' }], gymnasts: [...DRAWN, 2, 4] }));
    await call(host, 'run_autodraft_now', x.league.id);
    const pool = await call(x.one.player, 'alias_pool', x.league.id);
    const left = pool.aliases.filter((a: any[]) => a.length !== 4);
    return { ...x, left: left.map((a: any[]) => Number(a[0])), known: pool.aliases.filter((a: any[]) => a.length === 4) };
}
const file = (team: any, league: any, add: object, drop: number | null = null, rank = 1) =>
    t.as(team.player, 'insert into waiver_claims (league_id, league_member_id, add_gymnast_id, add_alias_id, drop_gymnast_id, rank) values ($1, $2, $3, $4, $5, $6)', [
        league.id,
        team.id,
        (add as any).gymnast ?? null,
        (add as any).alias ?? null,
        drop,
        rank
    ]);

it('aliases nobody drafted stay secret, and nobody can fish for them', async () => {
    for (const mode of ['host', 'site'] as const) {
        const { league, one, left, known } = await drafted(mode);
        expect(left).toHaveLength(2);
        expect(known).toHaveLength(10);
        const taken = new Set((await t.db.query('select gymnast_id from roster_gymnasts where league_id = $1', [league.id])).rows.map((r) => Number(r.gymnast_id)));
        // Before Week 1: dropping someone to draw another alias isn't possible, taking her back is.
        const mine = await roster(t.db, one);
        await t.as(one.player, 'delete from roster_gymnasts where league_member_id = $1 and gymnast_id = $2', [one.id, mine[0]]);
        for (const id of [2, 4, 6, ...DRAWN].filter((g) => !taken.has(g))) {
            await expect(t.as(one.player, 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, $3)', [league.id, one.id, id])).rejects.toThrow(/come from the draft and from trades/);
        }
        await t.as(one.player, 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, $3)', [league.id, one.id, mine[0]]);
        await t.setNow('2027-01-18T17:00:00Z');
        const hidden = (await t.db.query('select gymnast_id from league_aliases where league_id = $1 and known_at is null', [league.id])).rows.map((r) => r.gymnast_id);
        for (const id of [...hidden.filter(Boolean).map(Number), 6]) await expect(file(one, league, { gymnast: id }, mine[0])).rejects.toThrow('Pick an alias. Only gymnasts who have been on a team here');
        await t.setNow('2026-12-28T17:00:00Z');
        await t.db.query('delete from leagues where id = $1', [league.id]);
    }
});

it('a waiver wire trade for an alias says who it is when it goes through', async () => {
    for (const mode of ['host', 'site'] as const) {
        const { league, one, two, left } = await drafted(mode);
        await t.setNow('2027-01-18T17:00:00Z');
        const [a, b] = [await roster(t.db, one), await roster(t.db, two)];
        const other = null as Awaited<ReturnType<typeof drafted>> | null;
        if (other) await expect(file(one, league, { alias: other.left[0] }, a[0])).rejects.toThrow(/isn't in this league/);
        await file(one, league, { alias: left[0] }, a[0]);
        await expect(file(one, league, { alias: left[0] }, a[0])).rejects.toThrow(/duplicate|unique/);
        await file(two, league, { alias: left[0] }, b[0]);
        await file(two, league, { alias: left[1] }, b[1], 2);
        const [claim] = await t.as(one.player, 'select * from waiver_claims where league_member_id = $1', [one.id]);
        expect(claim.add_gymnast_id).toBeNull();
        // Someone is waiting for it, so the host can't change it now.
        await expect(call(host, 'save_aliases', league.id, JSON.stringify({ remove: [left[0]] }))).rejects.toThrow(mode === 'host' ? /trade list, so it can't change/ : /can't be removed after the draft/);
        // A host with a team can't find out what someone is asking for by trying: a new name is always fine.
        if (mode === 'site') for (const id of left) await call(host, 'save_aliases', league.id, JSON.stringify({ change: { id, name: `Renamed ${id}` } }));
        await t.db.query("select run_waivers_internal($1, null, null, null)", [league.id]);
        const got = (await t.db.query('select league_member_id m, status, add_gymnast_id g from waiver_claims where league_id = $1 order by id', [league.id])).rows;
        expect(got.map((r) => r.status).sort()).toEqual(['lost', 'won', 'won']);
        const names = new Map((await call(two.player, 'alias_pool', league.id)).aliases.map((x: any[]) => [Number(x[0]), x[2]]));
        const now = [...(await roster(t.db, one)), ...(await roster(t.db, two))];
        for (const id of left) expect(now).toContain(Number(names.get(id)));
        // The one who was dropped is known, so she's added by name. An alias that's known by now turns into her.
        const dropped = [a[0], b[0], b[1]].filter((g) => !now.includes(g));
        const mine = await roster(t.db, one);
        await file(one, league, { gymnast: dropped[0] }, mine[0]);
        const id = Number(await t.value('select id from league_aliases where league_id = $1 and gymnast_id = $2', [league.id, dropped[1] ?? dropped[0]]));
        await file(one, league, { alias: id }, mine[1]);
        expect(await t.value('select count(*)::int from waiver_claims where league_id = $1 and status = $2 and add_alias_id is null', [league.id, 'pending'])).toBe(2);
        await t.setNow('2026-12-28T17:00:00Z');
        await t.db.query('delete from leagues where commissioner_id = $1', [host.id]);
    }
});

it('trades the host approves and the host’s own moves take aliases', async () => {
    const { league, one, two, left } = await drafted('host');
    await t.db.query("update leagues set trade_mode = 'no_trades' where id = $1", [league.id]);
    await t.setNow('2027-01-18T17:00:00Z');
    const [a, b] = [await roster(t.db, one), await roster(t.db, two)];
    const hidden = Number(await t.value('select gymnast_id from league_aliases where id = $1', [left[0]]));
    // The same answer for someone behind an alias and someone who isn't in this league at all.
    for (const g of [hidden, 6]) await expect(call(one.player, 'request_trade', league.id, [a[0]], [g], 'She is hurt')).rejects.toThrow('Pick an alias. Only gymnasts who have been on a team here can be added by name');
    const id = await call(one.player, 'request_trade', league.id, [a[0]], [-left[0]], 'She is hurt');
    await expect(call(host, 'save_aliases', league.id, JSON.stringify({ change: { id: left[0], name: 'New', gymnast_id: 8 } }))).rejects.toThrow(/can't change/);
    expect(await call(host, 'review_trade_request', id, true, null)).toBe('approved');
    const who = Number(await t.value('select gymnast_id from league_aliases where id = $1', [left[0]]));
    expect(await roster(t.db, one)).toContain(who);
    await expect(call(host, 'commissioner_roster_move', league.id, JSON.stringify([{ gymnast_id: 6, to_member_id: two.id }]), 'A fix')).rejects.toThrow(/Pick an alias/);
    await call(host, 'commissioner_roster_move', league.id, JSON.stringify([{ gymnast_id: b[0], from_member_id: two.id }, { gymnast_id: -left[1], to_member_id: two.id }]), 'A fix');
    expect(await roster(t.db, two)).toContain(Number(await t.value('select gymnast_id from league_aliases where id = $1', [left[1]])));
    expect((await call(two.player, 'alias_pool', league.id)).aliases.every((x: any[]) => x.length === 4)).toBe(true);
    // More for later in the season.
    await expect(call(host, 'save_aliases', league.id, JSON.stringify({ add: [{ name: 'Muk' }] }))).rejects.toThrow(/Pick a gymnast for every/);
    await expect(call(host, 'save_aliases', league.id, JSON.stringify({ add: [{ name: 'eevee', gymnast_id: 8 }] }))).rejects.toThrow(/already have an alias/);
    await call(host, 'save_aliases', league.id, JSON.stringify({ add: [{ name: 'Muk', gymnast_id: 8 }] }));
    const muk = await aliasId(league, 'Muk');
    const [c] = await roster(t.db, one);
    await call(one.player, 'request_trade', league.id, [c], [-muk], 'She is hurt');
    await expect(call(host, 'save_aliases', league.id, JSON.stringify({ change: { id: muk, name: 'Muk', gymnast_id: 10 } }))).rejects.toThrow(/can't change/);
    // Injuries are public, so saying that an alias is hurt would tell who it is. The host can pick someone else.
    await t.db.query("update gymnasts set injury_status = 'long_term' where id = 8");
    expect((await call(two.player, 'alias_pool', league.id)).aliases.find((x: any[]) => x[1] === 'Muk')).toHaveLength(2);
    await call(host, 'save_aliases', league.id, JSON.stringify({ change: { id: muk, name: 'Muk', gymnast_id: 10 } }));
    await t.db.query("update gymnasts set injury_status = 'healthy' where id = 8");
    await t.setNow('2026-12-28T17:00:00Z');
});

it('the site needs a gymnast for every new alias', async () => {
    const { league } = await drafted('site');
    await expect(call(host, 'save_aliases', league.id, JSON.stringify({ add: [{ name: 'Muk' }] }))).rejects.toThrow(/Add 1 more gymnast first/);
    await call(host, 'save_aliases', league.id, JSON.stringify({ add: [{ name: 'Muk' }], gymnasts: [8] }));
    expect((await call(host, 'host_aliases', league.id)).gymnasts).toEqual([...DRAWN, 2, 4, 8].sort((a, b) => a - b));
});

it('a league that drafted elsewhere can use aliases for trades', async () => {
    const league = await addLeague(t.db, host, { draft_style: 'previously_drafted', trade_mode: 'waiver', waiver_start_week: 2 });
    for (const g of [1, 3]) await t.db.query('insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, $3)', [league.id, league.host.id, g]);
    await t.setNow('2027-01-18T17:00:00Z');
    const empty = await addTeam(t.db, league, await addPlayer(t.db));
    await expect(call(host, 'update_league_settings', league.id, JSON.stringify({ alias_mode: 'site' }))).rejects.toThrow(/Add everyone's gymnasts first/);
    await t.db.query('insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, 9)', [league.id, empty.id]);
    // One that waits for a real gymnast doesn't get in the way of the others.
    await file(league.host, league, { gymnast: 7 }, 1);
    await call(host, 'update_league_settings', league.id, JSON.stringify({ alias_mode: 'site' }));
    expect(await t.value('select status from waiver_claims where league_id = $1', [league.id])).toBe('invalid');
    await call(host, 'save_aliases', league.id, JSON.stringify({ add: [{ name: 'Muk' }], gymnasts: DRAWN.filter((g) => ![1, 3, 9].includes(g)) }));
    const pool = await call(host, 'alias_pool', league.id);
    expect(pool).toMatchObject({ revealed: true, waits_for: null });
    expect(pool.aliases.map((a: any[]) => a.slice(1))).toEqual(expect.arrayContaining([['Muk'], [null, 1, null], [null, 3, null], [null, 9, null]]));
    const muk = Number(pool.aliases.find((a: any[]) => a[1] === 'Muk')[0]);
    // A typo can still be fixed while nobody asked for it.
    await call(host, 'save_aliases', league.id, JSON.stringify({ change: { id: muk, name: 'Grimer' } }));
    await file(league.host, league, { alias: muk }, 1);
    await t.db.query('select run_waivers_internal($1, null, null, null)', [league.id]);
    const got = await roster(t.db, league.host);
    expect(got).toHaveLength(2);
    expect(got).toContain(3);
    await expect(call(host, 'save_aliases', league.id, JSON.stringify({ change: { id: muk, name: 'Muk' } }))).rejects.toThrow(/Everyone knows/);
    await call(host, 'save_aliases', league.id, JSON.stringify({ add: [{ name: 'Abra' }], gymnasts: [2, 4, 6] }));
    await file(league.host, league, { alias: await aliasId(league, 'Abra') }, 3, 5);
    await file(league.host, league, { gymnast: 1 }, 3);
    await expect(file(league.host, league, { gymnast: 8 }, 3)).rejects.toThrow(/Pick an alias/);
    await call(host, 'update_league_settings', league.id, JSON.stringify({ alias_mode: '' }));
    expect(await t.value('select status from waiver_claims where league_id = $1 and rank = 5', [league.id])).toBe('invalid');
    await file(league.host, league, { gymnast: 8 }, 3);
    await t.setNow('2026-12-28T17:00:00Z');
});

it('a host with a team can’t find out early who’s who, or get around it later', async () => {
    const { league, one, two } = await setUp('site', { draft_style: 'autodraft', trade_mode: 'waiver', waiver_start_week: 2 });
    const mew = await aliasId(league, 'Mew');
    await expect(call(host, 'commissioner_roster_move', league.id, JSON.stringify([{ gymnast_id: -mew, to_member_id: one.id }]), 'A look')).rejects.toThrow(/when the draft ends/);
    expect(await t.value('select count(gymnast_id)::int from league_aliases where league_id = $1', [league.id])).toBe(0);
    await call(host, 'save_aliases', league.id, JSON.stringify({ gymnasts: DRAWN.slice(1) }));
    await expect(call(host, 'run_autodraft_now', league.id)).rejects.toThrow(/needs 20 gymnasts to match, and there are 19/);
    await call(host, 'save_aliases', league.id, JSON.stringify({ gymnasts: DRAWN }));
    await call(host, 'run_autodraft_now', league.id);
    // Off, a gymnast by name and on again.
    await expect(call(host, 'update_league_settings', league.id, JSON.stringify({ alias_mode: '' }))).rejects.toThrow(/can't change/);
    // One new alias for one new gymnast.
    await expect(call(host, 'save_aliases', league.id, JSON.stringify({ add: [{ name: 'Star' }, { name: 'Star 2' }], gymnasts: [2] }))).rejects.toThrow(/Add 1 more gymnast first/);
    expect(await roster(t.db, two)).toHaveLength(5);
});

it('an alias has no characters nobody can see', async () => {
    const { league } = await setUp('host', {}, false);
    await expect(call(host, 'save_aliases', league.id, JSON.stringify({ add: [{ name: '\u200b' }] }))).rejects.toThrow(/Type a name/);
    await call(host, 'save_aliases', league.id, JSON.stringify({ add: [{ name: ' Pika\u200bchu\u202e  Jr ' }, { name: 'Flabébé' }, { name: 'ピカチュウ' }] }));
    expect((await call(host, 'host_aliases', league.id)).aliases.map((a: any) => a.name)).toEqual(['Pikachu Jr', 'Flabébé', 'ピカチュウ']);
});

it('a team that was removed before aliases can come back', async () => {
    const league = await addLeague(t.db, host, { draft_style: 'previously_drafted' });
    const gone = await addTeam(t.db, league, await addPlayer(t.db));
    await t.db.query('insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, 1), ($1, $3, 3)', [league.id, league.host.id, gone.id]);
    await call(host, 'host_remove_team', gone.id);
    await call(host, 'update_league_settings', league.id, JSON.stringify({ alias_mode: 'site' }));
    await call(host, 'restore_removed_team', (await t.value('select id from removed_teams where league_id = $1', [league.id])) as number);
    expect(await t.value('select count(*)::int from roster_gymnasts where league_id = $1', [league.id])).toBe(2);
});

it('aliases and the wheel don’t go together', async () => {
    const { league } = await setUp('site');
    await expect(call(host, 'wheel_settings', league.id, 'school')).rejects.toThrow(/can't use the wheel/);
    await call(host, 'update_league_settings', league.id, JSON.stringify({ alias_mode: '' }));
    await call(host, 'wheel_settings', league.id, 'school');
    // Turning them on turns the wheel off, like it does with draft limits.
    await call(host, 'update_league_settings', league.id, JSON.stringify({ alias_mode: 'site' }));
    expect(await t.value('select draft_wheel from leagues where id = $1', [league.id])).toBeNull();
});

it('a league with aliases has no injury draft', async () => {
    await t.db.query('update injury_draft_settings set first_season = 2027');
    const { league } = await setUp('site');
    expect((await call(host, 'injury_draft', league.id)).on).toBe(false);
    await t.db.query('update leagues set autodraft_completed_at = now() where id = $1', [league.id]);
    await expect(call(host, 'save_injury_draft', league.id, '2027-01-05T17:00:00Z', [1])).rejects.toThrow(/don't work with aliases yet/);
});

it('aliases and draft themes don’t go together', async () => {
    const { league } = await setUp('site', { roster_size: 5 });
    const themes = [{ every_team: ['class:SR'] }, { round_themes: [{ t: 'transfers', n: 'Transfers' }] }];
    for (const patch of themes) {
        await expect(call(host, 'update_league_settings', league.id, JSON.stringify(patch))).rejects.toThrow(/can't have draft themes/);
    }
    for (const patch of themes) {
        await call(host, 'update_league_settings', league.id, JSON.stringify({ alias_mode: '', every_team: [], round_themes: null, ...patch }));
        // Turning aliases on drops the themes, like draft limits.
        await call(host, 'update_league_settings', league.id, JSON.stringify({ alias_mode: 'site' }));
        expect((await t.db.query('select alias_mode, every_team, round_themes from leagues where id = $1', [league.id])).rows[0]).toEqual({ alias_mode: 'site', every_team: null, round_themes: null });
    }
});

it('a move or a trade that fails doesn’t say who an alias is', async () => {
    for (const mode of ['host', 'site'] as const) {
        const { league, one, left } = await drafted(mode);
        await t.setNow('2027-01-18T17:00:00Z');
        // A trade that can't go through picks no gymnast.
        const matched = () => t.value('select array_agg(gymnast_id order by id) from league_aliases where league_id = $1', [league.id]);
        const before = await matched();
        await file(one, league, { alias: left[0] });
        await t.db.query('select run_waivers_internal($1, null, gen_random_uuid(), null)', [league.id]);
        expect(await t.value('select status from waiver_claims where league_id = $1', [league.id])).toBe('invalid');
        expect(await matched()).toEqual(before);
        // The same answer for everyone, whoever it is.
        const answers = new Set<string>();
        for (const g of [2, 4, 6, 8]) {
            await call(host, 'commissioner_roster_move', league.id, JSON.stringify([{ gymnast_id: -left[0], to_member_id: one.id }, { gymnast_id: g }]), 'a note').catch((e) => answers.add(e.message));
        }
        expect([...answers]).toEqual(['Each gymnast has to move somewhere new']);
        await expect(call(host, 'commissioner_roster_move', league.id, JSON.stringify([{ gymnast_id: -left[0], to_member_id: one.id }, { gymnast_id: -left[0], to_member_id: one.id }]), 'a note')).rejects.toThrow(/appears twice/);
        expect(await matched()).toEqual(before);
        await t.setNow('2026-12-28T17:00:00Z');
    }
});

it('no trades before the draft', async () => {
    const { league, one } = await setUp('site', { draft_style: 'autodraft', trade_mode: 'waiver', waiver_start_week: 2 });
    const alias = await t.value('select id from league_aliases where league_id = $1 limit 1', [league.id]);
    await t.setNow('2027-01-18T17:00:00Z');
    await expect(file(one, league, { alias: Number(alias) })).rejects.toThrow(/when the draft ends/);
});

it('aliases can’t go on while someone is on a team already', async () => {
    const league = await addLeague(t.db, host, { draft_style: 'autodraft' });
    await t.db.query('insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, 1)', [league.id, league.host.id]);
    await expect(call(host, 'update_league_settings', league.id, JSON.stringify({ alias_mode: 'site' }))).rejects.toThrow(/off every team first/);
});

it('a backup comes back after a player deleted their account', async () => {
    const { league, two } = await drafted('site');
    await t.db.query('select league_backups.take($1)', [league.id]);
    await t.db.query('delete from auth.users where id = $1', [two.player.id]);
    await t.db.query('select league_backups.restore($1)', [league.id]);
    expect(Number(await t.value('select count(*) from league_aliases where league_id = $1 and known_at is not null', [league.id]))).toBe(10);
});

it('names have to be readable', async () => {
    const { league } = await setUp('site', {}, false);
    for (const name of ['\u2800', '\u115f', '\u{E0041}', 'a\u0007', 'a' + '\u0301'.repeat(8)]) {
        await expect(call(host, 'save_aliases', league.id, JSON.stringify({ add: [{ name }] }))).rejects.toThrow(/Type (a name|it again)/);
    }
    await call(host, 'save_aliases', league.id, JSON.stringify({ add: [{ name: 'Flabébé' }, { name: 'ピカチュウ' }, { name: 'Nidoran♀' }] }));
});
