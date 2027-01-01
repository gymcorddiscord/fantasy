import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LOGO_BOUNDS } from '../../frontend/src/lib/logoBounds';

const logos = new URL('../../frontend/public/logos/', import.meta.url);
const pngs = (dir: URL) => readdirSync(dir).filter((f) => f.endsWith('.png')).sort();

describe('school logos', () => {
    const outlined = new URL('outlined/', logos);

    // A logo without one would show as initials. To add it: python3 scripts/outline_logos.py
    it('each has a picture with the white outline', () => {
        expect(pngs(logos).length).toBeGreaterThan(80);
        expect(pngs(outlined)).toEqual(pngs(logos));
    });

    // To add it: python3 scripts/logo_bounds.py
    it('the size of each logo inside its picture is known', () => {
        expect(Object.keys(LOGO_BOUNDS).map((name) => `${name}.png`).sort()).toEqual(pngs(outlined));
    });

    it('the outlined pictures are all 140 by 140, which the shared team picture counts on', () => {
        for (const f of pngs(outlined)) {
            const png = readFileSync(new URL(f, outlined));
            expect([f, png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([f, 140, 140]);
        }
    });
});
