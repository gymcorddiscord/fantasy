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
 * Four rows of five, by hue. The ones with a school in the comment use that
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

    { token: 'sky', hex: '#67b1e2', label: 'Sky' }, // Long Island
    { token: 'blue', hex: '#3b82f6', label: 'Blue' },
    { token: 'ocean', hex: '#2774ae', label: 'Ocean' }, // UCLA
    { token: 'royal', hex: '#0033a0', label: 'Royal' }, // Boise State
    { token: 'navy', hex: '#011f5b', label: 'Navy' }, // Penn

    { token: 'purple', hex: '#8b5cf6', label: 'Purple' },
    { token: 'grape', hex: '#461d7c', label: 'Grape' }, // LSU
    { token: 'grey', hex: '#8a8aa0', label: 'Grey' },
    { token: 'black', hex: '#14141f', label: 'Black' },
    { token: 'white', hex: '#f5f5fa', label: 'White' }
];

/** WCAG relative luminance: 0 is black, 1 is white. */
function luminance(hex: string): number {
    const [r, g, b] = [1, 3, 5].map((i) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Black or white, whichever shows up on this color. */
export function markOn(hex: string): string {
    return luminance(hex) > 0.3 ? '#14141f' : '#f5f5fa';
}

/** The league icon's color. Two dark colors, like navy on black, would hide the icon, so it turns white. */
export function iconOn(color: string, background: string): string {
    return luminance(color) < 0.1 && luminance(background) < 0.1 ? '#f5f5fa' : color;
}
