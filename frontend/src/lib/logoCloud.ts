import type { NcaaTeam } from './api';

export interface LogoSpot {
    team: NcaaTeam;
    /** From the left of the cloud's width, to the logo's left edge. */
    x: number;
    y: number;
    size: number;
}

/** Logos sized by picks and packed around the middle, the most drafted first. `big` scales it up for a picture. */
export function logoCloud(schools: { team: NcaaTeam; n: number }[], width: number, big = 1): { spots: LogoSpot[]; height: number } {
    if (!width || schools.length === 0) return { spots: [], height: 0 };
    const wide = width > 560;
    const most = schools[0].n;
    const placed: { x: number; y: number; size: number; team: NcaaTeam }[] = [];
    for (const { team, n } of schools) {
        const size = (wide ? 124 * big : 92) * (n === most ? 1 : 0.3 + 0.48 * (n / most));
        // Along a spiral from the middle, to the first place it fits.
        for (let t = 0; t < 900; t += 0.07) {
            const x = Math.cos(t) * t * (wide ? 5.6 * big : 2.3);
            const y = Math.sin(t) * t * (wide ? 2.1 * (big > 1 ? 1.1 : 1) : 2.1);
            if (Math.abs(x) + size / 2 > width / 2) continue;
            if (placed.every((p) => Math.hypot(p.x - x, p.y - y) > (p.size + size) / 2 + (wide ? 4 : 1))) {
                placed.push({ x, y, size, team });
                break;
            }
        }
    }
    const top = Math.min(...placed.map((p) => p.y - p.size / 2));
    const bottom = Math.max(...placed.map((p) => p.y + p.size / 2));
    return { spots: placed.map((p) => ({ team: p.team, size: p.size, x: width / 2 + p.x - p.size / 2, y: p.y - p.size / 2 - top })), height: bottom - top };
}
