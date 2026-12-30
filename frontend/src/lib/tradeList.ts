import type { Gymnast } from './api';
import { PoolLimit, schoolmate } from './draftPool';
import type { WaiverClaim } from './trades';

/**
 * A trade list: the waiver wire trades a player lines up during the week. In the database each trade is a
 * waiver claim, and it stays that way; only the words on the site are different.
 */

/** A safety stop, not a rule of the game: the database takes no more waiting trades than this per team (validate_waiver_claim). */
export const LIST_LIMIT = 100;

/** One trade: who comes in, and who goes. Null for an open roster spot. */
export interface Pairing {
    add: Gymnast;
    drop: Gymnast | null;
    key: string;
}

export const pairKey = (addId: number, dropId: number | null) => `${addId}-${dropId ?? 0}`;

/** In a league with one gymnast per school, someone from a school you already have can only replace that teammate. */
const fits = (add: Gymnast, drop: Gymnast | null, limit: PoolLimit, team: Gymnast[]) => {
    const mate = schoolmate(limit, add, team);
    return !mate || mate.id === drop?.id;
};

/**
 * Every trade that could happen: everyone wanted for the first gymnast to go, then for the next one.
 * `allowed` is for the league's other rules, like theme rounds. `known` counts the ones already on the saved list, which are left out.
 */
export function pairings(adds: Gymnast[], drops: (Gymnast | null)[], limit: PoolLimit, team: Gymnast[], saved: ReadonlySet<string> = new Set(), allowed: (add: Gymnast, drop: Gymnast | null) => boolean = () => true): { pairs: Pairing[]; known: number } {
    const all = drops.flatMap((drop) => adds.filter((add) => fits(add, drop, limit, team) && allowed(add, drop)).map((add) => ({ add, drop, key: pairKey(add.id, drop?.id ?? null) })));
    const pairs = all.filter((p) => !saved.has(p.key));
    return { pairs, known: all.length - pairs.length };
}

/** Pairings in the player's own order. New ones go last, in the order they were made. */
export function inOrder(pairs: Pairing[], order: string[]): Pairing[] {
    const place = new Map(order.map((key, i) => [key, i]));
    return [...pairs].sort((a, b) => (place.get(a.key) ?? order.length) - (place.get(b.key) ?? order.length));
}

export interface Result {
    id: number;
    status: WaiverClaim['status'];
    add: Gymnast;
    /** Only when it says something: the one who left, or the only one who would have. */
    drop: Gymnast | null;
    note: string | null;
    updatedAt: string;
    /** The alias it was for. */
    aliasId?: number;
}

const RANK: Record<string, number> = { won: 0, lost: 1, invalid: 2 };

/**
 * One line for each gymnast you wanted, each time waivers ran. A list has her once for every possible drop,
 * and most of those can't happen once one of them has.
 */
export function results(claims: WaiverClaim[]): Result[] {
    const groups = new Map<string, WaiverClaim[]>();
    for (const c of claims) {
        const key = `${c.runId}-${c.aliasId ? -c.aliasId : c.add.id}`;
        groups.set(key, [...(groups.get(key) ?? []), c]);
    }
    return [...groups.values()].map((group) => {
        const best = [...group].sort((a, b) => RANK[a.status] - RANK[b.status] || a.rank - b.rank)[0];
        return {
            id: best.id,
            status: best.status,
            add: best.add,
            drop: best.status === 'won' || group.length === 1 ? best.drop : null,
            note: resultWords(best.resultNote),
            updatedAt: best.updatedAt,
            aliasId: best.aliasId
        };
    });
}

/** The database's reasons, in the site's words. */
const RESULT_WORDS: [RegExp, string][] = [
    [/^You already got this gymnast with another claim$/, 'You already got her in another trade'],
    [/^Claimed by (.+)$/, 'She went to $1'],
    [/^Roster was full and the claim had no drop$/, 'Your roster was full'],
    [/^That drop was used by a claim that won$/, 'You already dropped that gymnast in another trade'],
    // From the injury draft.
    [/^.+ was swapped out in the injury draft, so .+$/, 'You swapped her out in the injury draft'],
    [/^The gymnast you meant to drop already left your roster$/, 'She already left your roster']
];

export function resultWords(note: string | null): string | null {
    for (const [pattern, words] of RESULT_WORDS) if (note && pattern.test(note)) return note.replace(pattern, words);
    return note;
}
