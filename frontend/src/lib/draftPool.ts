import { useEffect, useState } from 'react';
import { api, type Gymnast } from './api';
import { EVENTS } from './lineups';

/**
 * Who a league can draft, as saved in leagues.pool_limit: null is everyone, 'freshmen', or 'conference:SEC'.
 * The database checks every pick, claim and move itself (fits_pool), so keep the two the same.
 */
export type PoolLimit = string | null;

export const FRESHMEN: PoolLimit = 'freshmen';
const CONFERENCE = 'conference:';
export const conferenceLimit = (name: string): PoolLimit => CONFERENCE + name;
/** The conference a limit is for, or null when it isn't one. */
export const conferenceOf = (limit: PoolLimit): string | null => (limit?.startsWith(CONFERENCE) ? limit.slice(CONFERENCE.length) : null);

export function inPool(g: Gymnast, limit: PoolLimit): boolean {
    if (!limit) return true;
    // Redshirts (R-FR) count with their class.
    if (limit === FRESHMEN) return /^(R-)?FR$/i.test(g.classYear ?? '');
    return g.team.conference === conferenceOf(limit);
}

/** "Everyone", "Freshmen only" or "SEC only". */
export function poolLabel(limit: PoolLimit): string {
    if (!limit) return 'Everyone';
    return `${limit === FRESHMEN ? 'Freshmen' : conferenceOf(limit)} only`;
}

/** The same in the middle of a sentence: "freshmen only". */
export const poolWords = (limit: PoolLimit) => (!limit ? 'everyone' : limit === FRESHMEN ? 'freshmen only' : poolLabel(limit));

/** Who the site picks when nobody is left on a team's list. Freshmen have no averages to compare, so it draws one. */
export const siteChoice = (limit: PoolLimit) => (limit === FRESHMEN ? 'the healthy freshman with the best club all-around score left' : 'the best healthy gymnast left');

/** Conferences to choose from, by name. Schools without one aren't a group anyone would draft from. */
export function conferencesOf(gymnasts: Gymnast[]): string[] {
    return [...new Set(gymnasts.map((g) => g.team.conference))].filter((c): c is string => Boolean(c) && c !== 'Independent').sort((a, b) => a.localeCompare(b));
}

/** Every active gymnast a league can draft. Null until loaded. */
export function useDraftPool(limit: PoolLimit, enabled = true): Gymnast[] | null {
    const [all, setAll] = useState<Gymnast[] | null>(null);
    useEffect(() => {
        if (!enabled) return;
        let cancelled = false;
        api.gymnasts().then(
            (r) => !cancelled && setAll(r.gymnasts.filter((g) => inPool(g, limit))),
            () => {}
        );
        return () => {
            cancelled = true;
        };
    }, [limit, enabled]);
    return all;
}

/** The most teams a league's draft pool can fill, up to the site's own limit of 50. */
export async function mostTeams(league: { poolLimit: PoolLimit; rosterSize: number }): Promise<number> {
    if (!league.poolLimit) return 50;
    const { gymnasts } = await api.gymnasts();
    return Math.min(50, Math.floor(gymnasts.filter((g) => inPool(g, league.poolLimit)).length / league.rosterSize));
}

export interface PoolCheck {
    /** False when no conference is picked yet, or there aren't enough gymnasts for the teams. */
    ok: boolean;
    /** How many gymnasts there are and what that's enough for. Null while loading. */
    text: string | null;
    /** Teams could fill up, but not get enough scores on one event. */
    warning: string | null;
}

/** Whether a limit leaves enough gymnasts. The database refuses one that's too small as well. */
export function checkPool(limit: PoolLimit, everyone: Gymnast[] | null, league: { rosterSize: number; countScore: number; teams: number }): PoolCheck {
    if (!limit) return { ok: true, text: null, warning: null };
    const conference = conferenceOf(limit);
    if (conference === '') return { ok: false, text: null, warning: null };
    if (!everyone) return { ok: true, text: null, warning: null };
    const { rosterSize, countScore } = league;
    const pool = everyone.filter((g) => inPool(g, limit));
    const room = Math.floor(pool.length / rosterSize);
    const teams = Math.max(2, league.teams);
    if (room < teams) {
        return { ok: false, text: `Too small: ${pool.length} gymnasts can’t fill ${teams} teams of ${rosterSize}.`, warning: null };
    }
    const scored = EVENTS.map((e) => ({ e, n: pool.filter((g) => g.events[e]).length })).sort((a, b) => a.n - b.n)[0];
    return {
        ok: true,
        text: `${pool.length} gymnasts, enough for ${room} teams of ${rosterSize}.`,
        // Freshmen have no college scores to go by.
        warning: conference && scored.n < room * countScore ? `Only ${scored.n} of them scored on ${scored.e} last season, so with ${room} teams some may come up short.` : null
    };
}
