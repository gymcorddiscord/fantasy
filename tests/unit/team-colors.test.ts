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
        expect(['white', 'gold', 'sky', 'tan'].map((t) => markOn(hex(t)))).toEqual(Array(4).fill('#14141f'));
        expect(['black', 'navy', 'maroon', 'blue'].map((t) => markOn(hex(t)))).toEqual(Array(4).fill('#f5f5fa'));
    });

    it('start as nine, always with the ones already picked', () => {
        const start = (...picked: string[]) => firstSwatches(picked.map(hex)).map((s) => s.token);
        expect(start()).toHaveLength(9);
        for (const picked of [['blue'], ['white', 'black'], ['tan', 'navy'], ['maroon', 'grape']]) {
            expect(start(...picked)).toHaveLength(9);
            expect(start(...picked)).toEqual(expect.arrayContaining(picked));
        }
    });

    it('turn the league icon black or white when the two are too close to tell apart', () => {
        expect(iconOn(hex('navy'), hex('black'))).toBe('#f5f5fa');
        expect(iconOn(hex('red'), hex('blue'))).toBe('#f5f5fa');
        expect(iconOn(hex('gold'), hex('yellow'))).toBe('#14141f');
        expect(iconOn(hex('navy'), hex('gold'))).toBe(hex('navy'));
        expect(iconOn(hex('red'), hex('black'))).toBe(hex('red'));
    });
});
