import { readFileSync } from 'node:fs';

/** The newest version in the version history: the first entry of RELEASES. */
export function siteVersion(): string {
    const history = readFileSync(new URL('./src/lib/changelog.ts', import.meta.url), 'utf8');
    const newest = history.split('export const RELEASES')[1]?.match(/version: '(v[\d.]+)'/)?.[1];
    if (!newest) throw new Error('No version found in src/lib/changelog.ts');
    return newest;
}
