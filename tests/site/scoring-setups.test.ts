import { addPlayer } from '../lib/world.mjs';
import { expect, fitsAcross, test } from './fixtures';

test.use({ moment: 'preseason' });

const SHOTS = process.env.SHOTS;

test('a host picks a scoring setup or sets their own numbers', async ({ visit, db }, info) => {
    const host = await addPlayer(db, 'Host');
    const page = await visit('/join', host);
    const shot = (name: string) => SHOTS && page.screenshot({ path: `${SHOTS}/${info.project.name}-${name}.png` });
    await page.getByRole('button', { name: 'Start a league' }).click();
    const wizard = page.getByRole('dialog');
    await wizard.getByLabel('League name').fill('Quiet Corner');
    await wizard.getByRole('checkbox', { name: /playing in this league too/ }).uncheck();
    const next = wizard.getByRole('button', { name: /^Next/ });
    await next.click();
    await next.click();

    const setups = wizard.locator('.preset-btn');
    await expect(setups).toHaveText([
        'Standard20 gymnasts per team. Put up 10 on each event, best 5 count.',
        'Calm20 gymnasts per team. Put up 12 on each event, best 5 count.',
        'Florida20 gymnasts per team. Put up 15 on each event, best 5 count.'
    ]);
    await expect(setups.first()).toHaveAttribute('aria-pressed', 'true');
    await fitsAcross(page);
    await shot('setups');

    // The numbers follow the setup, and changing one lets go of it.
    await setups.nth(2).click();
    await wizard.getByText('Set your own numbers').click();
    await expect(wizard.getByRole('textbox', { name: 'Gymnasts per team' })).toHaveValue('20');
    await expect(wizard.getByRole('textbox', { name: 'Up', exact: true })).toHaveValue('15');
    await expect(wizard.getByRole('textbox', { name: 'Count', exact: true })).toHaveValue('5');
    await wizard.getByRole('button', { name: 'Fewer: Up' }).click();
    await expect(wizard.locator('.preset-btn[aria-pressed="true"]')).toHaveCount(0);
    await shot('own-numbers');
    // Open, the boxes show the numbers. Folded, one line does.
    const line = wizard.getByText('20 gymnasts, 14 up, 5 count');
    await expect(line).toBeHidden();
    await wizard.getByText('Set your own numbers').click();
    await expect(line).toBeVisible();
    await shot('own-numbers-folded');
    await wizard.getByText('Set your own numbers').click();
    // Back to a setup's numbers picks that setup again.
    await wizard.getByRole('button', { name: 'More: Up' }).click();
    await expect(setups.nth(2)).toHaveAttribute('aria-pressed', 'true');
    await setups.nth(1).click();

    await next.click();
    await wizard.getByRole('button', { name: /^We draft ourselves/ }).click();
    await next.click();
    await wizard.getByRole('button', { name: /^Create/ }).click();
    await expect(page.getByText('20 gymnasts, 12 up, 5 count')).toBeVisible();
});
