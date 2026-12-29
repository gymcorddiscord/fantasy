import { addLeague, addPlayer, addTeam } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'preseason' });
const MORE_SCORES = ['Most recent', 'Last 3 meets', 'Hit rate %', 'Meets competed %', '9.95+ scores', '9.9+ scores', 'Rank on team'];

test('every FAQ answer opens and fits the screen', async ({ visit, db }, info) => {
    const page = await visit('/faq', await addPlayer(db, 'Reader'));
    await page.getByText('Can we draft before the league is full?').click();
    await expect(page.getByText('Only the teams that have joined get picks')).toBeVisible();
    // Hard mode is only on beta for now, so live's FAQ can't mention it.
    if (info.project.name === 'live') await expect(page.getByText(/hard mode/i)).toHaveCount(0);

    const questions = page.locator('.faq__item');
    for (const q of await questions.all()) if ((await q.getAttribute('open')) === null) await q.locator('summary').click();
    await expect(page.locator('.faq__item:not([open])')).toHaveCount(0);
    await fitsAcross(page);
});

test('searching the FAQ narrows the questions, and clearing brings them back', async ({ visit, db }) => {
    const page = await visit('/faq', await addPlayer(db, 'Reader'));
    const questions = page.locator('.faq__item');
    const box = page.getByPlaceholder('Search the FAQ');
    await expect(box).toBeVisible();
    const all = await questions.count();

    await box.fill('draft');
    await expect(page.getByRole('heading', { name: 'Getting started' })).toHaveCount(0);
    expect(await questions.count()).toBeLessThan(all);
    await fitsAcross(page);

    // One match opens by itself.
    await box.fill('teams tie');
    await expect(questions).toHaveCount(1);
    await expect(page.getByText('The team with more weekly wins ranks higher')).toBeVisible();

    await box.fill('zzz');
    await expect(page.getByText('Nothing here matches that.')).toBeVisible();
    await page.getByRole('button', { name: 'Clear search' }).click();
    await expect(questions).toHaveCount(all);
});

test('someone in a league who only has a code can enter it from the FAQ', async ({ visit, db }) => {
    const player = await addPlayer(db, 'Coder');
    await addTeam(db, await addLeague(db, await addPlayer(db, 'Host')), player);
    const page = await visit('/faq', player);
    await page.getByText('How do I join a league?').click();
    await page.getByRole('link', { name: 'enter it here' }).click();
    await expect(page.getByLabel('Invite link or code')).toBeVisible();
});

test('the FAQ explains every score a draft list can show', async ({ visit, db }) => {
    const page = await visit('/faq', await addPlayer(db, 'Reader'));
    await page.getByPlaceholder('Search the FAQ').fill('hit rate');
    await expect(page.locator('.faq__item')).toHaveCount(1);
    await expect(page.locator('.faq__item dt')).toHaveText(['Average', 'NQS', 'Median', 'Season high', 'Level 10 high', ...MORE_SCORES]);
    await fitsAcross(page);
});
