import { expect, it } from 'vitest';
import { lockAt } from '../../frontend/src/lib/season';
import { deriveWeekNumber } from '../../frontend/src/lib/scoreImport';
import { useDatabase } from './db';

const t = useDatabase();

it('the site and the database agree on every lock from 2026 to 2040', async () => {
    const { rows } = await t.db.query('select s, w, lineup_lock_at(s, w) as at from generate_series(2026, 2040) s, generate_series(1, 16) w');
    for (const r of rows) expect(r.at.toISOString(), `${r.s} week ${r.w}`).toBe(lockAt(r.s, r.w).toISOString());
});

it('the site and the database put every meet in the same week', async () => {
    const { rows } = await t.db.query(`select d::date::text as day, week_number_for_meet_date(d::date) as week from generate_series(timestamp '2027-01-01', '2027-04-20', '1 day') d`);
    for (const r of rows) expect(deriveWeekNumber(r.day), r.day).toBe(r.week);
});

it('waivers run at 11:59 PM Eastern, before and after the clocks change', async () => {
    const next = (at: string) => t.value(`select waiver_slot('wed_2359', $1, true)`, [at]) as Promise<Date>;
    expect((await next('2027-03-08T17:00:00Z')).toISOString()).toBe('2027-03-11T04:59:00.000Z');
    expect((await next('2027-03-15T17:00:00Z')).toISOString()).toBe('2027-03-18T03:59:00.000Z');
});
