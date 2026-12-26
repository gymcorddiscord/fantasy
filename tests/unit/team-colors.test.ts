import { describe, expect, it } from 'vitest';
import { firstSwatches, iconOn, markOn, TEAM_COLOR_SWATCHES } from '../../frontend/src/lib/teamColors';

const hex = (token: string) => TEAM_COLOR_SWATCHES.find((s) => s.token === token)!.hex;

describe('team colors', () => {
    it('are all different, in a form the database accepts', () => {
        for (const key of ['token', 'hex', 'label'] as const) {
            expect(new Set(TEAM_COLOR_SWATCHES.map((s) => s[key])).size).toBe(TEAM_COLOR_SWATCHES.length);
        }
        for (const s of TEAM_COLOR_SWATCHES) expect(s.hex).toMatch(/^#[0-9a-f]{6}$/);
    });

    it('keep the first ten, so teams that picked them still see their choice', () => {
        const first = ['#dc2626', '#fb923c', '#fbbf24', '#249e6b', '#3b82f6', '#8b5cf6', '#f5c542', '#8a8aa0', '#14141f', '#f5f5fa'];
        expect(TEAM_COLOR_SWATCHES.map((s) => s.hex)).toEqual(expect.arrayContaining(first));
    });

    it('show a dark check on light colors and a light one on dark colors', () => {
        expect(['white', 'gold', 'sky', 'tan', 'light-pink', 'seafoam', 'lime'].map((t) => markOn(hex(t)))).toEqual(Array(7).fill('#14141f'));
        expect(['black', 'navy', 'maroon', 'blue', 'plum', 'deep-pink'].map((t) => markOn(hex(t)))).toEqual(Array(6).fill('#f5f5fa'));
    });

    it('start as nine, always with the ones already picked', () => {
        const start = (...picked: string[]) => firstSwatches(picked.map(hex)).map((s) => s.token);
        expect(start()).toHaveLength(9);
        for (const picked of [['blue'], ['white', 'black'], ['tan', 'navy'], ['maroon', 'grape']]) {
            expect(start(...picked)).toHaveLength(9);
            expect(start(...picked)).toEqual(expect.arrayContaining(picked));
        }
    });

    it('stay as picked on the league icon, unless the icon would vanish', () => {
        for (const [a, b] of [['tan', 'purple'], ['gold', 'purple'], ['yellow', 'purple'], ['red', 'blue'], ['red', 'green'], ['navy', 'gold'], ['red', 'black']]) {
            expect(iconOn(hex(a), hex(b))).toBe(hex(a));
            expect(iconOn(hex(b), hex(a))).toBe(hex(b));
        }
        expect(iconOn(hex('navy'), hex('black'))).toBe('#f5f5fa');
        expect(iconOn(hex('gold'), hex('yellow'))).toBe('#14141f');
        expect(iconOn(hex('light-pink'), hex('white'))).toBe('#14141f');
        expect(iconOn(hex('light-pink'), hex('navy'))).toBe(hex('light-pink'));
        // Every pair where the icon changes color, both ways round.
        const names = TEAM_COLOR_SWATCHES.map((s) => s.token);
        const changed = (a: string, b: string) => iconOn(hex(a), hex(b)) !== hex(a);
        const pairs = names.flatMap((a, i) => names.slice(i + 1).filter((b) => changed(a, b) || changed(b, a)).map((b) => `${a} ${b}`));
        expect(pairs).toEqual([
            'maroon brown', 'maroon forest', 'maroon royal', 'maroon navy', 'maroon grape', 'maroon plum', 'yellow gold',
            'brown forest', 'brown royal', 'brown navy', 'brown grape', 'brown plum', 'brown black', 'forest royal', 'forest grape', 'forest plum',
            'royal navy', 'royal grape', 'royal plum', 'navy grape', 'navy black', 'grape plum', 'grape black', 'light-pink white'
        ]);
    });
});
