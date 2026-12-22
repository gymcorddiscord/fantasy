import type { Page } from '@playwright/test';
import { addGymnasts, addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, test } from './fixtures';

/**
 * A mid-range phone on an ordinary connection, first visit, nothing saved.
 * Each page has a time limit (the middle of five visits) and a download limit.
 * If a page goes over because of something worth its size, raise the number here on purpose.
 */
const LIMITS = {
    'front page': { seconds: 3, kilobytes: 330 },
    'gymnast stats': { seconds: 5, kilobytes: 1000 },
    lineups: { seconds: 5, kilobytes: 600 }
};

const PHONE = { offline: false, latency: 100, downloadThroughput: 1_250_000, uploadThroughput: 600_000 };
const VISITS = 5;

test.describe.configure({ timeout: 90_000 });

for (const [name, limit] of Object.entries(LIMITS)) {
    test(`${name} opens within ${limit.seconds} seconds`, async ({ visit, db }) => {
        const league = await addLeague(db, await addPlayer(db, 'Host'));
        await addGymnasts(db, league.host, [11, 12, 13, 14, 15]);
        const seconds: number[] = [];
        let kilobytes = 0;
        for (let i = 0; i < VISITS; i++) {
            const blank = await visit('/credits', name === 'lineups' ? league.host.player : null);
            const page: Page = await blank.context().newPage();
            await blank.close();
            const devtools = await page.context().newCDPSession(page);
            await devtools.send('Network.enable');
            await devtools.send('Network.clearBrowserCache');
            await devtools.send('Network.emulateNetworkConditions', PHONE);
            await devtools.send('Emulation.setCPUThrottlingRate', { rate: 4 });
            let bytes = 0;
            devtools.on('Network.loadingFinished', (e) => (bytes += e.encodedDataLength));
            const start = Date.now();
            await page.goto({ 'front page': '/fantasy/', 'gymnast stats': '/fantasy/#/public/gymnasts', lineups: `/fantasy/#/leagues/${league.host.id}/lineups` }[name]!);
            await {
                'front page': page.getByRole('button', { name: 'Log in with Discord' }),
                'gymnast stats': page.getByRole('button', { name: /^View performance detail/ }).first(),
                lineups: page.getByRole('checkbox').first()
            }[name]!.waitFor();
            seconds.push((Date.now() - start) / 1000);
            kilobytes = Math.round(bytes / 1024);
            await page.context().close();
        }
        const middle = seconds.sort((a, b) => a - b)[Math.floor(VISITS / 2)];
        console.log(`${name}: ${middle.toFixed(1)} s (${seconds[0].toFixed(1)} to ${seconds.at(-1)!.toFixed(1)}), ${kilobytes} KB`);
        expect(middle).toBeLessThan(limit.seconds);
        expect(kilobytes).toBeLessThan(limit.kilobytes);
    });
}

test('standings stay quick with 60 leagues and a whole season of lineups', async ({ db }) => {
    const host = await addPlayer(db, 'Busy');
    // Skips the per-row rules while loading 57,600 picks. The checks below are what's timed.
    await db.query('set session_replication_role = replica');
    let last: any;
    for (let l = 0; l < 60; l++) {
        last = await addLeague(db, host, { roster_size: 20, up_count: 10, count_score: 5 });
        const teams = [last.host];
        for (let i = 0; i < 7; i++) teams.push(await addTeam(db, last, await addPlayer(db, 'P')));
        await db.query('insert into roster_gymnasts (league_id, league_member_id, gymnast_id) select $1, t, (n - 1) * 20 + g from unnest($2::bigint[]) with ordinality x(t, n), generate_series(1, 20) g', [last.id, teams.map((t) => t.id)]);
        await db.query(`insert into lineup_selections (league_id, league_member_id, gymnast_id, event, season_year, week_number)
            select $1, t, (n - 1) * 20 + g, e, 2027, w from unnest($2::bigint[]) with ordinality x(t, n), generate_series(1, 10) g, unnest(array['vault', 'bars', 'beam', 'floor']) e, generate_series(1, 3) w`, [last.id, teams.map((t) => t.id)]);
    }
    await db.query('reset session_replication_role');
    await db.query('analyze');
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
        const start = performance.now();
        const { rows } = await db.query('select * from team_week_scores where league_id = $1 and season_year = 2027', [last.id]);
        times.push(performance.now() - start);
        expect(rows).toHaveLength(24);
    }
    const middle = times.sort((a, b) => a - b)[2];
    console.log(`standings: ${middle.toFixed(0)} ms`);
    expect(middle).toBeLessThan(300);
});

test.describe('draft night', () => {
    test.use({ moment: 'preseason' });
    test('48 people in 4 live drafts all get answers within a second', async ({ db, baseURL }) => {
        const { session } = await import('../lib/stack.mjs');
        const people: { league: number; token: string }[] = [];
        for (let l = 0; l < 4; l++) {
            const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2026-12-28T17:00:00Z' });
            const players = [league.host.player];
            for (let i = 0; i < 11; i++) players.push((await addTeam(db, league, await addPlayer(db, 'P'))).player);
            for (const p of players) people.push({ league: league.id, token: session(p.id, p.name).access_token });
        }
        const ask = async (fn: string, p: (typeof people)[number]) => {
            const start = performance.now();
            const r = await fetch(`${baseURL}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { authorization: `Bearer ${p.token}`, 'content-type': 'application/json', 'x-moment': 'preseason' }, body: JSON.stringify({ p_league: p.league }) });
            expect(r.status, await r.text()).toBe(200);
            return performance.now() - start;
        };
        for (let l = 0; l < 4; l++) await ask('live_draft_start', people[l * 12]);
        // The page asks every 2 seconds. Five rounds of everyone asking at the same instant is the worst case.
        const times: number[] = [];
        for (let round = 0; round < 5; round++) times.push(...(await Promise.all(people.map((p) => ask('live_draft_sync', p)))));
        const slowest = Math.max(...times);
        console.log(`draft night: slowest answer ${slowest.toFixed(0)} ms`);
        expect(slowest).toBeLessThan(1000);
    });
});
