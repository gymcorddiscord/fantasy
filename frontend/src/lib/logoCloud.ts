import type { NcaaTeam } from './api';
import { LOGO_BOUNDS } from './logoBounds';

export interface LogoSpot {
    team: NcaaTeam;
    /** From the left of the cloud's width, to the left edge of the logo's square picture. */
    x: number;
    y: number;
    size: number;
    /** The part of that square with the logo in it. */
    seen: { x: number; y: number; w: number; h: number };
}

const shapeOf = (team: NcaaTeam) => (LOGO_BOUNDS[team.logoUrl?.match(/([^/]+)\.png$/)?.[1] ?? ''] ?? [0, 0, 100, 100, 75]).map((v) => v / 100);

/** How fast logos get smaller with fewer picks. */
const STEEP = 1.9;
/** The most drafted school stands out: everyone after it is this much smaller on top of that. */
const SECOND = 0.68;

/**
 * Logos sized by picks and packed around the middle, the most drafted first. Sizes go by the logo people see,
 * not by its square picture, so equal picks look equally big. `big` scales it up for a picture to share.
 */
export function logoCloud(schools: { team: NcaaTeam; n: number }[], width: number, big = 1, scale = 1): { spots: LogoSpot[]; height: number } {
    if (!width || schools.length === 0) return { spots: [], height: 0 };
    const wide = width > 560;
    const most = schools[0].n;
    const share = (n: number) => (n === most ? 1 : SECOND * (n / most) ** STEEP);
    const largest = (wide ? 160 : 108) * big * scale;
    // The picture to share is mostly seen on phones, at a third of its size.
    const smallest = big > 1 ? 66 : 25;
    const gap = (wide ? 22 : 15) * big;
    const placed: { team: NcaaTeam; x: number; y: number; w: number; h: number; size: number; left: number; top: number }[] = [];
    // The rest goes around all of the biggest ones, not only around the first.
    const leaders = schools.filter((x) => x.n === most).length;
    let middle = { x: 0, y: 0 };
    for (const { team, n } of schools) {
        if (placed.length === leaders) {
            const between = (low: number[], high: number[]) => (Math.min(...low) + Math.max(...high)) / 2;
            middle = { x: between(placed.map((p) => p.x - p.w / 2), placed.map((p) => p.x + p.w / 2)), y: between(placed.map((p) => p.y - p.h / 2), placed.map((p) => p.y + p.h / 2)) };
        }
        const [left, top, sw, sh, full] = shapeOf(team);
        // A solid logo looks bigger than a thin one in the same box. Three quarters full is about average.
        const area = sw * sh * Math.sqrt(full / 0.75);
        const size = Math.min(Math.max(largest * share(n), smallest) / Math.sqrt(area), (width * 0.46) / sw);
        const [w, h] = [sw * size, sh * size];
        // Along a spiral from the middle, to the first place it fits.
        for (let t = 0; ; t += 0.05) {
            const x = middle.x + Math.cos(t) * t * (wide ? 1.9 : 0.85);
            const y = middle.y + Math.sin(t) * t * (wide ? 0.8 : 0.85);
            // Its square stays inside too, so nothing invisible sticks out under a scroll bar.
            const edge = x - w / 2 - left * size;
            if (Math.min(edge, x - w / 2) < -width / 2 || Math.max(edge + size, x + w / 2) > width / 2) continue;
            if (placed.every((p) => Math.abs(p.x - x) >= (p.w + w) / 2 + gap || Math.abs(p.y - y) >= (p.h + h) / 2 + gap)) {
                placed.push({ team, x, y, w, h, size, left, top });
                break;
            }
        }
    }
    const up = Math.min(...placed.map((p) => p.y - p.h / 2));
    const down = Math.max(...placed.map((p) => p.y + p.h / 2));
    // Many schools tied on top: all of them a bit smaller, so the cloud doesn't push the page down.
    if (down - up > (wide ? 400 : 350) * big && scale > 0.35) return logoCloud(schools, width, big, scale * 0.94);
    const edges = placed.map((p) => p.x - p.w / 2 - p.left * p.size);
    const center = (Math.min(...edges) + Math.max(...placed.map((p, i) => edges[i] + p.size))) / 2;
    return {
        height: down - up,
        spots: placed.map((p) => {
            const seen = { x: width / 2 + p.x - center - p.w / 2, y: p.y - p.h / 2 - up, w: p.w, h: p.h };
            return { team: p.team, size: p.size, x: seen.x - p.left * p.size, y: seen.y - p.top * p.size, seen };
        })
    };
}
