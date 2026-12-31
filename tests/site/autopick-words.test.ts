import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { problems } from './axe';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'preseason' });

const LIVE = { draft_style: 'live', autodraft_start_at: null, random_draft_order: false, draft_order: 'snake' };

// A player asked if the switch waits for the end of the 12 hours. Both answers have to be on the page.
for (const [name, set, label, says] of [
    ['slow gymnast wheel', { slow_draft: true, slow_seconds: 43200, draft_wheel: 'gymnast' }, 'Spin for me when my turn starts', 'The site spins as soon as each of your turns starts'],
    ['live gymnast wheel', { draft_wheel: 'gymnast' }, 'Spin for me when my turn starts', 'The site spins as soon as each of your turns starts'],
    ['slow school wheel', { slow_draft: true, slow_seconds: 43200, draft_wheel: 'school' }, 'Autopick when my turn starts', 'The site spins and picks from your draft list as soon as each of your turns starts'],
    ['slow draft', { slow_draft: true, slow_seconds: 43200 }, 'Autopick when my turn starts', 'The site picks from your draft list as soon as each of your turns starts']
] as const)
    test(`the switch says when the site takes your turn: ${name}`, async ({ visit, db }, info) => {
        const league = await addLeague(db, await addPlayer(db, 'Hana'), { ...LIVE, ...set });
        const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
        const jo = await visit(`/leagues/${other.id}/draft`, other.player);
        const auto = jo.getByRole('switch', { name: label });
        await expect(auto).toHaveAccessibleDescription(new RegExp(`^${says}, without waiting for your time to run out`));
        if (label.startsWith('Spin')) await expect(jo.getByText(`You get ${'slow_draft' in set ? 'up to 12 hours' : '60 seconds'} to spin on your turn. If your time runs out, the site spins for you.`)).toBeVisible();
        await auto.click();
        await expect(auto).toBeChecked();
        await expect.poll(async () => (await db.query('select autopick from live_draft_seats where league_member_id = $1', [other.id])).rows[0]?.autopick).toBe(true);
        await fitsAcross(jo);
        expect(await problems(jo, name)).toEqual([]);
        if (process.env.SHOTS) {
            await auto.click();
            await expect(auto).not.toBeChecked();
            await auto.scrollIntoViewIfNeeded();
            await jo.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-${name.replaceAll(' ', '-')}.png` });
        }
    });
