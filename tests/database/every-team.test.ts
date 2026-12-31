import { beforeEach, describe, expect, it } from 'vitest';
import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import type { Gymnast } from '../../frontend/src/lib/api';
import { turnOf } from '../../frontend/src/lib/everyTeam';
import { useDatabase, type Person } from './db';

// Made-up data: 300 gymnasts take turns in 10 schools, best first. mix() below gives them years, events, transfers and so on.
const t = useDatabase();
let host: Person;
const call = async (who: Person, fn: string, ...args: unknown[]) => (await t.as(who, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as v`, args))[0].v;
const run = (sql: string, args: unknown[] = []) => t.db.query(sql, args);
const FOUR = ['class:SR', 'transfers', 'events:4', 'events:3'];

/** Only these gymnasts can be drafted, so a kind can run out. */
const set = (ids: number[], what: string) => run(`update gymnasts set ${what} where id = any ($1)`, [ids]);
const transfers = async (ids: number[]) => {
    await run('delete from gymnast_transfers');
    await run('insert into gymnast_transfers select unnest($1::bigint[])', [ids]);
};
const masks = async (league: any) => new Map((await run('select id::int, mask from every_team_masks($1)', [league.id])).rows.map((r: any) => [r.id, r.mask]));

/** The most spots a team fills with one gymnast each, worked out the slow way. */
function filled(fits: number[], kinds: number) {
    const by = new Map<number, number>();
    const place = (i: number, tried: Set<number>): boolean => {
        for (let k = 0; k < kinds; k++) {
            if (!(fits[i] & (1 << k)) || tried.has(k)) continue;
            tried.add(k);
            if (!by.has(k) || place(by.get(k)!, tried)) return by.set(k, i), true;
        }
        return false;
    };
    fits.forEach((_, i) => place(i, new Set()));
    return by.size;
}
async function expectOneOfEach(league: any, teams: any[], size: number) {
    const m = await masks(league);
    for (const x of teams) {
        const r = (await roster(t.db, x)) as number[];
        expect(r).toHaveLength(size);
        expect(filled(r.map((id) => m.get(id) ?? 0), league.every_team.length), `team ${x.id}`).toBe(league.every_team.length);
    }
}
/** The site works out who can be picked by itself, for practice drafts and to say so at once. It has to agree with the database. */
async function expectSiteAgrees(league: any, teams: any[], size: number) {
    const fits = await masks(league);
    const pool = (await run(`select id::int, injury_status as "injuryStatus" from gymnasts where active`)).rows as Gymnast[];
    const rosters = await Promise.all(teams.map((x) => roster(t.db, x) as Promise<number[]>));
    for (const [i, x] of teams.entries()) {
        if (rosters[i].length >= size) continue;
        const db = (await run('select fits, ok, why from every_team_turn($1, $2) order by 1', [league.id, x.id])).rows;
        const site = turnOf({ kinds: league.every_team, fits }, pool, new Set(rosters.flat()), rosters, rosters[i], size);
        const one = (m: number) => pool.find((g) => !rosters.flat().includes(g.id) && g.injuryStatus !== 'long_term' && (fits.get(g.id) ?? 0) === m)!.id;
        expect(site === null, `anyone, team ${i}`).toBe(db.length === 0);
        if (site) expect(db.map((r: any) => [site.ok(one(r.fits)), site.ok(one(r.fits)) ? null : site.why(one(r.fits)).replace(/\.$/, '')])).toEqual(db.map((r: any) => [r.ok, r.ok ? null : r.why]));
    }
}
async function setUp(settings: object, teams = 3) {
    const league = await addLeague(t.db, host, { draft_style: 'live', draft_order: 'snake', every_team: FOUR, ...settings });
    const all = [league.host];
    while (all.length < teams) all.push(await addTeam(t.db, league, await addPlayer(t.db)));
    return { league, teams: all };
}
const here = (league: any) => run('insert into live_draft_seats (league_member_id, seen_at) select id, now() from league_members where league_id = $1 on conflict (league_member_id) do update set seen_at = now()', [league.id]);

beforeEach(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
    // Ends in 0: transfer. Every third: no floor score, so three events. Freshmen: none.
    await run(`update gymnasts set active = id <= 300, injury_status = 'healthy', class_year = (array['FR', 'SO', 'JR', 'SR'])[1 + id % 4],
                 vault_avg = case when id % 4 = 0 then null else 9.9 end, bars_avg = case when id % 4 = 0 then null else 9.8 end,
                 beam_avg = case when id % 4 = 0 then null else 9.7 end, floor_avg = case when id % 4 = 0 or id % 3 = 0 then null else 9.8 end`);
    // The clock starts over with every test, so an injury from an earlier one would count too.
    await run('delete from gymnast_injuries');
    await transfers(Array.from({ length: 30 }, (_, i) => (i + 1) * 10));
});

describe('themes', () => {
    const pool = async (limit: string): Promise<number[]> => (await run('select id::int from pool_gymnasts($1) where id <= 300 order by 1', [limit])).rows.map((r: any) => r.id);
    const all = Array.from({ length: 300 }, (_, i) => i + 1);

    it('one kind adds up and different kinds narrow it down', async () => {
        await set([5, 9], `class_year = 'R-SO'`);
        await set([7], `class_year = '5TH'`);
        await set([11, 12], `injury_status = 'short_term'`);
        const year = (id: number) => (id === 7 ? '5TH' : id === 5 || id === 9 ? 'SO' : ['FR', 'SO', 'JR', 'SR'][id % 4]);
        expect(await pool('class:SO')).toEqual(all.filter((id) => year(id) === 'SO'));
        expect(await pool('class:SR')).toEqual(all.filter((id) => year(id) === 'SR'));
        expect(await pool('class:5TH')).toEqual([7]);
        expect(await pool('freshmen+class:5TH')).toEqual(all.filter((id) => ['FR', '5TH'].includes(year(id))));
        const c1 = new Set(await pool('conference:Conference 1'));
        expect(await pool('class:JR+class:SR+conference:Conference 1')).toEqual(all.filter((id) => ['JR', 'SR'].includes(year(id)) && c1.has(id)));
        expect(await pool('events:3')).toEqual(all.filter((id) => id % 4 !== 0 && id % 3 === 0));
        expect(await pool('events:4+transfers')).toEqual(all.filter((id) => id % 4 !== 0 && id % 3 !== 0 && id % 10 === 0));
        expect(await pool('injured')).toEqual([11, 12]);
        await run('delete from gymnast_facts');
        await run(`insert into gymnast_facts (gymnast_id, home_state, home_country, elite) values (1, 'Texas', null, true), (2, null, 'Canada', false), (3, null, null, false)`);
        expect(await pool('elite')).toEqual([1]);
        expect(await pool('abroad')).toEqual([2]);
    });

    it('members can ask who fits, nobody else, and a draft pool still can’t be one', async () => {
        const v = await call(host, 'theme_gymnasts', ['transfers', 'class:SR']);
        expect(v.transfers.filter((id: number) => id <= 300)).toHaveLength(30);
        await expect(t.as(null, `select theme_gymnasts('{transfers}')`)).rejects.toThrow('permission denied');
        const banned = await addPlayer(t.db, 'Banned', { member: false });
        await expect(call(banned, 'theme_gymnasts', ['transfers'])).rejects.toThrow('Log in first');
        for (const bad of ['bogus', 'class:XX', 'transfers+transfers', '', 'one_per_school']) await expect(call(host, 'theme_gymnasts', [bad]), bad).rejects.toThrow('Pick a theme');
        const league = await addLeague(t.db, host, { draft_style: 'live' });
        await expect(call(host, 'update_league_settings', league.id, JSON.stringify({ pool_limit: 'transfers' }))).rejects.toThrow('Pick a conference or division');
    });

    it('browsers can’t read the tables or call the rest', async () => {
        for (const x of ['gymnast_transfers', 'gymnast_injuries', 'every_team_lists']) await expect(t.as(host, `select * from ${x}`), x).rejects.toThrow('permission denied');
        for (const f of ["theme_ok('elite')", 'every_team_settle(1)', 'every_team_masks(1)', 'every_team_turn(1, 1)', 'every_team_open(1, 1)', "every_team_fits('{elite}', null)", "every_team_problem(1, '{}', '{}')", 'every_team_check_pick(1, 1, 1)', "every_team_now('{elite}')", 'injured_since(now())']) {
            await expect(t.as(host, `select ${f}`), f).rejects.toThrow('permission denied');
        }
        const { league } = await setUp({});
        await expect(t.as(null, 'select every_team_league($1)', [league.id])).rejects.toThrow('permission denied');
        expect((await call(host, 'every_team_league', league.id)).kinds).toEqual(FOUR);
    });
});

describe('the setting', () => {
    const change = (league: any, patch: object) => call(host, 'update_league_settings', league.id, JSON.stringify(patch));
    it('hosts change it until the draft starts, and history says so', async () => {
        const { league } = await setUp({ every_team: null });
        await change(league, { every_team: ['class:SR', 'injured'] }).then(
            () => expect.unreachable(),
            (e) => expect(e.message).toContain('enough gymnasts to give 3 teams one of each')
        );
        await change(league, { every_team: ['class:SR', 'transfers'] });
        expect(await t.value('select every_team from leagues where id = $1', [league.id])).toEqual(['class:SR', 'transfers']);
        expect((await run(`select changes from league_transactions where league_id = $1 and kind = 'rules'`, [league.id])).rows[0].changes).toEqual([{ what: 'every_team', from: null, to: ['class:SR', 'transfers'] }]);
        await change(league, { every_team: [] });
        expect(await t.value('select every_team from leagues where id = $1', [league.id])).toBeNull();
        await change(league, { every_team: ['transfers'] });
        await call(host, 'live_draft_start', league.id);
        await expect(change(league, { every_team: [] })).rejects.toThrow('The draft has already started');
    });

    it('refuses what can’t work', async () => {
        const { league } = await setUp({});
        for (const [patch, why] of [
            [{ every_team: ['bogus'] }, 'leagues_every_team_check'],
            [{ every_team: ['transfers', 'transfers'] }, '8 different kinds'],
            [{ every_team: ['freshmen', 'class:SO', 'class:JR', 'class:SR', 'events:4', 'events:3', 'transfers', 'elite', 'abroad'] }, '8 different kinds'],
            [{ every_team: ['freshmen', 'class:SO', 'class:JR', 'class:SR', 'events:4', 'events:3'] }, 'needs 6 different gymnasts'],
            [{ pool_limit: 'freshmen' }, 'only some types'],
            [{ pool_limit: 'one_per_school' }, 'only some types'],
            [{ pool_limit: 'leftovers' }, 'only some types']
        ] as const) await expect(change(league, patch), JSON.stringify(patch)).rejects.toThrow(why);
        await expect(call(host, 'wheel_settings', league.id, 'school')).rejects.toThrow('wheelie draft');
        await expect(addLeague(t.db, host, { draft_style: 'previously_drafted', every_team: FOUR })).rejects.toThrow('leagues_every_team_check');
    });

    it('caps how many teams can join', async () => {
        await transfers([10, 20, 30, 40]);
        const { league } = await setUp({ every_team: ['transfers', 'class:SR'] }, 4);
        await expect(addTeam(t.db, league, await addPlayer(t.db))).rejects.toThrow();
        // Two of the four are out of a job once everyone also needs a 3-eventer who transferred.
        expect(await t.value(`select every_team_fits('{transfers,class:SR}', null)`)).toBe(4);
    });
});

describe('the draft', () => {
    it('any order works, until the picks left have to fill the list', async () => {
        const { league, teams } = await setUp({}, 1);
        await call(host, 'live_draft_start', league.id);
        const pick = (id: number) => t.value('select n from live_drafts where league_id = $1', [league.id]).then((n) => call(host, 'live_draft_pick', league.id, n, id));
        await pick(1); // A sophomore on four events: the all-arounder.
        await pick(4); // A freshman fits nothing. Now four picks left... three spots and three picks.
        await expect(pick(8)).rejects.toThrow('This team still needs a senior, a transfer and a 3-eventer, and has 3 picks left.');
        await expect(pick(2)).rejects.toThrow('still needs');
        await pick(30); // A transfer on three events takes one of the two.
        await pick(10); // A transfer on four events: 30 moves to 3-eventer. Only a senior is left to find.
        await expect(pick(9)).rejects.toThrow('This team still needs a senior, and has one pick left.');
        await pick(3);
        await expectOneOfEach(league, teams, 5);
    });

    it('a gymnast can free up another one, so everyone who finishes the list is allowed', async () => {
        const { league } = await setUp({ every_team: ['class:SR', 'transfers'] }, 1);
        await transfers([3, 10, 20]); // 3 is a senior who transferred.
        await call(host, 'live_draft_start', league.id);
        for (const [n, id] of [3, 1, 5, 9].entries()) await call(host, 'live_draft_pick', league.id, n, id);
        // One spot left: another senior does it as well as another transfer, because 3 can be either.
        const open = await t.value('select every_team_open($1, $2)', [league.id, league.host.id]) as string[];
        expect(open.map(Number).filter((id) => id <= 300).sort((a, b) => a - b)).toEqual([...new Set([...Array.from({ length: 75 }, (_, i) => i * 4 + 3), 10, 20])].filter((x) => x !== 3).sort((a, b) => a - b));
        await call(host, 'live_draft_pick', league.id, 4, 7);
    });

    it('nobody can take the last ones the others need', async () => {
        await transfers([10, 20, 30]);
        const { league, teams } = await setUp({ every_team: ['transfers'], draft_order: 'fixed' }, 3);
        await call(host, 'live_draft_start', league.id);
        await call(host, 'live_draft_pick', league.id, 0, 10);
        await call(host, 'live_draft_pick', league.id, 1, 1);
        await call(host, 'live_draft_pick', league.id, 2, 2);
        await expect(call(host, 'live_draft_pick', league.id, 3, 20)).rejects.toThrow('The transfers left are being held for teams that still need one.');
        await here(league);
        for (let i = 3; i < 15; i++) await run('select live_draft_autopick($1)', [league.id]);
        await expectOneOfEach(league, teams, 5);
    });

    it('someone who recovers, or gets hurt later, still counts as injured', async () => {
        const hurt = Array.from({ length: 12 }, (_, i) => 200 + i);
        await set(hurt, `injury_status = 'short_term'`);
        const { league, teams } = await setUp({ every_team: ['injured', 'class:SR'] });
        await call(host, 'live_draft_start', league.id);
        await set(hurt, `injury_status = 'healthy'`);
        await set([1], `injury_status = 'long_term'`);
        const m = await masks(league);
        expect([m.get(200), m.get(1), m.get(3), m.get(5)]).toEqual([1, 1, 2, undefined]);
        await set([203], `injury_status = 'long_term'`); // Already on the list.
        expect((await masks(league)).get(203)).toBe(m.get(203));
        await here(league);
        for (let i = 0; i < 15; i++) await run('select live_draft_autopick($1)', [league.id]);
        await expectOneOfEach(league, teams, 5);
    });

    it('lets go when it can’t be done, instead of getting stuck', async () => {
        await transfers([10, 20, 30]);
        const { league, teams } = await setUp({ every_team: ['transfers'] }, 3);
        await call(host, 'live_draft_start', league.id);
        await set([10, 20, 30], 'active = false');
        await here(league);
        for (let i = 0; i < 15; i++) await run('select live_draft_autopick($1)', [league.id]);
        for (const x of teams) expect(await roster(t.db, x)).toHaveLength(5);
    });

    it('undo and cancel work, and a new start settles the list again', async () => {
        const { league } = await setUp({}, 2);
        await call(host, 'live_draft_start', league.id);
        await call(host, 'live_draft_pick', league.id, 0, 1);
        await call(host, 'live_draft_undo', league.id, 1);
        await call(host, 'live_draft_cancel', league.id, 0);
        expect(await t.value('select count(*)::int from every_team_lists where league_id = $1', [league.id])).toBe(0);
        await set([1], `class_year = 'SR'`);
        await call(host, 'live_draft_start', league.id);
        expect((await masks(league)).get(1)! & 1).toBe(1);
    });

    it('autodraft follows it, and takes from the draft list first', async () => {
        const { league, teams } = await setUp({ draft_style: 'autodraft', roster_size: 6 }, 4);
        // Only freshmen on the list, so the site has to go past it for the rest.
        await call(host, 'save_draft_list', league.host.id, [4, 8, 12, 16, 20, 24]);
        await call(host, 'run_autodraft_now', league.id);
        await expectOneOfEach(league, teams, 6);
        expect(((await roster(t.db, league.host)) as number[]).slice(0, 2)).toEqual([4, 8]);
    });

    it('holds up in 40 random drafts with scarce gymnasts, whoever picks', async () => {
        let seed = 7;
        const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
        const KINDS = ['freshmen', 'class:SO', 'class:JR', 'class:SR', 'events:4', 'events:3', 'transfers', 'elite', 'abroad', 'injured'];
        for (let round = 0; round < 40; round++) {
            const teamCount = 2 + rnd(4);
            const size = 5 + rnd(2);
            const people = teamCount * size + 4 + rnd(12);
            await run(`update gymnasts set active = id <= $1, injury_status = case when id % $2 = 0 then 'short_term' else 'healthy' end`, [people, 2 + rnd(3)]);
            await transfers(Array.from({ length: people }, (_, i) => i + 1).filter(() => rnd(3) === 0));
            await run('delete from gymnast_facts');
            await run(`insert into gymnast_facts (gymnast_id, home_country, elite) select id, case when id % $1 = 0 then 'Canada' end, id % $2 = 1 from gymnasts where active`, [2 + rnd(3), 2 + rnd(3)]);
            const kinds = KINDS.filter(() => rnd(2) === 0).slice(0, size);
            if (!kinds.length || (await t.value('select every_team_fits($1, null)', [kinds])) as number < teamCount) continue;
            const { league, teams } = await setUp({ every_team: kinds, roster_size: size }, teamCount);
            await call(host, 'live_draft_start', league.id);
            await here(league);
            const m = await masks(league);
            for (let n = 0; n < teamCount * size; n++) {
                if (n % 3 === 2) await expectSiteAgrees(league, teams, size);
                if (rnd(4) === 0) {
                    await run('select live_draft_autopick($1)', [league.id]);
                    continue;
                }
                // Players grab whatever helps the others least: the ones that fit the most.
                const free = (await run('select id::int from gymnasts g where active and not exists (select 1 from roster_gymnasts r where r.league_id = $1 and r.gymnast_id = g.id)', [league.id])).rows
                    .map((r: any) => r.id).sort((a: number, b: number) => rnd(3) - 1 || (m.get(b) ?? 0) - (m.get(a) ?? 0));
                let done = false;
                for (const id of free) {
                    try {
                        await call(host, 'live_draft_pick', league.id, n, id);
                        done = true;
                        break;
                    } catch (e: any) {
                        if (!/still need/.test(e.message)) throw e;
                    }
                }
                expect(done, `round ${round}, pick ${n}`).toBe(true);
            }
            await expectOneOfEach({ ...league, every_team: kinds }, teams, size);
        }
    }, 120_000);
});

describe('after the draft', () => {
    async function drafted(settings: object = {}, teams = 2) {
        const x = await setUp({ every_team: ['transfers', 'class:SR'], draft_style: 'autodraft', ...settings }, teams);
        await transfers([10, 20, 30, 40]);
        await call(host, 'run_autodraft_now', x.league.id);
        const mine = (await roster(t.db, league(x).host)) as number[];
        return { ...x, mine, transfer: mine.find((id) => id % 10 === 0)!, plain: mine.find((id) => id % 10 !== 0 && id % 4 !== 3)! };
    }
    const league = (x: any) => x.league;

    it('you can drop anyone, but the last open spot goes to what’s missing', async () => {
        const { league, transfer } = await drafted();
        await t.as(host, 'delete from roster_gymnasts where league_member_id = $1 and gymnast_id = $2', [league.host.id, transfer]);
        const add = (id: number) => t.as(host, 'insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, $3)', [league.id, league.host.id, id]);
        await expect(add(100 + 1)).rejects.toThrow('This team still needs a transfer, and the draft pool still has someone who fits.');
        await add(transfer);
        // Saving a new order isn't an add.
        const order = (await roster(t.db, league.host)) as number[];
        await t.as(host, `insert into roster_gymnasts (league_id, league_member_id, gymnast_id, sort_order) select $1, $2, g, 9 from unnest($3::bigint[]) g on conflict (league_member_id, gymnast_id) do update set sort_order = 9`, [league.id, league.host.id, order]);
    });

    it('a team that came up short can get there one move at a time', async () => {
        const { league } = await drafted({ every_team: ['transfers', 'injured'] , draft_style: 'autodraft' }).catch(() => ({ league: null as any }));
        // Nobody was injured, so that league can't be made. This one loses its transfers and its injured gymnasts after the draft.
        expect(league).toBeNull();
        await set([5, 6, 7, 8], `injury_status = 'short_term'`);
        const x = await drafted({ every_team: ['transfers', 'injured'] });
        const kinds = await masks(x.league);
        const gone = x.mine.filter((id) => kinds.get(id));
        const none = Array.from({ length: 100 }, (_, i) => 101 + i).filter((id) => !kinds.get(id)).slice(0, gone.length);
        await run('set session_replication_role = replica');
        for (const [i, id] of gone.entries()) await run('update roster_gymnasts set gymnast_id = $1 where league_id = $2 and gymnast_id = $3', [none[i], x.league.id, id]);
        await run('set session_replication_role = origin');
        const problem = (add: number, drop: number) => t.value('select every_team_problem($1, array[$2::bigint], array[$3::bigint])', [x.league.host.id, add, drop]);
        const transfer = gone.find((id) => kinds.get(id)! & 1) ?? 10;
        expect(await problem(transfer, none[0])).toBeNull();
        expect(await problem(150, none[0])).toMatch(/^This team still needs a transfer and an injured gymnast/);
        // Two at once, and only one of them helps: approving it would stop at the other one, so it says so up front.
        const both = (a: number, b: number) => t.value('select every_team_problem($1, $2, $3)', [x.league.host.id, [a, b], none.slice(0, 2)]);
        const free = async (kind: number) => [...kinds].find(([id, m]) => m & kind && !rosters.includes(id))![0];
        const rosters = (await run('select gymnast_id::int id from roster_gymnasts where league_id = $1', [x.league.id])).rows.map((r: any) => r.id);
        expect(await both(await free(1), 150)).toMatch(/^This team still needs an injured gymnast, and the draft pool/);
        expect(await both(await free(1), await free(2))).toBeNull();
    });

    it.each(['autodraft', 'live'])('the site never tries someone who’s out for the season in the last spot that has to be filled (%s)', async (draft_style) => {
        // Eight healthy gymnasts who fit nothing, two injured seniors, and someone better who's out for the season.
        await set([1, 2, 3, 4, 5, 6, 7, 8, 9], `class_year = null, season_average = 9.6`);
        await set([9], `injury_status = 'long_term', season_average = 9.99`);
        await set([11, 15], `class_year = 'SR', injury_status = 'short_term', season_average = 9.5`);
        const { league, teams } = await setUp({ every_team: ['class:SR'], draft_style, pool_limit: 'only:1,2,3,4,5,6,7,8,9,11,15' }, 2);
        if (draft_style === 'autodraft') await call(host, 'run_autodraft_now', league.id);
        else {
            await here(league);
            await call(host, 'live_draft_start', league.id);
            for (let i = 0; i < 10; i++) await run('select live_draft_autopick($1)', [league.id]);
        }
        expect((await Promise.all(teams.map((x) => roster(t.db, x)))).flat().map(Number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 11, 15]);
    });

    it('a slow draft starts even when someone recovered and there’s one too few', async () => {
        await set([5, 6], `injury_status = 'short_term'`);
        const { league } = await setUp({ every_team: ['injured'], slow_draft: true, autodraft_start_at: '2026-12-28T16:59:00Z' }, 2);
        await set([5], `injury_status = 'healthy'`);
        await run('select process_live_drafts()');
        expect(await t.value('select phase from live_drafts where league_id = $1', [league.id])).toBe('live');
    });

    it('hosts can’t break a team, and can swap two at once', async () => {
        const { league, transfer, plain } = await drafted();
        const move = (moves: [number, number | null, number | null][]) => call(host, 'commissioner_roster_move', league.id, JSON.stringify(moves.map(([g, from, to]) => ({ gymnast_id: g, from_member_id: from, to_member_id: to }))), 'a test');
        await expect(move([[transfer, league.host.id, null], [101, null, league.host.id]])).rejects.toThrow('This team still needs a transfer');
        const other = [10, 20, 30, 40].find((id) => id !== transfer && true)!;
        const free = (await run('select x from unnest(array[10, 20, 30, 40]) x where x not in (select gymnast_id from roster_gymnasts where league_id = $1)', [league.id])).rows.map((r: any) => r.x);
        expect(free.length, `${other}`).toBeGreaterThan(0);
        await move([[transfer, league.host.id, null], [plain, league.host.id, null], [101, null, league.host.id], [free[0], null, league.host.id]]);
        expect(await roster(t.db, league.host)).toHaveLength(5);
    });

    it('injury draft: a swap that breaks the list is skipped with the reason, and someone who was swapped out doesn’t count as left', async () => {
        const { league, transfer, plain } = await drafted({});
        await run('update injury_draft_settings set first_season = 2027');
        await run(`update gymnasts set injury_status = 'short_term' where id = any ($1)`, [[transfer, plain]]);
        const other = (await run('select id::int from gymnasts g where active and id % 10 = 0 and id <> $2 and not exists (select 1 from roster_gymnasts where league_id = $1 and gymnast_id = g.id) order by id limit 1', [league.id, transfer])).rows[0].id;
        await call(host, 'save_injury_draft', league.id, '2027-01-04T17:00:00Z', [transfer, plain], null);
        const claim = (add: number, drop: number, rank: number) => t.as(host, 'insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank) values ($1, $2, $3, $4, $5)', [league.id, league.host.id, add, drop, rank]);
        await claim(101, transfer, 1);
        await claim(102, plain, 2);
        await claim(other, transfer, 3);
        await t.setNow('2027-01-04T17:03:00Z');
        await run('select process_injury_drafts()');
        expect((await run('select status, result_note from waiver_claims where league_id = $1 order by rank', [league.id])).rows).toEqual([
            { status: 'invalid', result_note: 'This would leave the team without a transfer' },
            { status: 'won', result_note: 'Round 1' },
            { status: 'won', result_note: 'Round 2' }
        ]);
        const problem = () => t.value('select every_team_problem($1, $2, $3)', [league.host.id, [101], [other]]);
        expect(await problem()).toBe('This would leave the team without a transfer');
        // Once the only free transfers are the one this team swapped out and nobody else, the rule lets go. She can't come back.
        await run('update gymnasts set active = false where id % 10 = 0 and id <> all ($1)', [[transfer, other]]);
        await run(`update gymnasts set injury_status = 'healthy' where id = $1`, [transfer]);
        expect(await problem()).toBe('This would leave the team without a transfer'); // the one she'd give up could stay
        await run('update every_team_lists set ids = array_remove(ids, x), masks = masks[:i - 1] || masks[i + 1:] from (select $2::bigint x, array_position(ids, $2::bigint) i from every_team_lists where league_id = $1) p where league_id = $1', [league.id, other]);
        expect(await t.value('select every_team_problem($1, $2, $3)', [league.host.id, [101], [Number(plain)]])).toBeNull();
        await run('update injury_draft_settings set first_season = 2028');
    });
    it('waivers: one that breaks the list fails with the reason, and the next one still runs', async () => {
        const { league, transfer, plain } = await drafted({ trade_mode: 'waiver', waiver_start_week: 2 });
        await run(`select set_config('gymcord.privileged', 'on', false)`);
        const claim = (add: number, drop: number, rank: number) => run(`insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank) values ($1, $2, $3, $4, $5)`, [league.id, league.host.id, add, drop, rank]);
        await claim(101, transfer, 1);
        await claim(102, plain, 2);
        await run('select run_waivers_internal($1, now(), null, null)', [league.id]);
        await run(`select set_config('gymcord.privileged', '', false)`);
        expect((await run('select status, result_note from waiver_claims where league_id = $1 order by rank', [league.id])).rows).toEqual([
            { status: 'invalid', result_note: 'This would leave the team without a transfer' },
            { status: 'won', result_note: 'Round 1' }
        ]);
    });

    it('trade requests with several at once are judged by the team they leave', async () => {
        const { league, transfer, plain } = await drafted();
        const problem = (drop: number[], add: number[]) => t.value('select trade_request_problem($1, $2, $3, $4)', [league.id, league.host.id, drop, add]);
        const free = (await run('select x from unnest(array[10, 20, 30, 40]) x where x not in (select gymnast_id from roster_gymnasts where league_id = $1)', [league.id])).rows[0].x;
        expect(await problem([transfer, plain], [101, 102])).toBe('This would leave the team without a transfer');
        expect(await problem([transfer, plain], [101, free])).toBeNull();
        expect(await problem([transfer], [])).toBeNull();
        // Nobody left who transferred: then anyone will do.
        await run('update gymnasts set active = false where id = any ($1) and id not in (select gymnast_id from roster_gymnasts where league_id = $2)', [[10, 20, 30, 40], league.id]);
        expect(await problem([transfer], [101])).toBe('This would leave the team without a transfer'); // She'd be free again herself.
        await set([transfer], 'active = false');
        expect(await problem([transfer], [101])).toBeNull();
    });

    it('partner swaps have to work out for both', async () => {
        const { league, teams, transfer, plain } = await drafted();
        const theirs = (await roster(t.db, teams[1])) as number[];
        const p = (give: number, get: number) => run('select every_team_problem($1, array[$2::bigint], array[$3::bigint]) a, every_team_problem($4, array[$3::bigint], array[$2::bigint]) b', [league.host.id, get, give, teams[1].id]).then((r: any) => r.rows[0]);
        const theirPlain = theirs.find((id) => id % 10 !== 0 && id % 4 !== 3)!;
        expect(await p(transfer, theirPlain)).toEqual({ a: 'This would leave the team without a transfer', b: null });
        expect(await p(plain, theirPlain)).toEqual({ a: null, b: null });
    });
});

it('turns down odd lists', async () => {
    const make = (list: string) => run(`insert into leagues (name, join_code, commissioner_id, draft_style, every_team) values ('Odd', 'ODDLEAGUE', $1, 'live', '${list}')`, [host.id]);
    await expect(make('{{class:SR},{transfers}}')).rejects.toThrow('leagues_every_team_check');
    await expect(make('[2:3]={transfers,class:SR}')).rejects.toThrow('leagues_every_team_check');
    const began = performance.now();
    await expect(call(host, 'theme_gymnasts', [Array(50_000).fill('a').join('+')])).rejects.toThrow('Pick a theme');
    expect(performance.now() - began).toBeLessThan(1000);
});

describe('speed', () => {
    const more = () => run(`insert into gymnasts (ncaa_team_id, first_name, last_name, class_year, vault_avg, bars_avg, beam_avg, floor_avg, season_average)
               select 1 + n % 10, 'Extra', 'No' || n, (array['FR', 'SO', 'JR', 'SR'])[1 + n % 4], case when n % 5 > 0 then 9.5 end, case when n % 5 > 1 then 9.5 end, case when n % 5 > 2 then 9.5 end, case when n % 15 = 4 then 9.5 end, 9.5 from generate_series(1, 1500) n`);
    // The site picks a whole draft at once, so the rule can't add much to each pick.
    it.each([['every kind plenty', 13, 20], ['every kind scarce', 60, 20], ['every kind scarce and 50 teams', 24, 50], ['none to spare, and every team has its own list', 0, 20]])('a full autodraft with 8 kinds stays quick: %s', async (name, every, count) => {
        await more();
        const kinds = ['class:SR', 'class:JR', 'freshmen', 'class:SO', 'events:4', 'events:3', 'events:1', 'transfers'];
        if (name === 'every kind plenty') await transfers((await run('select id::int from gymnasts where id % $1 = 0 and active', [every])).rows.map((r: any) => r.id));
        else {
            // Just enough of each for every team, with a few to spare, and everyone else fits nothing.
            await run(`update gymnasts set class_year = null, vault_avg = null, bars_avg = null, beam_avg = null, floor_avg = null`);
            const ids = (await run('select id::int from gymnasts where active order by id')).rows.map((r: any) => r.id);
            const spare = every ? 3 : 0;
            const some = (k: number) => ids.slice(k * (count + spare), (k + 1) * (count + spare));
            for (const [k, year] of ['SR', 'JR', 'FR', 'SO'].entries()) await run('update gymnasts set class_year = $2 where id = any ($1)', [some(k), year]);
            for (const [k, n] of [4, 3, 1].entries()) await run('update gymnasts set vault_avg = 9.5, bars_avg = case when $2 > 1 then 9.5 end, beam_avg = case when $2 > 2 then 9.5 end, floor_avg = case when $2 > 3 then 9.5 end where id = any ($1)', [some(4 + k), n]);
            await transfers(some(7));
        }
        const { league, teams } = await setUp({ every_team: kinds, roster_size: 20, up_count: 10, count_score: 5, draft_style: 'autodraft' }, count);
        // Every team wants something else first, so hardly any two are missing the same things.
        const lists = (ids: number[]) => run('insert into draft_list_entries (league_member_id, gymnast_id, rank) select m, id, row_number() over (partition by m order by md5(m || \'-\' || id)) from unnest($1::bigint[]) m, (select id from every_team_now($2) where id > 0) g', [ids, kinds]);
        if (!every) await lists(teams.map((x) => x.id));
        const time = async (id: number) => {
            const began = performance.now();
            await call(host, 'run_autodraft_now', id);
            return performance.now() - began;
        };
        const plain = await time((await setUp({ every_team: null, roster_size: 20, up_count: 10, count_score: 5, draft_style: 'autodraft' }, count)).league.id);
        const took = await time(league.id);
        console.log(`${count} teams of 20, ${name}: ${Math.round(took)} ms, ${Math.round(plain)} without the rule`);
        await expectOneOfEach({ ...league, every_team: kinds }, teams, 20);
        // About 10 ms more for each pick, alone. The room is for a busy computer.
        expect((took - plain) / (count * 20)).toBeLessThan(40);
    }, 120_000);
});

it('works out what a team is missing the same way as trying every combination', async () => {
    let seed = 11;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 400; i++) {
        const spots = 1 + rnd(255);
        const fits = Array.from({ length: rnd(12) }, () => rnd(256) & rnd(256));
        const wanted = Array.from({ length: 8 }, (_, k) => k).filter((k) => spots & (1 << k)).length;
        expect(await t.value('select every_team_need($1, $2)', [fits, spots]), `${fits} for ${spots}`).toBe(wanted - filled(fits.map((m) => m & spots), 8));
    }
});
