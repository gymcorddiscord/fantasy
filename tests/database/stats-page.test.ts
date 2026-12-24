import { beforeAll, expect, it } from 'vitest';
import { addPlayer } from '../lib/world.mjs';
import { useDatabase, type Person } from './db';

const t = useDatabase();
let member: Person, stranger: Person;
const EVENTS = ['vault', 'bars', 'beam', 'floor'];
const scores = async (who: Person | null, season: number) => (await t.as(who, 'select gymnast_season_scores($1) as s', [season]))[0].s;

beforeAll(async () => {
    await t.setNow('2027-01-27T17:00:00Z');
    member = await addPlayer(t.db, 'Member');
    stranger = await addPlayer(t.db, 'Stranger', { member: false });
    await t.db.query(`update membership_settings set live_mode = 'on', test_mode = 'on'`);
});

it('has the same numbers as everywhere else on the site', async () => {
    for (const season of [2026, 2027]) {
        const { gymnasts } = await scores(member, season);
        const { rows } = await t.db.query(`select * from gymnast_event_season_metrics where season_year = $1 and event <> 'aa'`, [season]);
        expect(rows.length).toBeGreaterThan(100);
        expect(Object.values<any>(gymnasts).flatMap((g) => g.slice(1, 5)).filter((s) => s.length)).toHaveLength(rows.length);
        for (const r of rows) {
            const g = gymnasts[r.gymnast_id];
            const list: number[] = g[1 + EVENTS.indexOf(r.event)];
            expect(list).toHaveLength(Number(r.meet_count));
            expect(Math.max(...list) / 10000).toBe(Number(r.high_score));
            expect(list.at(-1)! / 10000).toBe(Number(r.most_recent_score));
            expect(list.reduce((a, b) => a + b, 0) / list.length / 10000).toBeCloseTo(Number(r.average_score), 3);
            expect(g[5][EVENTS.indexOf(r.event)]).toBe(r.nqs == null ? null : Number(r.nqs));
        }
    }
});

it('counts the days she and her school competed', async () => {
    const { gymnasts, teams } = await scores(member, 2027);
    const day = (d: string) => Math.round((Date.parse(`${d}T00:00:00Z`) - Date.UTC(2027, 0, 1)) / 86_400_000);
    const { rows: hers } = await t.db.query(`select distinct meet_date::text as d from scores where gymnast_id = 7 and season_year = 2027 and meet_date <= '2027-01-27' order by 1`);
    expect(gymnasts[7][0]).toEqual(hers.map((r) => day(r.d)));
    const { rows: [{ team }] } = await t.db.query('select ncaa_team_id as team from gymnasts where id = 7');
    const { rows: school } = await t.db.query(`select distinct meet_date::text as d from team_scores_in where ncaa_team_id = $1 and season_year = 2027 order by 1`, [team]);
    expect(teams[team]).toEqual(school.map((r) => day(r.d)));
});

it('gives nothing to people who aren’t members', async () => {
    expect(await scores(stranger, 2026)).toEqual({ gymnasts: {}, teams: {}, training: {} });
    await expect(scores(null, 2026)).rejects.toThrow(/permission denied/);
    expect(await scores(member, 1999)).toEqual({ gymnasts: {}, teams: {}, training: {} });
});

it('only members read who was seen training, and nobody can change it', async () => {
    await t.db.query('insert into gymnast_training (gymnast_id, season_year, vault, beam) values (7, 2027, 10, 12)');
    const read = (who: Person | null) => t.as(who, 'select vault, bars, beam, floor from gymnast_training');
    expect(await read(member)).toEqual([{ vault: 10, bars: null, beam: 12, floor: null }]);
    expect((await scores(member, 2026)).training).toEqual({ 7: [10, null, 12, null] });
    expect(await read(stranger)).toEqual([]);
    expect((await scores(stranger, 2026)).training).toEqual({});
    await expect(read(null)).rejects.toThrow(/permission denied/);
    await expect(t.as(member, 'update gymnast_training set bars = 9')).rejects.toThrow(/permission denied/);
    await expect(t.as(member, 'insert into gymnast_training (gymnast_id, season_year) values (8, 2027)')).rejects.toThrow(/permission denied/);
});
