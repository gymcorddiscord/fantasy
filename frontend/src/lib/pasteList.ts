import type { Gymnast } from './api';
import { matchGymnastName, normalizeName } from './nameMatch';

export interface PastedName {
    pasted: string;
    /** Who it means. Null until someone picks from `candidates`, or for good if there are none. */
    gymnast: Gymnast | null;
    /** Close matches to choose from when the name fits more than one gymnast. */
    candidates: Gymnast[];
    /** The spelling was off, so the match is worth a look. */
    guessed: boolean;
}

// Other columns people copy along with the names: ranks, scores, events, headings.
const NOT_A_NAME = /^(#?\d+[.)]?|\d*\.\d+|vt|ub|bb|fx|aa|vault|bars|beam|floor|all[- ]around|names?|gymnasts?|schools?|teams?|first( name)?( last( name)?)?|last( name)?( first( name)?)?|rank|avg|average|scores?|events?|nqs)$/i;

/**
 * Rows copied from a spreadsheet, down to the columns with names. First and last names in columns of their own go together, "Last, First"
 * is turned around, and a column where nobody is a gymnast goes when another one clearly has them: schools go by names we don't know.
 */
function nameColumns(text: string, gymnasts: Gymnast[]): string {
    const known = new Set(gymnasts.map((g) => normalizeName(`${g.firstName} ${g.lastName}`)));
    const is = (name: string) => known.has(normalizeName(name));
    const rows = text.split('\n').map((line) =>
        line.split('\t').map((cell) => {
            const [last, first, ...more] = cell.split(',');
            return first && more.length === 0 && is(`${first} ${last}`) ? `${first.trim()} ${last.trim()}` : cell;
        })
    );
    const width = rows.reduce((n, r) => Math.max(n, r.length), 0);
    if (width === 1) return rows.map((r) => r[0]).join('\n');
    const filled = rows.filter((r) => r.some((c) => c.trim()));
    const most = (n: number) => n > 0 && n >= filled.length / 2;
    const found = Array.from({ length: width }, (_, i) => filled.filter((r) => is(r[i] ?? '')).length);
    if (found.every((n) => n === 0)) {
        for (let i = 0; i + 1 < width; i++) {
            const one = (r: string[]) => `${r[i] ?? ''} ${r[i + 1] ?? ''}`.trim();
            const other = (r: string[]) => `${r[i + 1] ?? ''} ${r[i] ?? ''}`.trim();
            const way = [one, other].find((join) => most(filled.filter((r) => is(join(r))).length));
            if (way) return filled.map(way).join('\n');
        }
    }
    const keep = found.some(most) ? found.map((n) => n > 0) : found.map(() => true);
    return rows.map((r) => r.filter((_, i) => keep[i]).join('\t')).join('\n');
}

/** Names from a pasted list or spreadsheet, in order, without ranks, bullets, schools or scores. */
export function namesFromPaste(text: string, gymnasts: Gymnast[]): string[] {
    const schools = new Set(gymnasts.flatMap((g) => [normalizeName(g.team.name), normalizeName(g.team.shortName)]));
    const seen = new Set<string>();
    return nameColumns(text.replace(/\r/g, ''), gymnasts)
        .split(/[\n\t,;]| [-–—] /)
        .map((part) =>
            part
                .replace(/\([^()]{0,80}\)/g, ' ')
                .replace(/^\s*(?:#?\d+\s*[.):-]?|[-–—*•])\s+/, '')
                .trim()
        )
        .filter((name) => {
            const key = normalizeName(name);
            if (!key || NOT_A_NAME.test(name) || schools.has(key) || seen.has(key)) return false;
            seen.add(key);
            return true;
        });
}

/** More than every gymnast with her school. A longer paste, or guessing at everything in it, would freeze the page. */
const MOST_TEXT = 150_000;
const MOST_GUESSES = 300;
const LONGEST_NAME = 60;

export function matchPaste(text: string, gymnasts: Gymnast[]): PastedName[] {
    let guesses = 0;
    const byName = new Map<string, Gymnast[]>();
    for (const g of gymnasts) {
        const key = normalizeName(`${g.firstName} ${g.lastName}`);
        byName.set(key, [...(byName.get(key) ?? []), g]);
    }
    return namesFromPaste(text.slice(0, MOST_TEXT), gymnasts).map((pasted) => {
        const same = byName.get(normalizeName(pasted)) ?? [];
        if (same.length === 1) return { pasted, gymnast: same[0], candidates: [], guessed: false };
        if (same.length > 1) return { pasted, gymnast: null, candidates: same, guessed: false };
        if (pasted.length > LONGEST_NAME || ++guesses > MOST_GUESSES) return { pasted: pasted.slice(0, LONGEST_NAME), gymnast: null, candidates: [], guessed: false };
        const close = matchGymnastName(pasted, gymnasts);
        if (close.state === 'matched') return { pasted, gymnast: close.gymnast, candidates: [], guessed: true };
        return { pasted, gymnast: null, candidates: close.state === 'ambiguous' ? close.candidates : [], guessed: false };
    });
}
