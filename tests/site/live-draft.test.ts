import { addLeague, addPlayer, addTeam, roster } from '../lib/world.mjs';
import { problems } from './axe';
import { draftTool, expect, fitsAcross, popupsClosed, seeTipsAgain, test } from './fixtures';

test.use({ moment: 'preseason' });

test('two people draft together, start to finish', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2026-12-28T17:00:00Z', up_count: 2, count_score: 1 });
    const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    const hana = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    const jo = await visit(`/leagues/${other.id}/draft`, other.player);
    await expect(jo.getByRole('button', { name: 'Start draft' })).toHaveCount(0);
    await expect(hana.getByRole('region', { name: 'Live draft' }).getByText('2 of 2')).toBeVisible();
    await hana.getByRole('button', { name: 'Start draft' }).click();

    const picked = async () => Number((await db.query('select n from live_drafts where league_id = $1', [league.id])).rows[0].n);
    // Snake order for two teams, five rounds.
    for (const [n, seat] of [0, 1, 1, 0, 0, 1, 1, 0, 0, 1].entries()) {
        const page = seat ? jo : hana;
        await expect(page.getByRole('region', { name: 'On the clock' }).getByText('Your pick')).toBeVisible();
        await page.getByRole('button', { name: /^Draft [A-Z][a-z]+ [A-Z]/ }).first().click();
        await page.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
        await expect.poll(picked).toBe(n + 1);
        // Everyone reads who picked last.
        if (n === 0) {
            await expect(hana.locator('.ld-news')).toHaveText(/^You just picked.*[A-Z][a-z]+ [A-Z][a-z]+$/);
            await expect(jo.locator('.ld-news')).toHaveText(/^(?!You|.* just )\S.* picked.*[A-Z][a-z]+ [A-Z][a-z]+$/);
        }
    }
    for (const page of [hana, jo]) await expect(page.getByText(/draft (is )?(done|complete|over)|your team/i).first()).toBeVisible();
    expect(await roster(db, league.host)).toHaveLength(5);
    expect(await roster(db, other)).toHaveLength(5);

    // The picture starts with the scores on the page, and can be changed without changing the page.
    const by = hana.locator('.rep').getByRole('group', { name: 'Scores to use for scoring potential' }).getByRole('button');
    await by.click();
    await hana.getByRole('option', { name: 'NQS' }).click();
    await hana.getByRole('button', { name: 'Share', exact: true }).click();
    const share = hana.getByRole('dialog', { name: 'Share team stats' });
    const picture = share.locator('.si__image');
    await expect(picture).toHaveAccessibleName(/^Host Team: (scoring potential by NQS|no scoring potential yet)/);
    await expect(share.getByRole('button', { name: 'NQS' })).toHaveAttribute('aria-pressed', 'true');
    await share.getByRole('button', { name: 'Average' }).click();
    await expect(picture).toHaveAccessibleName(/by average [\d.]+, (1st|2nd) in the league\.$/);
    await share.getByRole('switch', { name: 'League ranks' }).click();
    await expect(picture).toHaveAccessibleName(/by average [\d.]+\.$/);
    await share.getByRole('button', { name: 'Roster' }).click();
    await expect(picture).toHaveAccessibleName(/^Host Team: 5 gymnasts with their schools/);
    await fitsAcross(hana);
    const saved = hana.waitForEvent('download');
    await share.getByRole('button', { name: 'Download' }).click();
    expect((await saved).suggestedFilename()).toBe('host-team-draft.png');
    const offered = () => share.locator('.so button').allInnerTexts();
    await share.getByRole('button', { name: 'By event' }).click();
    const here = await offered();
    expect(here).toContain('Highlights');
    await hana.keyboard.press('Escape');
    await expect(share).toHaveCount(0);
    await expect(by).toContainText('NQS');

    // The same choices as Share team stats.
    await popupsClosed(hana);
    await hana.goto(`/fantasy/#/leagues/${league.host.id}/leaderboard`);
    await hana.getByRole('button', { name: 'More', exact: true }).click();
    await hana.getByRole('menuitem', { name: 'Share team stats' }).click();
    await expect(picture).toBeVisible();
    await expect.poll(offered).toEqual(here);
});

test('your draft list works from the waiting page to your pick', async ({ visit, db }, info) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'live', draft_order: 'snake', random_draft_order: false, autodraft_start_at: '2026-12-28T17:00:00Z', up_count: 2, count_score: 1 });
    const other = await addTeam(db, league, await addPlayer(db, 'Jo'), 'Jo Team');
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    const jo = await visit(`/leagues/${other.id}/draft`, other.player);
    const listed = async () => (await db.query('select gymnast_id from draft_list_entries where league_member_id = $1', [league.host.id])).rows.length;

    // Before the draft: add someone, take her off again on the Draft tab, and add her back.
    await seeTipsAgain(page, db, league.host.player, ['draft-deadline:2027', 'host-news:2026-12', 'draft-list-guide', 'draft-list-order', 'live-draft-guide']);
    const add = page.locator('.tr-fa').getByRole('button', { name: /^Add [A-Z]/ });
    await page.getByRole('button', { name: 'Pick my own' }).click();
    const name = (await add.nth(1).getAttribute('aria-label'))!.replace('Add ', '');
    await add.nth(1).click();
    await expect.poll(listed).toBe(1);
    await page.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: `Remove ${name}` }).click();
    await expect.poll(listed).toBe(0);
    await page.getByRole('button', { name: 'Pick my own' }).click();
    await page.locator('.tr-fa').getByRole('button', { name: `Add ${name}` }).click();
    await expect.poll(listed).toBe(1);
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByText(name)).toBeVisible();

    // Until everyone is here, starting asks first.
    await expect(page.getByRole('region', { name: 'Live draft' }).getByText('2 of 2')).toBeVisible();
    await page.getByRole('button', { name: 'Start draft' }).click();
    const picks = async () => Number((await db.query('select n from live_drafts where league_id = $1', [league.id])).rows[0].n);
    const next = info.project.name === 'phone' ? page.getByRole('button', { name: `Draft ${name}, next on your list` }) : page.locator('.ld-side').getByRole('button', { name: `Draft ${name}` });
    await next.click();
    expect(await picks()).toBe(0);
    await page.getByRole('region', { name: 'Selected gymnast' }).getByRole('button', { name: /^Draft/ }).click();
    await expect.poll(picks).toBe(1);

    // Undo asks first, and only the host can do it.
    await expect(await draftTool(jo, 'Mute sound')).toBeVisible();
    for (const role of ['button', 'menuitem'] as const) await expect(jo.getByRole(role, { name: /Undo last pick|^Pause/ })).toHaveCount(0);
    await (await draftTool(page, 'Undo last pick')).click();
    await page.getByRole('button', { name: 'Keep the pick' }).click();
    expect(await picks()).toBe(1);
    await page.locator('.tr-fa .tr-g__name').first().click();
    // On someone else's turn the host can't pick for them.
    await expect(page.getByRole('dialog').getByRole('button', { name: /draft list$/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^(Pick for|Draft [A-Z])/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await picks()).toBe(1);
    await (await draftTool(page, 'Undo last pick')).click();
    await page.getByRole('button', { name: 'Undo the pick' }).click();
    await expect.poll(picks).toBe(0);
});

test('a host without a team runs the draft but picks for nobody', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2026-12-28T17:00:00Z', up_count: 2, count_score: 1 });
    for (const name of ['Jo', 'Kim']) await addTeam(db, league, await addPlayer(db, name));
    await db.query('delete from league_members where id = $1', [league.host.id]);
    const { rows } = await db.query(`insert into league_members (league_id, user_id, team_name, is_playing) values ($1, $2, 'League host', false) returning id`, [league.id, league.host.player.id]);
    const page = await visit(`/leagues/${rows[0].id}/draft`, league.host.player);
    await page.getByRole('button', { name: 'Start draft' }).click();
    await page.getByRole('button', { name: 'Start now' }).click();
    await expect(page.getByRole('region', { name: 'On the clock' })).toBeVisible();
    await expect(await draftTool(page, 'Undo last pick')).toBeVisible();
    await page.keyboard.press('Escape');
    // A tap anywhere on a row shows her stats, and nothing there picks her.
    await page.locator('.tr-fa .tr-pick__hit').first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('button', { name: /^(Pick for|Draft [A-Z]|Choose )/ })).toHaveCount(0);
});

test('in a Duel league, everyone sees their partner from the first pick on', async ({ visit, db }, info) => {
    const shot = (page: any, name: string) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-duel-${name}.png` });
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { format: 'duel', placed_by: 'random', draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2026-12-28T17:00:00Z', up_count: 2, count_score: 1 });
    const others = [];
    for (const name of ['Jo', 'Kim', 'Lee']) others.push(await addTeam(db, league, await addPlayer(db, name)));
    const everyone = [league.host, ...others];
    const hana = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    const jo = await visit(`/leagues/${others[0].id}/draft`, others[0].player);
    // The league page is open too, from before the draft.
    const waiting = await visit(`/leagues/${others[1].id}`, others[1].player);
    for (const page of [waiting, jo]) await expect(page.getByText("That's when you'll see who your partner is.")).toBeVisible();
    await shot(jo, 'lobby');
    await hana.getByRole('button', { name: 'Start draft' }).click();
    await hana.getByRole('button', { name: 'Start now' }).click();
    await expect(hana.getByRole('region', { name: 'On the clock' })).toBeVisible();

    const { rows } = await db.query('select id::int as id, group_no from league_members where league_id = $1', [league.id]);
    const mate = (id: number) => everyone.find((t) => t.id === rows.find((r: any) => r.id !== id && r.group_no === rows.find((x: any) => x.id === id).group_no).id)!.player.name;
    for (const [page, team] of [[hana, league.host], [jo, others[0]]] as const) {
        await expect(page.getByText(`Your partner is ${mate(team.id)}`)).toBeVisible();
        await page.getByRole('tab', { name: 'Team' }).click();
        await page.locator('.ld-teampick button').first().click();
        for (const t of everyone) {
            const label = t.id === team.id ? `${t.player.name} (you) · with ${mate(t.id)}` : `${t.player.name} · with ${mate(t.id) === team.player.name ? 'you' : mate(t.id)}`;
            await expect(page.getByText(label, { exact: true }).last()).toBeVisible();
        }
        await fitsAcross(page);
        await page.waitForTimeout(300);
        await shot(page, `teams-${team === league.host ? 'host' : 'player'}`);
        await page.keyboard.press('Escape');
    }
    // The draft opened by itself on the league page too.
    await expect(waiting.getByText(`Your partner is ${mate(others[1].id)}`)).toBeVisible({ timeout: 15_000 });
    expect(await problems(jo, 'Duel draft')).toEqual([]);

    // Someone who opens the room late, and everyone once it's over.
    const kim = await visit(`/leagues/${others[1].id}/draft`, others[1].player);
    await expect(kim.getByText(`Your partner is ${mate(others[1].id)}`)).toBeVisible();
    // The site picks for everyone, without the wait.
    await db.query('insert into live_draft_seats (league_member_id, autopick) select id, true from league_members where league_id = $1 on conflict (league_member_id) do update set autopick = true', [league.id]);
    await expect
        .poll(async () => {
            await db.query(`update live_drafts set auto_at = now() where league_id = $1 and phase = 'live'`, [league.id]);
            await db.query('select live_draft_autopick($1)', [league.id]);
            return (await db.query('select phase from live_drafts where league_id = $1', [league.id])).rows[0].phase;
        }, { timeout: 25_000 })
        .toBe('done');
    await expect(hana.getByRole('heading', { name: 'Draft finished' })).toBeVisible();
    await expect(hana.getByText(`Your partner is ${mate(league.host.id)}`)).toBeVisible();
    await hana.goto(`/fantasy/#/leagues/${league.host.id}`);
    await expect(hana.getByRole('region', { name: 'Your team is drafted' })).toContainText(`Your partner is ${mate(league.host.id)}.`);
    await fitsAcross(hana);
    await shot(hana, 'after');
});

test('in a Versus league, the draft shows your side', async ({ visit, db }) => {
    const league = await addLeague(db, await addPlayer(db, 'Hana'), { format: 'versus', side_names: ['Sun', 'Moon'], placed_by: 'random', draft_style: 'live', draft_order: 'snake', autodraft_start_at: '2026-12-28T17:00:00Z', up_count: 2, count_score: 1 });
    const jo = await addTeam(db, league, await addPlayer(db, 'Jo'));
    const page = await visit(`/leagues/${league.host.id}/draft`, league.host.player);
    await visit(`/leagues/${jo.id}/draft`, jo.player);
    await expect(page.getByText("That's when you'll see which side you're on.")).toBeVisible();
    await expect(page.getByRole('region', { name: 'Live draft' }).getByText('2 of 2')).toBeVisible();
    await page.getByRole('button', { name: 'Start draft' }).click();
    await expect(page.getByText(/^You’re on (Sun|Moon)$/)).toBeVisible();
});
