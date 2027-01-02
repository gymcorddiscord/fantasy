import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const names = (text: string) => [...text.matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]).sort();

describe('league icons', () => {
    const allowed = names(read('db/migrations/20270513_theme_league_icons.sql').split('check (league_icon in (')[1]);
    const icons = read('frontend/src/lib/leagueIcons.tsx');
    const offered = [...icons.matchAll(/value: '([a-z0-9-]+)'/g)].map((m) => m[1]);

    it('can all be saved, and none is offered twice', () => {
        expect(offered.length).toBeGreaterThan(30);
        expect(new Set(offered).size).toBe(offered.length);
        expect(allowed).toEqual(expect.arrayContaining(offered));
    });

    it('the site’s list matches the database’s', () => {
        expect(names(read('frontend/src/lib/api.ts').split('export type LeagueIcon =')[1].split(';')[0])).toEqual(allowed);
    });
});
