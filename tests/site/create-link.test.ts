import { addLeague, addPlayer } from '../lib/world.mjs';
import { expect, test } from './fixtures';
import { pickDraft, toPage } from './wizard';

test.use({ moment: 'preseason' });

test('the host page’s link opens the form with the name filled in', async ({ visit, db }) => {
    const me = await addPlayer(db, 'Me');
    await addLeague(db, me, { name: 'First League' });
    const page = await visit('/create?name=Bite%20Club%20%26%20Friends', me);
    await toPage(page.getByRole('dialog'), 'Name your league');
    await expect(page.getByRole('dialog').getByLabel('League name')).toHaveValue('Bite Club & Friends');
    // The address is gone, so a refresh or Back doesn't open the form again.
    await expect(page).not.toHaveURL(/create/);
});

test('someone with no league can use it too, with a name filled in', async ({ visit, db }) => {
    const me = await addPlayer(db, 'New');
    const page = await visit('/create', me);
    await toPage(page.getByRole('dialog'), 'Name your league');
    await expect(page.getByRole('dialog').getByLabel('League name')).toHaveValue(/^Autodraft( \d+)?$/);
});

test('a name another league has gets a number, and a slow draft with little time is Quickly Slow', async ({ visit, db }, info) => {
    await db.query("delete from leagues where name ~ '^Quickly Slow Wheelie'");
    await addLeague(db, await addPlayer(db, 'Other'), { name: 'Quickly slow wheelie' });
    const page = await visit('/create', await addPlayer(db, 'New'));
    const wizard = page.getByRole('dialog');
    await pickDraft(wizard, 'Slow draft');
    await toPage(wizard, 'How do players pick?');
    await wizard.getByRole('radio', { name: /^Spin for a school/ }).click();
    await toPage(wizard, 'Name your league');
    await expect(wizard.getByLabel('League name')).toHaveValue('Quickly Slow Wheelie 2');
    // More names, until they type one.
    const more = wizard.getByRole('button', { name: 'Another idea' });
    await more.click();
    await expect(wizard.getByLabel('League name')).toHaveValue(/^Wheelie Good League/);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/idea-${info.project.name}.png` });
    await wizard.getByLabel('League name').fill('Mine');
    await expect(more).toHaveCount(0);
    await wizard.getByLabel('League name').fill('');
    await more.click();
    await expect(wizard.getByLabel('League name')).toHaveValue(/^Slow but Not That Slow/);
});

test('a name that’s too long is cut to what fits', async ({ visit, db }) => {
    const page = await visit(`/create?name=${'W'.repeat(60)}`, await addPlayer(db, 'New'));
    await toPage(page.getByRole('dialog'), 'Name your league');
    await expect(page.getByRole('dialog').getByLabel('League name')).toHaveValue('W'.repeat(28));
});

test('logged out, it asks for a login and remembers the name', async ({ visit }) => {
    const page = await visit('/create?name=Bite%20Club');
    await expect(page.getByRole('heading', { name: 'Log in to create your league' })).toBeVisible();
    await page.route('**/auth/v1/authorize**', (route) => route.fulfill({ contentType: 'text/html', body: 'Discord' }));
    await page.getByRole('button', { name: 'Log in with Discord' }).click();
    await page.waitForURL('**/auth/v1/authorize**');
    const saved = (await page.context().storageState()).origins.flatMap((o) => o.localStorage);
    expect(saved).toContainEqual({ name: 'gymcord_pending_create', value: 'Bite Club' });
});

test('the latest link wins over ones they never finished', async ({ visit }) => {
    const page = await visit('/create?name=Bite%20Club');
    await page.evaluate(() => {
        localStorage.setItem('gymcord_pending_join_code', 'OLD');
        localStorage.setItem('gymcord_pending_league', '1');
    });
    await page.route('**/auth/v1/authorize**', (route) => route.fulfill({ contentType: 'text/html', body: 'Discord' }));
    await page.getByRole('button', { name: 'Log in with Discord' }).click();
    await page.waitForURL('**/auth/v1/authorize**');
    const saved = (await page.context().storageState()).origins.flatMap((o) => o.localStorage).filter((x) => x.name.startsWith('gymcord_pending'));
    expect(saved).toEqual([{ name: 'gymcord_pending_create', value: 'Bite Club' }]);
});

test('a name left from before doesn’t replace the new one', async ({ visit, db }) => {
    const me = await addPlayer(db, 'Me');
    const page = await visit('/updates', me);
    await page.evaluate(() => localStorage.setItem('gymcord_pending_create', 'Old Name'));
    await page.goto('/fantasy/#/create?name=New%20Name');
    await toPage(page.getByRole('dialog'), 'Name your league');
    await expect(page.getByRole('dialog').getByLabel('League name')).toHaveValue('New Name');
    await expect(page).not.toHaveURL(/create/);
    await page.waitForTimeout(500);
    await toPage(page.getByRole('dialog'), 'Name your league');
    await expect(page.getByRole('dialog').getByLabel('League name')).toHaveValue('New Name');
});

test('after the login, the form opens once', async ({ visit, db }) => {
    const me = await addPlayer(db, 'Me');
    await addLeague(db, me, { name: 'First League' });
    const page = await visit('/updates', me);
    await page.evaluate(() => localStorage.setItem('gymcord_pending_create', 'Bite Club'));
    // Discord sends everyone back to the front page.
    await page.goto('/fantasy/');
    await toPage(page.getByRole('dialog'), 'Name your league');
    await expect(page.getByRole('dialog').getByLabel('League name')).toHaveValue('Bite Club');
    expect(await page.evaluate(() => localStorage.getItem('gymcord_pending_create'))).toBeNull();
});

test('someone outside the Discord server can’t open it', async ({ visit, db }) => {
    const page = await visit('/create', await addPlayer(db, 'Outsider', { member: false }));
    await expect(page.getByRole('heading', { name: 'Only Gymcord members can play' })).toBeVisible();
});
