import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let bo: Person, league: any, b: any, c: any;
const claims = async (team: any) => (await t.db.query('select add_gymnast_id::int as add, status, result_note as note from waiver_claims where league_member_id = $1 order by rank', [team.id])).rows;
const claim = (team: any, add: number, drop: number, rank = 1) =>
    t.as(team.player, `insert into waiver_claims (league_id, league_member_id, add_gymnast_id, drop_gymnast_id, rank, status) values ($1, $2, $3, $4, $5, 'pending')`, [team.league_id ?? league.id, team.id, add, drop, rank]);
async function wednesday() {
    await t.setNow('2027-01-14T05:00:30Z');
    await t.value('select process_due_waivers()');
}
const file = (f: string) => t.db.query(readFileSync(new URL(`../../db/migrations/20270427_waivers_keep_going${f}.sql`, import.meta.url), 'utf8'));

async function setUp(patch: object = {}) {
    await t.setNow('2026-12-28T17:00:00Z');
    bo = await addPlayer(t.db, 'Bo');
    league = await addLeague(t.db, await addPlayer(t.db, 'Host'), { draft_style: 'previously_drafted', trade_mode: 'waiver', ...patch });
    b = await addTeam(t.db, league, bo);
    c = await addTeam(t.db, league, await addPlayer(t.db, 'Cy'));
    await addGymnasts(t.db, b, [1, 2, 3]);
    await addGymnasts(t.db, c, [4, 5, 6]);
    await t.setNow('2027-01-11T17:00:00Z');
}
/** Three freshmen nobody has. */
const freshmen = async () => (await t.db.query(`select id::int as id from gymnasts where active and class_year = 'FR' and id > 6 order by id limit 3`)).rows.map((r: any) => r.id);

async function withPool(run: (f: number[]) => Promise<void>) {
    await setUp();
    const f = await freshmen();
    await t.db.query('create temp table was as select id, class_year from gymnasts');
    try {
        await t.db.query(`update gymnasts set class_year = 'FR' where id <= 6`);
        await t.setNow('2026-12-28T17:00:00Z');
        await t.db.query(`update leagues set pool_limit = 'freshmen' where id = $1`, [league.id]);
        await t.setNow('2027-01-11T17:00:00Z');
        await run(f);
    } finally {
        await t.db.query('update gymnasts g set class_year = was.class_year from was where was.id = g.id');
        await t.db.query('drop table was');
    }
}

it('someone who left the draft pool ends only that trade', async () => {
    await withPool(async ([gone, next, other]) => {
        await claim(b, gone, 1, 1);
        await claim(b, next, 1, 2);
        await claim(c, other, 4);
        await t.db.query(`update gymnasts set class_year = 'SR' where id = $1`, [gone]);
        await wednesday();
        expect(await claims(b)).toEqual([
            { add: gone, status: 'invalid', note: 'She isn\'t in this league\'s draft pool anymore' },
            { add: next, status: 'won', note: expect.any(String) }
        ]);
        expect(await claims(c)).toMatchObject([{ status: 'won' }]);
        expect((await roster(t.db, b)).map(Number).sort((x, y) => x - y)).toEqual([2, 3, next]);
    });
});

it('a rule the run doesn’t know about ends that trade, and nobody loses the gymnast they’d drop', async () => {
    await setUp();
    await t.db.query(`create function no_ten() returns trigger language plpgsql as $$ begin if new.gymnast_id = 10 then raise exception 'secret of another team' using errcode = 'check_violation'; end if; return new; end $$`);
    await t.db.query('create trigger zz_no_ten before insert on roster_gymnasts for each row execute function no_ten()');
    try {
        await claim(b, 10, 1);
        await claim(c, 11, 4);
        await wednesday();
        expect(await claims(b)).toEqual([{ add: 10, status: 'invalid', note: 'This trade didn\'t fit the league\'s rules anymore' }]);
        expect(await claims(c)).toMatchObject([{ status: 'won' }]);
        expect((await roster(t.db, b)).map(Number).sort((x, y) => x - y)).toEqual([1, 2, 3]);
        const run = (await t.db.query('select awarded, failed, finished_at from waiver_runs where league_id = $1', [league.id])).rows;
        expect(run).toEqual([{ awarded: 1, failed: 1, finished_at: expect.anything() }]);
        // Nothing in the history for the trade that ended.
        expect(Number(await t.value(`select count(*) from league_transactions where league_id = $1 and kind = 'waiver'`, [league.id]))).toBe(1);
    } finally {
        await t.db.query('drop trigger zz_no_ten on roster_gymnasts');
        await t.db.query('drop function no_ten()');
    }
});

it('any other error still leaves the league’s trades waiting for the next try, and other leagues go on', async () => {
    await setUp();
    const first = league, mine = b;
    await claim(b, 10, 1);
    await setUp();
    await claim(b, 11, 1);
    await t.db.query(`create function no_ten() returns trigger language plpgsql as $$ begin if new.gymnast_id = 10 then raise exception 'busy' using errcode = 'lock_not_available'; end if; return new; end $$`);
    await t.db.query('create trigger zz_no_ten before insert on roster_gymnasts for each row execute function no_ten()');
    await wednesday();
    expect(await claims(mine)).toMatchObject([{ status: 'pending' }]);
    expect(await claims(b)).toMatchObject([{ status: 'won' }]);
    await t.db.query('drop trigger zz_no_ten on roster_gymnasts');
    await t.db.query('drop function no_ten()');
    await t.value('select process_due_waivers()');
    expect(await claims(mine)).toMatchObject([{ status: 'won' }]);
    expect(Number(await t.value('select count(*) from waiver_runs where league_id = $1', [first.id]))).toBe(1);
});

it('during a live draft the trades wait', async () => {
    await setUp();
    await claim(b, 10, 1);
    const style = (to: string) => t.db.query('alter table leagues disable trigger user').then(() => t.db.query('update leagues set draft_style = $2, autodraft_completed_at = null where id = $1', [league.id, to])).then(() => t.db.query('alter table leagues enable trigger user'));
    await style('live');
    await wednesday();
    expect(await claims(b)).toMatchObject([{ status: 'pending' }]);
    await style('previously_drafted');
    await t.value('select process_due_waivers()');
    expect(await claims(b)).toMatchObject([{ status: 'won' }]);
});

it('only goes in once', async () => {
    await expect(file('')).rejects.toThrow('This is in already');
    await t.db.query('rollback');
});

it('waits 20 seconds at most for a league that’s busy', async () => {
    // The test clock stops Postgres's own timers, so this only looks at the setting.
    expect(await t.value(`select proconfig::text from pg_proc where proname = 'process_due_waivers'`)).toContain('lock_timeout=20s');
});

it('can be taken back', async () => {
    await file('_UNDO');
    await withPool(async ([gone, , other]) => {
        await claim(b, gone, 1);
        await claim(c, other, 4);
        await t.db.query(`update gymnasts set class_year = 'SR' where id = $1`, [gone]);
        await wednesday();
        expect(await claims(c)).toMatchObject([{ status: 'pending' }]); // what it's for
        await file('');
        await t.value('select process_due_waivers()');
        expect(await claims(c)).toMatchObject([{ status: 'won' }]);
    });
});
