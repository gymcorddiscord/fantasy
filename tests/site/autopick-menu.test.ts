import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { draftTool, expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'preseason' });

const LIVE = { draft_style: 'live', random_draft_order: false, draft_order: 'snake', autodraft_start_at: '2026-12-28T17:00:00Z' };

// On your turn the site picks seconds after this is on, so the menu asks first and nothing changes until you say yes.
for (const [name, set, on, off, yes, no, says] of [
    ['draft', {}, 'Turn on autopick', 'Turn off autopick', 'Turn it on', 'I’ll pick', 'Your draft list is empty, so the site chooses for you'],
    ['school wheel', { draft_wheel: 'school' }, 'Turn on autopick', 'Turn off autopick', 'Turn it on', 'I’ll pick', 'Your draft list is empty, so the site spins and chooses for you'],
    ['gymnast wheel', { draft_wheel: 'gymnast' }, 'Spin for me', 'Spin for myself', 'Spin for me', 'I’ll spin', 'The site spins']
] as const)
    test(`on a phone, a player turns autopick on and off in the menu: ${name}`, async ({ visit, db }, info) => {
        test.skip(info.project.name !== 'phone', 'computers show the switch beside the pool');
        const host = await addPlayer(db, 'Hana');
        const league = await addLeague(db, host, { ...LIVE, ...set });
        const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
        const shot = async (page: typeof hana, step: string) => void (process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${name.replace(' ', '-')}-${step}.png` })));
        const saved = async (id: number) => (await db.query('select autopick from live_draft_seats where league_member_id = $1', [id])).rows[0]?.autopick ?? false;

        const hana = await visit(`/leagues/${league.host.id}/draft`, host);
        await hana.getByRole('button', { name: 'Start draft' }).click();
        await hana.getByRole('button', { name: 'Start now' }).click();
        await expect(hana.getByRole('region', { name: 'On the clock' })).toContainText(/Your (pick|spin)/);

        // Waiting for a turn: a player who isn't the host.
        const jo = await visit(`/leagues/${other.id}/draft`, other.player);
        // With someone on the list, the site picks from it. An empty one is said on the host's turn below.
        if (name === 'draft') {
            await jo.getByRole('button', { name: / on your draft list$/ }).first().click();
            await expect(jo.getByRole('region', { name: 'Added to your draft list' })).toBeVisible();
        }
        const item = await draftTool(jo, on);
        await expect(item).toBeVisible();
        await shot(jo, '1-menu');
        await item.click();
        const ask = jo.getByRole('region', { name: on === 'Spin for me' ? 'Let the site spin for you?' : 'Turn on autopick?' });
        await expect(ask).toContainText(`${name === 'draft' ? 'The site picks from your draft list' : says} as soon as each of your turns starts.`);
        await fitsAcross(jo);
        // That check ends in light mode, and pictures look better all in one.
        if (!process.env.SHOTS) expect(await problems(jo, name)).toEqual([]);
        await shot(jo, '2-asks');
        await ask.getByRole('button', { name: no }).click();
        await expect(ask).toHaveCount(0);
        expect(await saved(other.id)).toBe(false);

        await (await draftTool(jo, on)).click();
        await ask.getByRole('button', { name: yes }).click();
        await expect.poll(() => saved(other.id)).toBe(true);
        const clock = jo.getByRole('region', { name: 'On the clock' });
        await expect(clock.getByRole('button', { name: off })).toBeVisible();
        await shot(jo, '3-on');
        await expect(await draftTool(jo, off)).toBeVisible();
        await shot(jo, '4-menu-on');
        // Off is safe, so it doesn't ask.
        await jo.getByRole('menuitem', { name: off }).click();
        await expect.poll(() => saved(other.id)).toBe(false);

        // On your own turn the question says so.
        await (await draftTool(hana, on)).click();
        await expect(hana.getByText(`${says} as soon as each of your turns starts, including this one.`)).toBeVisible();
        await fitsAcross(hana);
        await shot(hana, '5-your-turn');
    });
