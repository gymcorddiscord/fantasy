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
const NOT_A_NAME = /^(#?\d+[.)]?|\d*\.\d+|vt|ub|bb|fx|aa|vault|bars|beam|floor|all[- ]around|names?|gymnasts?|schools?|teams?|rank|avg|average|scores?|events?|nqs)$/i;

/** Names from a pasted list or spreadsheet, in order, without ranks, bullets, schools or scores. */
export function namesFromPaste(text: string, gymnasts: Gymnast[]): string[] {
    const schools = new Set(gymnasts.flatMap((g) => [normalizeName(g.team.name), normalizeName(g.team.shortName)]));
    const seen = new Set<string>();
    return text
        .split(/[\n\t,;]| [-–—] /)
        .map((part) =>
            part
                .replace(/\([^)]*\)/g, ' ')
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

export function matchPaste(text: string, gymnasts: Gymnast[]): PastedName[] {
    const byName = new Map<string, Gymnast[]>();
    for (const g of gymnasts) {
        const key = normalizeName(`${g.firstName} ${g.lastName}`);
        byName.set(key, [...(byName.get(key) ?? []), g]);
    }
    return namesFromPaste(text, gymnasts).map((pasted) => {
        const same = byName.get(normalizeName(pasted)) ?? [];
        if (same.length === 1) return { pasted, gymnast: same[0], candidates: [], guessed: false };
        if (same.length > 1) return { pasted, gymnast: null, candidates: same, guessed: false };
        const close = matchGymnastName(pasted, gymnasts);
        if (close.state === 'matched') return { pasted, gymnast: close.gymnast, candidates: [], guessed: true };
        return { pasted, gymnast: null, candidates: close.state === 'ambiguous' ? close.candidates : [], guessed: false };
    });
}
