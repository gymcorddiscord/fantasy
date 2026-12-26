/**
 * Curated team-color swatch palette — shared by the Join League and Create
 * League "Team Identity" steps (single source of truth per
 * create-league-flow-spec.md). Deliberately avoids `--injury-long-term`
 * (#ef4444), which is reserved system-wide for long-term injury status.
 */
export interface TeamColorSwatch {
    token: string;
    hex: string;
    label: string;
}

/**
 * Five rows of five, by hue. The ones with a school in the comment use that
 * school's exact color. Many schools share nearly the same navy or red, so
 * each shade is here once, far enough from the others to tell apart.
 */
export const TEAM_COLOR_SWATCHES: TeamColorSwatch[] = [
    { token: 'maroon', hex: '#7a0019', label: 'Maroon' }, // Minnesota
    { token: 'red', hex: '#dc2626', label: 'Red' },
    { token: 'burnt-orange', hex: '#f26522', label: 'Burnt orange' }, // Auburn
    { token: 'orange', hex: '#fb923c', label: 'Orange' },
    { token: 'yellow', hex: '#fbbf24', label: 'Yellow' },

    { token: 'gold', hex: '#f5c542', label: 'Gold' },
    { token: 'tan', hex: '#b3a369', label: 'Tan' }, // UC Davis
    { token: 'brown', hex: '#442416', label: 'Brown' }, // Western Michigan
    { token: 'forest', hex: '#02563c', label: 'Forest' }, // Brockport
    { token: 'green', hex: '#249e6b', label: 'Green' },

    { token: 'lime', hex: '#78be3c', label: 'Lime' },
    { token: 'seafoam', hex: '#8fe0c0', label: 'Seafoam' },
    { token: 'sky', hex: '#67b1e2', label: 'Sky' }, // Long Island
    { token: 'blue', hex: '#3b82f6', label: 'Blue' },
    { token: 'ocean', hex: '#2774ae', label: 'Ocean' }, // UCLA

    { token: 'royal', hex: '#0033a0', label: 'Royal' }, // Boise State
    { token: 'navy', hex: '#011f5b', label: 'Navy' }, // Penn
    { token: 'purple', hex: '#8b5cf6', label: 'Purple' },
    { token: 'grape', hex: '#461d7c', label: 'Grape' }, // LSU
    { token: 'plum', hex: '#7b2158', label: 'Plum' },

    { token: 'deep-pink', hex: '#e0408a', label: 'Deep pink' },
    { token: 'light-pink', hex: '#f8c8dc', label: 'Light pink' },
    { token: 'grey', hex: '#8a8aa0', label: 'Grey' },
    { token: 'black', hex: '#14141f', label: 'Black' },
    { token: 'white', hex: '#f5f5fa', label: 'White' }
];

/** Shown before "More": one of each main color, leaving room for the button in two rows of five. */
const FIRST = ['red', 'orange', 'yellow', 'green', 'blue', 'navy', 'purple', 'black', 'white'];

/** The colors to show before "More". Ones already picked take the place of ones that aren't. */
export function firstSwatches(picked: string[]): TeamColorSwatch[] {
    const usual = FIRST.map((token) => TEAM_COLOR_SWATCHES.find((s) => s.token === token)!);
    const extra = TEAM_COLOR_SWATCHES.filter((s) => picked.includes(s.hex) && !usual.includes(s));
    const spare = usual.filter((s) => !picked.includes(s.hex)).slice(0, usual.length - picked.length);
    const shown = [...extra, ...usual.filter((s) => picked.includes(s.hex) || spare.includes(s))];
    return shown.slice(0, FIRST.length);
}

/** Red, green and blue as amounts of light, 0 to 1. */
function light(hex: string): number[] {
    return [1, 3, 5].map((i) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
}

/** WCAG relative luminance: 0 is black, 1 is white. */
function luminance(hex: string): number {
    const [r, g, b] = light(hex);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** How different two colors look, hue included (distance in OKLab). Yellow and gold: 0.02. Purple and gold: 0.4. */
function difference(a: string, b: string): number {
    const [p, q] = [a, b].map((hex) => {
        const [r, g, b] = light(hex);
        const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
        const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
        const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
        return [
            0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
        ];
    });
    return Math.hypot(...p.map((v, i) => v - q[i]));
}

/** Black or white, whichever shows up on this color. */
export function markOn(hex: string): string {
    return luminance(hex) > 0.3 ? '#14141f' : '#f5f5fa';
}

/**
 * The league icon's color: the one the member picked, on the other one they picked.
 * It turns black or white only when the icon would vanish: two dark colors with little between them,
 * like navy on black, two very light ones, like light pink on white, or two that are nearly the same, like yellow on gold.
 */
export function iconOn(color: string, background: string): string {
    const [dark, bright] = [luminance(color), luminance(background)].sort((a, b) => a - b);
    const apart = difference(color, background);
    const hidden = bright < 0.08 ? apart < 0.2 || (bright + 0.05) / (dark + 0.05) < 1.4 : apart < (dark > 0.6 ? 0.12 : 0.05);
    return hidden ? markOn(background) : color;
}
