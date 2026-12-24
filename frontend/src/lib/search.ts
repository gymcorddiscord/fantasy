/**
 * One set of search rules for every search box on the site: exact matches
 * first, then names and schools that start with the search, then ones where a
 * later word starts with it, then anything that merely contains it. A name
 * beats a school at the same level, so "green" finds Ava Green, then
 * Greenville's gymnasts, then Bowling Green's.
 */
interface School {
    slug: string;
    name: string;
    shortName: string;
}

interface Searchable {
    firstName: string;
    lastName: string;
    team: School;
}

/** Other names people type for a school, beyond its own. */
const ALSO_KNOWN_AS: Record<string, string[]> = {
    byu: ['Brigham Young'],
    'long-island': ['Long Island University'],
    lsu: ['Louisiana State'],
    missouri: ['Mizzou'],
    'nc-state': ['North Carolina State'],
    penn: ['Pennsylvania'],
    scsu: ['Southern Connecticut State'],
    semo: ['Southeast Missouri State'],
    'uw-eau-claire': ['Wisconsin Eau Claire'],
    'uw-la-crosse': ['Wisconsin La Crosse'],
    'uw-oshkosh': ['Wisconsin Oshkosh'],
    'uw-stout': ['Wisconsin Stout'],
    'uw-whitewater': ['Wisconsin Whitewater']
};

/** Initials count only when typed in full, so "u" doesn't bring up Georgia (UGA). Some belong to two schools. */
const INITIALS: Record<string, string[]> = {
    'air-force': ['usafa'],
    alaska: ['uaa'],
    'arizona-state': ['asu'],
    'ball-state': ['bsu'],
    'boise-state': ['bsu'],
    'bowling-green': ['bgsu'],
    california: ['cal'],
    'central-michigan': ['cmu'],
    'eastern-michigan': ['emu'],
    'george-washington': ['gw', 'gwu'],
    georgia: ['uga'],
    illinois: ['uiuc'],
    'illinois-state': ['isu'],
    'kent-state': ['ksu'],
    kentucky: ['uk'],
    'long-island': ['liu'],
    maryland: ['umd'],
    'michigan-state': ['msu'],
    'nc-state': ['ncsu'],
    'new-hampshire': ['unh'],
    'north-carolina': ['unc'],
    'northern-illinois': ['niu'],
    'ohio-state': ['osu'],
    oklahoma: ['ou'],
    'oregon-state': ['osu'],
    'penn-state': ['psu'],
    'rhode-island-college': ['ric'],
    'san-jose-state': ['sjsu'],
    'southern-utah': ['suu'],
    'texas-woman-s': ['twu'],
    'uc-davis': ['ucd'],
    'utah-state': ['usu'],
    'uw-eau-claire': ['uwec'],
    'uw-la-crosse': ['uwl'],
    'uw-oshkosh': ['uwo'],
    'uw-whitewater': ['uww'],
    'west-chester': ['wcu'],
    'west-virginia': ['wvu'],
    'western-michigan': ['wmu'],
    'winona-state': ['wsu']
};

/** 0 = no match; higher is better. */
export function searchScore(g: Searchable, query: string): number {
    const q = normalize(query);
    if (!q) return 1;
    const first = norm(g.firstName);
    const last = norm(g.lastName);
    const full = `${first} ${last}`;
    if (full === q || `${last} ${first}` === q) return 100;
    if (last === q || first === q) return 95;
    const school = schoolMatch(g.team, q);
    if (school === EXACT) return 90;
    if (full.startsWith(q)) return 80;
    if (last.startsWith(q)) return 75;
    if (school === STARTS) return 70;
    if (hasWordStarting(full, q)) return 60;
    if (school === WORD_STARTS) return 55;
    // Every typed word starts a word in the name or school, in any order ("chio kailin", "smith utah").
    const words = q.split(' ');
    const everything = [full, ...schoolNames(g.team), ...(INITIALS[g.team.slug] ?? [])].join(' ');
    if (words.length > 1 && words.every((w) => hasWordStarting(everything, w))) return 50;
    // Typed without the space or hyphen ("diazlong", "pennstate").
    const run = unspaced(q);
    if ([full, last, ...schoolNames(g.team)].some((n) => unspaced(n).startsWith(run))) return 40;
    if (full.includes(q)) return 30;
    if (school === CONTAINS) return 20;
    if (words.length > 1 && words.every((w) => full.includes(w))) return 10;
    return 0;
}

/** People who are already gone, best match first. `ahead` when one of them fits the search better than everyone still free does. */
export function searchGone<T extends Searchable>(gone: T[], free: T[], query: string): { found: T[]; ahead: boolean } {
    if (!normalize(query)) return { found: [], ahead: false };
    const found = rankBySearch(gone, query);
    const best = Math.max(0, ...free.map((g) => searchScore(g, query)));
    return { found, ahead: found.length > 0 && searchScore(found[0], query) > best };
}

/** Whether what's typed is a school's name, or the start of one, rather than a person's. */
export function isSchoolSearch(items: Searchable[], query: string): boolean {
    const q = normalize(query);
    if (!q || items.length === 0) return false;
    const best = rankBySearch(items, query)[0];
    return best !== undefined && schoolMatch(best.team, q) >= STARTS && searchScore({ ...best, firstName: '', lastName: '' }, query) >= searchScore(best, query);
}

/** Matches only, best first. Equal matches keep the order they came in. */
export function rankBySearch<T extends Searchable>(items: T[], query: string): T[] {
    return rank(items, query, searchScore);
}

/** The same, for a list of schools. */
export function rankSchools<T extends School>(schools: T[], query: string): T[] {
    return rank(schools, query, (s) => schoolMatch(s, normalize(query)));
}

function rank<T>(items: T[], query: string, score: (item: T, query: string) => number): T[] {
    if (!normalize(query)) return items;
    return items
        .map((item) => ({ item, s: score(item, query) }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s)
        .map((x) => x.item);
}

const EXACT = 4;
const STARTS = 3;
const WORD_STARTS = 2;
const CONTAINS = 1;

function schoolMatch(school: School, q: string): number {
    if (INITIALS[school.slug]?.includes(q)) return EXACT;
    return Math.max(
        ...schoolNames(school).map((n) => (n === q ? EXACT : n.startsWith(q) ? STARTS : hasWordStarting(n, q) ? WORD_STARTS : n.includes(q) ? CONTAINS : 0))
    );
}

function schoolNames(school: School): string[] {
    return [school.name, school.shortName, ...(ALSO_KNOWN_AS[school.slug] ?? [])].map(norm);
}

function unspaced(text: string) {
    return text.replace(/ /g, '');
}

function hasWordStarting(text: string, q: string) {
    return ` ${text}`.includes(` ${q}`);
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

/** Ignores case, accents and punctuation: "obrien" finds O'Brien, "texas womans" finds Texas Woman's. */
export function normalize(s: string) {
    return s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/['\u2018\u2019.]/g, '')
        .replace(/&/g, ' and ')
        .replace(/[^a-z0-9 ]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}
