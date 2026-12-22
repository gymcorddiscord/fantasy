import { expect, it } from 'vitest';
import { addGymnasts, addLeague, addPlayer, addTeam, putUp } from '../lib/world.mjs';
import { useDatabase } from './db';

const t = useDatabase();
const DAY = 86400e3;
const WEEKS = 9;
const lockMs = (week: number) => Date.UTC(2027, 0, 8 + 7 * (week - 1), 14, 0, 5);

/** The same "random" numbers every run. */
function numbers(seed: number) {
    return () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
}

/**
 * Plays made-up seasons with 25 teams that set a lineup about one week in three, and checks every
 * warning and removal against a count kept here. In the last one the host turns the rule off and on again.
 */
it.each([1, 2, 3])('inactive teams go only after 3 missed weeks and a warning (season %i)', { timeout: 120_000 }, async (season) => {
    const random = numbers(season * 7919);
    await t.setNow('2026-12-28T17:00:00Z');
    await t.db.query(`update inactive_team_rule set counts_from = '2026-12-23'`);
    await t.db.query('delete from excused_lineup_weeks');
    await t.db.query('delete from leagues');
    const host = await addPlayer(t.db, 'Host');
    const league = await addLeague(t.db, host);
    const teams: any[] = [league.host];
    for (let i = 0; i < 24; i++) teams.push(await addTeam(t.db, league, await addPlayer(t.db, 'Player')));
    for (const [i, team] of teams.entries()) await addGymnasts(t.db, team, [1 + i * 2, 2 + i * 2]);
    const excused = 2 + Math.floor(random() * 5);
    await t.db.query(`insert into excused_lineup_weeks values (2027, $1, 'Site was down')`, [excused]);
    /** Which weeks each team sets. The host never misses one. */
    const sets = teams.map((_, i) => Array.from({ length: WEEKS + 1 }, () => i === 0 || random() < 0.35));

    const offAt = season === 3 ? lockMs(5) + 2 * DAY : Infinity;
    const onAt = offAt + 2 * DAY;
    let countsFrom = 0;
    const warnedSince = new Map<number, number>();
    const removed = new Set<number>();
    const step = DAY / 2;
    for (let now = lockMs(1) - DAY; now < lockMs(WEEKS); now += step) {
        const justNow = (at: number) => now >= at && now - step < at;
        await t.setNow(new Date(now).toISOString());
        if (justNow(offAt)) await t.as(host, 'select set_remove_inactive($1, false)', [league.id]);
        if (justNow(onAt)) {
            await t.as(host, 'select set_remove_inactive($1, true)', [league.id]);
            countsFrom = now;
        }
        // Lineups go in between a day and half a day before the lock.
        for (let w = 1; w <= WEEKS; w++) {
            if (now + step >= lockMs(w) || now + DAY < lockMs(w)) continue;
            for (const [i, team] of teams.entries()) if (sets[i][w] && !removed.has(i)) await putUp(t.db, team, w, 'vault', [1 + i * 2]);
        }
        const shown = await t.as(host, 'select member_id::int as id, missed from inactive_teams($1) where removed_id is null', [league.id]);
        await t.value('select process_inactive_teams()');
        const gone = (await t.db.query('select league_member_id::int as id from removed_teams')).rows.map((r) => r.id);
        for (const [i, team] of teams.entries()) {
            if (removed.has(i)) continue;
            let missed = 0;
            for (let w = 1; w <= WEEKS && lockMs(w) <= now; w++) {
                if (sets[i][w]) missed = 0;
                else if (w !== excused && lockMs(w) > countsFrom) missed++;
            }
            if (gone.includes(team.id)) {
                expect(missed).toBeGreaterThanOrEqual(3);
                // The hourly check runs every half day here, so 6 days can look like 5.5.
                expect(now - (warnedSince.get(i) ?? now)).toBeGreaterThanOrEqual(5.4 * DAY);
                removed.add(i);
                continue;
            }
            const warning = shown.find((r) => r.id === team.id);
            if (warning) {
                expect(warning.missed).toBe(missed);
                if (!warnedSince.has(i)) warnedSince.set(i, now);
            } else warnedSince.delete(i);
        }
    }
    expect(removed.has(0)).toBe(false);
    expect(removed.size).toBeGreaterThan(5);
});
