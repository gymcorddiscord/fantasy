import { expect, type Page, type Locator } from '@playwright/test';

/** Create a league, one topic at a time. Each step here is one page of the form. */
export const next = (wizard: Locator) => wizard.getByRole('button', { name: /^(Next|Done)/ }).click();
export const heading = (wizard: Locator, name: string | RegExp) => expect(wizard.getByRole('heading', { level: 1, name })).toBeVisible();

export type Way = 'Autodraft' | 'Live draft' | 'Slow draft' | 'We already drafted';
export const pickDraft = (wizard: Locator, way: Way) => wizard.getByRole('button', { name: new RegExp(`^${way}`) }).click();

/** Presses Next until this page, filling in the two names on the way. */
export async function toPage(wizard: Locator, title: string | RegExp, { league = 'Chalk Club', team = 'Host Hawks' }: { league?: string; team?: string } = {}) {
    const h1 = wizard.getByRole('heading', { level: 1 });
    for (let i = 0; i < 14; i++) {
        const at = (await h1.textContent())!;
        if (typeof title === 'string' ? at === title : title.test(at)) return;
        if (at === 'Name your league') await wizard.getByLabel('League name').fill(league);
        if (at === 'Your team' && (await wizard.getByLabel('Team name').isVisible())) {
            await wizard.getByLabel('Team name').fill(team);
            await wizard.getByRole('button', { name: 'Blue' }).click();
            await wizard.getByRole('button', { name: 'White' }).click();
        }
        await next(wizard);
        await expect(h1).not.toHaveText(at);
    }
    throw new Error(`No page called ${title}`);
}

/** Ticks (or unticks) categories of "Only certain gymnasts", like { Type: ['Freshmen'] }, and goes back to the form. */
export async function categories(form: Locator, picks: Record<string, string[]>, on = true) {
    const page = form.page().locator('.pp');
    const radio = form.getByRole('radio', { name: /^Only certain gymnasts/ });
    if (await radio.isChecked()) await form.locator('.pl__part').filter({ has: form.page().getByRole('radio', { name: /^Only certain gymnasts/ }) }).getByRole('button').click();
    else await radio.check();
    for (const [tab, names] of Object.entries(picks)) {
        await page.getByRole('tab', { name: tab }).click();
        for (const name of names) await page.getByLabel(name, { exact: true }).setChecked(on);
    }
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page).toHaveCount(0);
}

/** On the check page, says the host has all their players, so there's no post. The question is only there when leagues can be posted on Discord. */
export async function ready(wizard: Locator) {
    const players = wizard.getByRole('button', { name: /^Players/ });
    if (!(await players.isVisible())) return;
    await players.click();
    await wizard.getByRole('button', { name: 'Yes', exact: true }).click();
    await next(wizard);
    await heading(wizard, 'Check your league');
}

/** From any page to the end, for a host who has all their players. */
export async function finish(wizard: Locator, page: Page, league: string, team?: string) {
    await toPage(wizard, 'Check your league', { league, team });
    await ready(wizard);
    await wizard.getByRole('button', { name: 'Create league' }).click();
    await expect(page.getByRole('heading', { name: `${league} is ready` })).toBeVisible();
}

/** The whole form with its defaults, from the first page to the last screen. */
export async function createLeague(page: Page, league: string, { way = 'Live draft', team }: { way?: Way; team?: string } = {}) {
    const wizard = page.getByRole('dialog');
    await pickDraft(wizard, way);
    await finish(wizard, page, league, team);
}
