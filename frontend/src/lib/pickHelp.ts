import { AVERAGES_SEASON, type Gymnast } from './api';
import { EVENTS, EVENT_SHORT, type Event } from './lineups';
import { POTENTIAL_SCORES, teamPotential, type EventScores, type PotentialScore } from './potential';

/** What drafting someone on your list would do for your team. */
export interface PickHelp {
    /** How much your scoring potential goes up. Null when she has nothing to work it out from. */
    adds: number | null;
    /** The events she'd fill, or why there's no number. */
    note: string;
}

const KEY = 'gymcord-draft-adds';

/** Off until someone finds the sparkle. When the browser blocks storage it still works, it just isn't remembered. */
export function helpWanted(): boolean {
    try {
        return localStorage.getItem(KEY) === 'on';
    } catch {
        return false;
    }
}
export function saveHelpWanted(on: boolean) {
    try {
        if (on) localStorage.setItem(KEY, 'on');
        else localStorage.removeItem(KEY);
    } catch {
        // Not remembered.
    }
}

/** For gymnasts you could draft, a score only counts from someone likely to be in her school's lineup: this many scores last season, */
export const LEAST_SCORES = 5;
/** and one of this many best averages at her school. */
export const TOP_AT_SCHOOL = 5;

const key = (g: Gymnast, e: Event) => `${g.id}:${e}`;

/**
 * Who could score for a team on each event, as `id:event`. `regular` is who had enough scores there last season.
 * `everyone` is every gymnast, not only a league's draft pool, so a school's top five is the real one.
 * Someone with only a few scores, or out for the season, doesn't take up a place.
 */
export function contributors(everyone: Gymnast[], regular: ReadonlySet<string>): Set<string> {
    const found = new Set<string>();
    for (const e of EVENTS) {
        const schools = new Map<number, Gymnast[]>();
        for (const g of everyone) {
            if (g.injuryStatus === 'long_term' || g.eventAverages[e] == null || !regular.has(key(g, e))) continue;
            schools.set(g.team.id, [...(schools.get(g.team.id) ?? []), g]);
        }
        for (const all of schools.values()) {
            const averages = all.map((g) => g.eventAverages[e]!).sort((a, b) => b - a);
            // Gymnasts level with the fifth count too.
            const last = averages[Math.min(TOP_AT_SCHOOL, averages.length) - 1];
            for (const g of all) if (g.eventAverages[e]! >= last) found.add(key(g, e));
        }
    }
    return found;
}

const names = (events: typeof EVENTS) => (events.length === EVENTS.length ? `all ${EVENTS.length}` : events.map((e) => EVENT_SHORT[e]).join(' '));

/**
 * What each gymnast on your list would add. Everyone already on your team counts, except
 * anyone out long term, so an event your team has enough scores for is never said to need filling. `canScore` is only about who you could still draft.
 */
export function pickHelp(list: Gymnast[], team: Gymnast[], { countScore, by, scores: allScores, level10, canScore }: { countScore: number; by: PotentialScore; scores: EventScores; /** A freshman's Level 10 all-around high. */ level10: (id: number) => number | null; /** From contributors(). Null counts everyone, for freshmen going by their Level 10 scores. */ canScore: ReadonlySet<string> | null }): Map<number, PickHelp> {
    const drafted = new Set(team.map((g) => g.id));
    const scores: EventScores = (g) => {
        const hers = allScores(g);
        // A teammate without the scores picked, like an NQS, goes by her average. She still fills her place.
        if (drafted.has(g.id)) return Object.fromEntries(EVENTS.map((e) => [e, hers[e] === undefined ? undefined : hers[e] ?? g.eventAverages[e]])) as typeof hers;
        return canScore ? (Object.fromEntries(EVENTS.map((e) => [e, canScore.has(key(g, e)) ? hers[e] : null])) as typeof hers) : hers;
    };
    const now = teamPotential(team, countScore, scores);
    return new Map(
        list.map((g): [number, PickHelp] => {
            const nothing = (note: string): [number, PickHelp] => [g.id, { adds: null, note }];
            // Potential leaves her out, so there's nothing to add.
            if (g.injuryStatus === 'long_term') return nothing('Long term injury');
            const hers = scores(g);
            const events = EVENTS.filter((e) => hers[e] != null);
            if (events.length === 0) {
                const high = level10(g.id);
                if (canScore && EVENTS.some((e) => canScore.has(key(g, e)))) return nothing(`No ${POTENTIAL_SCORES[by].one}`);
                if (canScore && EVENTS.some((e) => g.eventAverages[e] != null)) return nothing('Not likely to count');
                if (!canScore && high == null) return nothing('No Level 10 high');
                return nothing(high == null ? `No ${AVERAGES_SEASON} scores` : `${g.classYear} · Level 10 high ${high.toFixed(2)}`);
            }
            const fills = events.filter((e) => now.events[e].best.length < countScore);
            const adds = Math.max(0, teamPotential([...team, g], countScore, scores).total - now.total);
            return [g.id, { adds, note: fills.length > 0 ? `Fills ${names(fills)}` : events.length === 1 ? `Little gain on ${names(events)}` : 'Little gain' }];
        })
    );
}
