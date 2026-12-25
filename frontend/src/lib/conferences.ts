/** The ones people pick most. They come first in every list of conferences, in this order. */
const FIRST = ['SEC', 'Big Ten', 'Big 12', 'ACC'];
const place = (c: string) => (FIRST.includes(c) ? FIRST.indexOf(c) : FIRST.length);

/** The order for every list of conferences: the most picked, then A to Z. */
export const byConference = (a: string, b: string) => place(a) - place(b) || a.localeCompare(b);

/** The conference that a line goes above, between the most picked and the rest. None when only one of those is there. */
export function lineAbove(sorted: string[]): string | null {
    const i = sorted.findIndex((c) => !FIRST.includes(c));
    return i > 0 ? sorted[i] : null;
}
