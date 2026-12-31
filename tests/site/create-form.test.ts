import type { Page } from '@playwright/test';
import { addLeague, addPlayer } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';
import { finish, heading, next, pickDraft, toPage, type Way } from './wizard';

test.use({ moment: 'preseason' });
const SHOTS = process.env.SHOTS;

async function open(page: Page) {
    await page.getByRole('button', { name: 'Start a league' }).click();
    return page.getByRole('dialog');
}
/** How far the page scrolls. The banner is only on the test site. */
const scrolls = (page: Page) => page.locator('.gds-dialog__body').evaluate((b) => b.scrollHeight - b.clientHeight);

const TITLES: Record<Way, string[]> = {
    Autodraft: ['How will you draft?', 'Who can be drafted?', 'How do teams compete?', 'How do teams score?', 'When is the autodraft?', 'How do rosters change after the draft?', 'How do waiver wire trades work?', 'Name your league', 'Your team', 'Do you have all your players?', 'Check your league', 'Your Discord post'],
    'Live draft': [], 'Slow draft': [], 'We already drafted': []
};
TITLES['Live draft'] = TITLES.Autodraft.flatMap((t, i) => [...(i === 1 ? ['How do players pick?'] : []), t.replace('the autodraft', 'the live draft')]);
TITLES['Slow draft'] = TITLES['Live draft'].map((t) => (t.startsWith('When') ? 'When does the slow draft start?' : t));
// A league that has drafted has its players, and nothing to post.
TITLES['We already drafted'] = ['How will you draft?', 'Have you drafted yet?', 'Did your draft have any rules?', ...TITLES.Autodraft.slice(2, 4), ...TITLES.Autodraft.slice(5, 9), 'Check your league'];

for (const way of Object.keys(TITLES) as Way[]) {
    for (const width of [360, 320]) test(`${way}: every page in order, with nothing below the fold, ${width} wide`, async ({ visit, db }, info) => {
        test.skip(info.project.name !== 'phone', 'sets its own size');
        await db.query('update discord_settings set live_on = true, test_on = true');
        const page = await visit('/join', await addPlayer(db, 'Morgan'));
        await page.setViewportSize({ width, height: 732 });
        const wizard = await open(page);
        for (const [i, title] of TITLES[way].entries()) {
            await heading(wizard, title);
            if (i === 0) await pickDraft(wizard, way);
            await page.waitForTimeout(150);
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/${way.split(' ')[0]}-${width}-${String(i + 1).padStart(2, '0')}.png` });
            await fitsAcross(page);
            // The check page and the post are read from top to bottom. Everything that asks something is in view.
            if (width === 360 && i < TITLES[way].indexOf('Check your league')) expect(await scrolls(page), title).toBeLessThanOrEqual(0);
            if (title === 'Check your league') await wizard.getByRole('button', { name: /^(See my post|Create league)$/ }).click();
            else if (title !== 'Your Discord post') await toPage(wizard, TITLES[way][i + 1], { league: 'Stuck Landing Club', team: 'Beam Queens' });
        }
    });
}

test('Edit on the check page opens one page and comes straight back', async ({ visit, db }) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    const wizard = await open(page);
    await toPage(wizard, 'Check your league');
    const row = (label: string) => wizard.getByRole('listitem').filter({ hasText: new RegExp(`^${label}`) }).getByRole('button');
    await expect(row('Scoring')).toContainText('20 gymnasts, 10 up, 5 count');
    await row('Scoring').click();
    await heading(wizard, 'How do teams score?');
    await wizard.getByRole('button', { name: /^Florida/ }).click();
    await wizard.getByRole('button', { name: 'Done' }).click();
    await heading(wizard, 'Check your league');
    await expect(row('Scoring')).toContainText('15 up');
    // Back leaves without going through the pages before it.
    await row('Trades').click();
    await wizard.getByRole('button', { name: /Back/ }).click();
    await heading(wizard, 'Check your league');

    // A change that adds a question asks it first.
    await row('League').click();
    await wizard.getByRole('radio', { name: /^Versus/ }).click();
    await next(wizard);
    await heading(wizard, 'Who is on which side?');
    await next(wizard);
    await heading(wizard, 'Check your league');
    await expect(row('Sides')).toContainText('Side 1 against Side 2');
    await row('Draft').first().click();
    await pickDraft(wizard, 'Slow draft');
    await next(wizard);
    await heading(wizard, 'How do players pick?');
    await next(wizard);
    await heading(wizard, 'When does the slow draft start?');
    await next(wizard);
    await heading(wizard, 'Check your league');
    await finish(wizard, page, 'Chalk Club');
    expect((await db.query('select format, slow_draft, up_count, max_teams from leagues where commissioner_id = $1', [host.id])).rows).toEqual([{ format: 'versus', slow_draft: true, up_count: 15, max_teams: 12 }]);
});

test('a small draft pool sets the most teams, and bigger teams lower it', async ({ visit, db }) => {
    const page = await visit('/join', await addPlayer(db, 'Host'));
    const wizard = await open(page);
    await toPage(wizard, 'Who can be drafted?');
    await expect(wizard.locator('summary', { hasText: 'Gymnasts' })).toContainText('Anyone');
    await wizard.locator('summary', { hasText: 'Gymnasts' }).click();
    await wizard.getByRole('checkbox', { name: /^Freshmen only/ }).check();
    await expect(wizard.locator('summary', { hasText: 'Gymnasts' })).toContainText('Freshmen only');
    await expect(wizard.getByText('75 freshmen, enough for 3 teams of 20.')).toBeVisible();
    await toPage(wizard, 'How do teams compete?');
    await expect(wizard.getByRole('textbox', { name: 'Teams in the league' })).toHaveValue('3');
    await expect(wizard.getByText('No more than 3 teams fit, because the draft pool is freshmen only.')).toBeVisible();
    await toPage(wizard, 'How do teams score?');
    await wizard.getByText('Set your own numbers').click();
    const size = wizard.getByRole('textbox', { name: 'Gymnasts per team' });
    await size.fill('30');
    await size.blur();
    await expect(wizard.getByText(/Your league now has room for 2 teams/)).toBeVisible();
    await size.fill('40');
    await size.blur();
    await expect(wizard.getByRole('alert')).toContainText('There are only 75 freshmen, and 2 teams of 40 need 80.');
    await expect(wizard.getByRole('button', { name: /^Next/ })).toBeDisabled();
});

test('every checkbox is level with the first line of its words, and its outline isn’t cut off', async ({ visit, db }) => {
    await db.query('update discord_settings set live_on = true, test_on = true');
    const page = await visit('/join', await addPlayer(db, 'Morgan'));
    const wizard = await open(page);
    let seen = 0;
    for (const title of ['How will you draft?', 'Who can be drafted?', 'How do waiver wire trades work?', 'Your team', 'Do you have all your players?']) {
        await toPage(wizard, title);
        if (title.startsWith('Who')) for (const topic of ['Gymnasts', 'Limits']) await wizard.locator('summary', { hasText: topic }).click();
        if (title.startsWith('How do waiver')) await wizard.getByRole('checkbox', { name: /injury swap/ }).check();
        for (const row of await wizard.locator('.ls-check:visible').all()) {
            seen++;
            const { off, room } = await row.evaluate((r) => {
                const words = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
                while (words.nextNode() && !words.currentNode.textContent!.trim());
                const line = document.createRange();
                line.selectNodeContents(words.currentNode);
                const mid = (b: DOMRect) => b.top + b.height / 2;
                const box = r.querySelector('input')!.getBoundingClientRect();
                return { off: Math.abs(mid(box) - mid(line.getClientRects()[0])), room: box.left - r.closest('.gds-dialog__body')!.getBoundingClientRect().left };
            });
            expect(off, `${title} ${await row.textContent()}`).toBeLessThanOrEqual(1);
            expect(room, title).toBeGreaterThanOrEqual(3);
        }
    }
    expect(seen).toBeGreaterThanOrEqual(11);
});

test('the name and theme follow the rules until the host types their own, and the pitch’s example is never posted', async ({ visit, db }, info) => {
    await db.query('update discord_settings set live_on = true, test_on = true');
    const host = await addPlayer(db, 'Mo');
    const page = await visit('/join', host);
    const wizard = await open(page);
    const name = wizard.getByLabel('League name');
    await pickDraft(wizard, 'Live draft');
    await toPage(wizard, 'Who can be drafted?');
    await wizard.locator('summary', { hasText: 'Gymnasts' }).click();
    await wizard.getByRole('checkbox', { name: /^Freshmen only/ }).check();
    const goOn = async (to: string) => {
        for (let i = 0; i < 12 && (await wizard.getByRole('heading', { level: 1 }).textContent()) !== to; i++) {
            const at = (await wizard.getByRole('heading', { level: 1 }).textContent())!;
            await next(wizard);
            await expect(wizard.getByRole('heading', { level: 1 })).not.toHaveText(at);
        }
    };
    await goOn('Name your league');
    await expect(name).toHaveValue(/^Freshmen Live Draft( \d+)?$/);
    await expect(wizard.getByText('Freshmen only')).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/274-${info.project.name}-name.png` });
    await next(wizard);
    await wizard.getByRole('checkbox', { name: /playing in this league/ }).uncheck();
    await goOn('Do you have all your players?');
    const pitch = wizard.getByLabel('Your pitch (optional)');
    await expect(pitch).toHaveValue('');
    await expect(pitch).toHaveAttribute('placeholder', /finding the next big star/);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/274-${info.project.name}-pitch.png` });
    await fitsAcross(page);
    // Too long stops here, unless they don't need players after all.
    await pitch.fill('x'.repeat(2000));
    await expect(wizard.getByRole('button', { name: /^Next/ })).toBeDisabled();
    await expect(wizard.getByRole('alert')).toContainText('too long');
    await wizard.getByRole('button', { name: 'Yes', exact: true }).click();
    await expect(pitch).toHaveCount(0);
    await expect(wizard.getByRole('button', { name: /^Next/ })).toBeEnabled();
    await wizard.getByRole('button', { name: 'Not yet' }).click();
    await pitch.fill('');
    await next(wizard);

    // A changed rule changes both.
    const row = (label: string) => wizard.getByRole('button', { name: new RegExp(`^${label}`) });
    await expect(row('Players')).toContainText('No pitch');
    await row('Draft pool').click();
    await wizard.locator('summary', { hasText: 'Gymnasts' }).click();
    await wizard.getByRole('checkbox', { name: /^Freshmen only/ }).uncheck();
    await next(wizard);
    await heading(wizard, 'Check your league');
    await expect(row('Name')).toContainText(/NameLive Draft/);
    // With a wheel it's a wheelie, and themes go in too.
    await row('Picking').click();
    await wizard.getByRole('radio', { name: /^Spin for a school/ }).click();
    await next(wizard);
    await heading(wizard, 'How many teams?');
    await next(wizard);
    await expect(row('Name')).toContainText(/NameWheelie/);
    await expect(row('Name')).toContainText('No theme');
    // Typed words stay.
    await row('Name').click();
    await name.fill('Chalk Talk');
    await wizard.locator('summary', { hasText: 'Theme' }).click();
    await wizard.getByLabel('Theme').fill('Chalk');
    await next(wizard);
    await row('Draft pool').click();
    await wizard.locator('summary', { hasText: 'Gymnasts' }).click();
    await wizard.getByRole('checkbox', { name: /^Freshmen only/ }).check();
    await next(wizard);
    await expect(row('Name')).toContainText('Chalk Talk');
    await expect(row('Name')).toContainText('Theme: Chalk');
    await wizard.getByRole('button', { name: 'See my post' }).click();
    const post = wizard.getByRole('group', { name: 'Preview of your Discord post' });
    await expect(post).toContainText('Chalk Talk');
    await expect(post).not.toContainText('A friendly league');
});

test('a theme that came from the draft pool changes with it in League settings, a typed one doesn’t', async ({ visit, db }) => {
    for (const [theme, after] of [['Freshmen only', null], ['Baby Vaulters', 'Baby Vaulters']] as const) {
        const league = await addLeague(db, await addPlayer(db, 'Host'), { draft_style: 'autodraft', pool_limit: 'freshmen', theme_text: theme });
        const page = await visit(`/leagues/${league.host.id}/info?settings=league`, league.host.player);
        const settings = page.getByRole('dialog');
        await settings.getByRole('tab', { name: 'Draft', exact: true }).click();
        await settings.locator('summary', { hasText: 'Gymnasts' }).click();
        await settings.getByRole('checkbox', { name: /^Freshmen only/ }).uncheck();
        await settings.getByRole('button', { name: 'Save changes' }).click();
        await expect(settings).toHaveCount(0);
        expect((await db.query('select pool_limit, theme_text from leagues where id = $1', [league.id])).rows).toEqual([{ pool_limit: null, theme_text: after }]);
    }
});
