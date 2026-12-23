import { createRequire } from 'node:module';
import type { Page } from '@playwright/test';

/** The "Why Gymcord Fantasy?" page says the site is accessible. This checks it against WCAG 2.1 A and AA, as far as a program can. */
const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');

export async function problems(page: Page, where: string) {
    await page.waitForLoadState('networkidle');
    if (!(await page.evaluate(() => 'axe' in window))) await page.addScriptTag({ path: AXE });
    const found: string[] = [];
    for (const theme of ['dark', 'light']) {
        await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
        await page.waitForTimeout(300); // colors fade between themes
        found.push(
            ...(await page.evaluate(async () => {
                const { violations } = await (window as any).axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] });
                return violations.map((v: any) => `${v.id} (${v.nodes.length}): ${v.nodes[0].target}`);
            })).map((v: string) => `${where}, ${theme}: ${v}`)
        );
    }
    return found;
}
