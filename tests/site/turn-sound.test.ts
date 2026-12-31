import type { Page } from '@playwright/test';
import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { draftTool, expect, test } from './fixtures';

test.use({ moment: 'preseason' });

test('the your turn sound comes back after another app or a locked screen stopped it', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'live', draft_order: 'snake', random_draft_order: false, autodraft_start_at: '2026-12-28T17:00:00Z', up_count: 2, count_score: 1 });
    const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    const hana = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    const jo = await visit(`/leagues/${other.id}/draft`, other.player);
    // Count sounds, and keep hold of the player so the test can stop it like a phone does.
    await jo.addInitScript(() => {
        const w = window as any;
        const Real = window.AudioContext;
        window.AudioContext = class extends Real {
            constructor() {
                super();
                w.audio = this;
            }
        };
        const start = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function (...a) {
            console.log('ding');
            return start.apply(this, a);
        };
    });
    let dings = 0;
    jo.on('console', (m) => void (m.text() === 'ding' && dings++));
    await jo.reload();
    const stop = () => jo.evaluate(() => (window as any).audio.suspend());
    const pick = async (page: Page) => {
        const n = async () => Number((await db.query('select n from live_drafts where league_id = $1', [league.id])).rows[0].n);
        await expect(page.getByRole('region', { name: 'On the clock' }).getByText('Your pick')).toBeVisible();
        const before = await n();
        await page.getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).first().click();
        await page.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
        await expect.poll(n).toBe(before + 1);
    };
    const yourPick = () => expect(jo.getByRole('region', { name: 'On the clock' }).getByText('Your pick')).toBeVisible();

    await expect(hana.getByRole('region', { name: 'Live draft' }).getByText('2 of 2')).toBeVisible();
    await hana.getByRole('button', { name: 'Start draft' }).click();
    await pick(hana);
    await expect.poll(() => dings).toBe(1);

    // Two picks in a row make a sound each.
    await pick(jo);
    await expect.poll(() => dings).toBe(2);
    await pick(jo);
    await jo.waitForTimeout(500);
    expect(dings).toBe(2);

    // Coming back to the page starts it again without a tap.
    await stop();
    const off = jo.getByRole('img', { name: 'Sound is off' }).or(jo.getByRole('button', { name: 'Turn on sound' }));
    await expect(off).toBeVisible();
    await jo.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(off).toHaveCount(0);

    // A turn that starts while it's stopped still makes the sound, once.
    await stop();
    await pick(hana);
    await pick(hana);
    await yourPick();
    await expect.poll(() => dings).toBe(3);

    // Muted stays quiet.
    await pick(jo);
    await expect.poll(() => dings).toBe(4);
    await (await draftTool(jo, 'Mute sound')).click();
    await pick(jo);
    await stop();
    await pick(hana);
    await pick(hana);
    await yourPick();
    await jo.waitForTimeout(1000);
    expect(dings).toBe(4);
});
