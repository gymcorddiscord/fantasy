import { readFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { addLeague, addPlayer } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

/** Home states, mascots and names as themes (db/migrations/20270514_more_themes.sql). */
const t = useDatabase();
let host: Person, cats: number, dogs: number;
const run = (sql: string, args: unknown[] = []) => t.db.query(sql, args);
const pool = async (limit: string): Promise<number[]> => (await run('select id::int from pool_gymnasts($1) order by 1', [limit])).rows.map((r: any) => r.id);
const at = async (where: string): Promise<number[]> => (await run(`select g.id::int from gymnasts g where ${where} order by 1`)).rows.map((r: any) => r.id);
const change = async (league: any, patch: object) => t.as(host, 'select update_league_settings($1, $2)', [league.id, JSON.stringify(patch)]);

beforeAll(async () => {
    await t.setNow('2026-12-28T17:00:00Z');
    host = await addPlayer(t.db, 'Host');
    [cats, dogs] = (await run('select distinct ncaa_team_id::int as id from gymnasts where active order by 1 limit 2')).rows.map((r: any) => r.id);
    await run("update ncaa_teams set mascot = case id when $1 then 'cat' when $2 then 'dog' end, state = case when id = $1 then 'Texas' end", [cats, dogs]);
    await run('delete from gymnast_facts');
    await run("insert into gymnast_facts (gymnast_id, home_state, home_country) select id, case when id % 3 = 0 then 'Texas' when id % 3 = 1 then 'Ohio' end, case when id % 6 = 2 then 'Canada (Ontario)' when id % 6 = 5 then 'Canadaland' end from gymnasts where id % 10 <> 9");
    await run("update gymnasts set first_name = 'ava ', last_name = ' Adams' where id in (5, 8)");
});

it('knows who fits each one, and how they go together', async () => {
    const texas = 'id % 3 = 0 and id % 10 <> 9', canada = 'id % 6 = 2 and id % 10 <> 9';
    expect(await pool('home:Texas')).toEqual(await at(texas));
    expect(await pool('home:Canada')).toEqual(await at(canada));
    expect(await pool('home:Texas+home:Canada')).toEqual(await at(`(${texas}) or (${canada})`));
    expect(await pool('mascot:cat+mascot:dog')).toEqual(await at(`ncaa_team_id in (${cats}, ${dogs})`));
    expect(await pool('home:Texas+mascot:cat')).toEqual(await at(`${texas} and ncaa_team_id = ${cats}`));
    expect(await pool('stayed_home')).toEqual(await at(`${texas} and ncaa_team_id = ${cats}`));
    expect(await pool('same_initials')).toEqual(expect.arrayContaining([5, 8]));
    expect(await pool('same_initials')).toEqual(await at('upper(left(trim(first_name), 1)) = upper(left(trim(last_name), 1))'));
    // In a draft pool, one is enough.
    expect(await pool('any:home:Texas,mascot:dog,class:SO')).toEqual(await at(`(${texas}) or ncaa_team_id = ${dogs} or upper(class_year) in ('SO', 'R-SO')`));
    expect(await pool('mascot:bear')).toEqual([]);
});

it('saves them as themes and as a draft pool, and nothing it doesn’t know', async () => {
    const league = await addLeague(t.db, host, { draft_style: 'live', draft_order: 'snake', roster_size: 5 });
    await change(league, { round_themes: [{ t: 'home:Texas', n: 'From Texas' }, { t: 'mascot:cat+class:SR', n: 'Cats' }, {}, {}, {}] });
    for (const bad of ['home:Utah', 'home:', 'mascot:snake', 'mascot:', 'same_initials+same_initials', "home:Texas' or true --"]) await expect(change(league, { round_themes: [{ t: bad, n: 'x' }, {}, {}, {}, {}] }), bad).rejects.toThrow('pick a theme from the list');
    await change(league, { round_themes: null, pool_limit: 'any:home:Texas,mascot:cat' });
    expect(await t.value('select pool_limit from leagues where id = $1', [league.id])).toBe('any:home:Texas,mascot:cat');
    for (const bad of ['home:Texas', 'any:home:Utah', 'any:mascot:cat,mascot:cat']) await expect(change(league, { pool_limit: bad }), bad).rejects.toThrow('from the list');
});

it('only members can ask who fits, and nobody can call the parts', async () => {
    const ask = (who: Person | null) => t.as(who, "select theme_gymnasts(array['home:Texas', 'stayed_home', 'mascot:cat', 'same_initials']) as v");
    expect(Object.keys((await ask(host))[0].v)).toHaveLength(4);
    await expect(ask(null)).rejects.toThrow();
    await expect(ask(await addPlayer(t.db, 'Stranger', { member: false }))).rejects.toThrow('Log in first');
    for (const f of ["is_extra_type('x')", "extra_type_gymnasts('{home:Texas}')", "pool_gymnasts('home:Texas')"]) for (const who of [host, null]) await expect(t.as(who, `select ${f}`), f).rejects.toThrow('permission denied');
});

it('stays quick with as many gymnasts as the real site', async () => {
    await run('begin');
    try {
        await run("insert into gymnasts (ncaa_team_id, first_name, last_name, class_year, active) select (select array_agg(id) from ncaa_teams)[1 + n % 10], 'Speed', 'Test', 'SO', true from generate_series(1, 2000) n");
        await run("insert into gymnast_facts (gymnast_id, home_state) select id, 'Texas' from gymnasts where first_name = 'Speed'");
        const all = ['home:Texas', 'home:Canada', 'stayed_home', 'mascot:cat', 'same_initials', 'any:home:Texas,mascot:cat,same_initials', 'any:transfers', 'class:SR+home:Texas+mascot:dog'];
        const start = performance.now();
        for (const limit of all) await pool(limit);
        expect(performance.now() - start).toBeLessThan(800);
    } finally {
        await run('rollback');
    }
});

it('can be undone, but not while a league uses one', async () => {
    const read = (name: string) => readFileSync(new URL(`../../db/migrations/${name}.sql`, import.meta.url), 'utf8');
    const defs = () => t.value("select string_agg(pg_get_functiondef(oid) || coalesce(proacl::text, ''), '' order by proname) from pg_proc where proname in ('pool_gymnasts', 'pool_limit_ok', 'theme_ok', 'is_extra_type', 'extra_type_gymnasts')");
    const now = await defs();
    for (const settings of [{ pool_limit: 'any:freshmen,same_initials' }, { round_themes: JSON.stringify([{}, { t: 'class:SR+home:Texas', n: 'x' }]) }]) {
        await run('delete from leagues');
        await addLeague(t.db, host, { draft_style: 'live', draft_order: 'snake', ...settings });
        await expect(run(read('20270514_more_themes_UNDO'))).rejects.toThrow('uses one of these themes');
        await run('rollback');
    }
    await run('delete from leagues');
    await run(read('20270514_more_themes_UNDO'));
    await expect(addLeague(t.db, host, { draft_style: 'autodraft', pool_limit: 'any:home:Texas' })).rejects.toThrow('from the list');
    await run(read('20270514_more_themes'));
    expect(await defs()).toBe(now);
});
