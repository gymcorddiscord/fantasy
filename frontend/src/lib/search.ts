/**
 * How well a gymnast matches a search, for ordering results best first:
 * exact full name, then names that start with the search, then a word in the
 * name, then the school, then anything that merely contains it. 0 = no match.
 */
export function searchScore(
    g: { firstName: string; lastName: string; team: { name: string; shortName: string } },
    query: string
): number {
    const q = normalize(query);
    if (!q) return 1;
    const first = norm(g.firstName);
    const last = norm(g.lastName);
    const full = `${first} ${last}`;
    const school = norm(g.team.name);
    const short = norm(g.team.shortName);
    if (full === q) return 100;
    if (first === q || last === q) return 90;
    if (full.startsWith(q)) return 80;
    if (last.startsWith(q)) return 75;
    if (first.startsWith(q)) return 70;
    if (short === q || school === q) return 60;
    if (full.split(' ').some((w) => w.startsWith(q))) return 50;
    // Every typed word found somewhere in the name, in any order ("chio kailin").
    const words = q.split(' ');
    if (words.length > 1 && words.every((w) => full.includes(w))) return 45;
    if (short.startsWith(q) || school.startsWith(q)) return 40;
    if (full.includes(q)) return 30;
    if (short.includes(q) || school.includes(q)) return 20;
    return 0;
}

// The same names are matched again on every keystroke, so remember them.
const normalized = new Map<string, string>();

function norm(s: string): string {
    let n = normalized.get(s);
    if (n === undefined) {
        n = normalize(s);
        normalized.set(s, n);
    }
    return n;
}

function normalize(s: string) {
    return s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9 ]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/** True when the match came from the gymnast's name (not just her school). */
export function isNameMatch(score: number) {
    return score >= 30 && score !== 60 && score !== 40;
}

/**
 * Orders items best match first. If any gymnast's name matches, school-only
 * matches are left out, so "Mary" finds Marys, not the whole Maryland roster.
 */
export function rankBySearch<T extends Parameters<typeof searchScore>[0]>(items: T[], query: string, tieBreak: (a: T, b: T) => number): T[] {
    if (!query.trim()) return [...items].sort(tieBreak);
    const scored = items.map((g) => ({ g, s: searchScore(g, query) })).filter((x) => x.s > 0);
    const anyName = scored.some((x) => isNameMatch(x.s));
    return scored
        .filter((x) => !anyName || isNameMatch(x.s))
        .sort((a, b) => b.s - a.s || tieBreak(a.g, b.g))
        .map((x) => x.g);
}
