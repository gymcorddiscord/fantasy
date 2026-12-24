import { useEffect, useState } from 'react';
import { api, type Gymnast } from './api';
import type { LeagueFormat } from './groups';
import { EVENTS } from './lineups';

/**
 * Who a league can draft, as saved in leagues.pool_limit: null is everyone, 'freshmen', 'conference:SEC', or
 * 'one_per_school', where everyone is in the pool but a team can't have two gymnasts from the same school.
 * The database checks every pick, claim and move itself (fits_pool), so keep the two the same.
 */
export type PoolLimit = string | null;

export const FRESHMEN: PoolLimit = 'freshmen';
export const ONE_PER_SCHOOL: PoolLimit = 'one_per_school';
const CONFERENCE = 'conference:';
export const conferenceLimit = (name: string): PoolLimit => CONFERENCE + name;
/** The conference a limit is for, or null when it isn't one. */
export const conferenceOf = (limit: PoolLimit): string | null => (limit?.startsWith(CONFERENCE) ? limit.slice(CONFERENCE.length) : null);

/** Whether everyone in the pool is a freshman, whatever else the league limits. Limits can be joined by "+". */
export const freshmenOnly = (limit: PoolLimit) => (limit ?? '').split('+').includes('freshmen');

export function inPool(g: Gymnast, limit: PoolLimit): boolean {
    if (!limit || limit === ONE_PER_SCHOOL) return true;
    // Redshirts (R-FR) count with their class.
    if (limit === FRESHMEN) return /^(R-)?FR$/i.test(g.classYear ?? '');
    return g.team.conference === conferenceOf(limit);
}

/** "Everyone", "Freshmen only", "SEC only" or "One gymnast per school". */
export function poolLabel(limit: PoolLimit): string {
    if (!limit) return 'Everyone';
    if (limit === ONE_PER_SCHOOL) return 'One gymnast per school';
    return `${limit === FRESHMEN ? 'Freshmen' : conferenceOf(limit)} only`;
}

/** The same in the middle of a sentence: "freshmen only". */
export const poolWords = (limit: PoolLimit) => (!limit ? 'everyone' : limit === FRESHMEN ? 'freshmen only' : limit === ONE_PER_SCHOOL ? 'one gymnast per school' : poolLabel(limit));

/** The limit as a sentence, without its full stop. */
export const poolRule = (limit: PoolLimit) => (limit === ONE_PER_SCHOOL ? 'Each team can have one gymnast per school' : `This league’s draft pool is ${poolWords(limit)}`);

/** The limit as the reason for something, in the middle of a sentence. */
export const poolLimitReason = (limit: PoolLimit) => (limit === ONE_PER_SCHOOL ? 'each team can have one gymnast per school' : `the draft pool is ${poolWords(limit)}`);

/** Who on a team is from this gymnast's school, when the league allows one. */
export const schoolmate = (limit: PoolLimit, g: Gymnast, team: Gymnast[]) => (limit === ONE_PER_SCHOOL ? team.find((x) => x.id !== g.id && x.team.id === g.team.id) : undefined);

/** Why a team can't add these gymnasts while the others stay, or null when it can. */
export function schoolClash(limit: PoolLimit, staying: Gymnast[], adding: Gymnast[]): string | null {
    const after = [...staying, ...adding];
    for (const g of adding) {
        const mate = schoolmate(limit, g, after);
        if (mate) return `Each team can have one gymnast per school. ${g.firstName} ${g.lastName} and ${mate.firstName} ${mate.lastName} are both from ${g.team.shortName}.`;
    }
    return null;
}

/** Who the site picks when nobody is left on a team's list. In hard mode it draws one, so an empty list isn't a way around the hidden stats. */
export const siteChoice = (limit: PoolLimit, hardMode = false) => (hardMode ? `a random healthy ${limit === FRESHMEN ? 'freshman' : 'gymnast'}` : limit === FRESHMEN ? 'the healthy freshman with the best club all-around score left' : 'the best healthy gymnast left');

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

/**
 * How many teams these gymnasts can fill, whatever order people pick in. With one per school, a school with as many
 * gymnasts as there are teams can't run out, so each team needs that many schools of that size.
 */
function teamsFor(limit: PoolLimit, everyone: Gymnast[], rosterSize: number): number {
    if (limit !== ONE_PER_SCHOOL) return Math.floor(everyone.filter((g) => inPool(g, limit)).length / rosterSize);
    const sizes = new Map<number, number>();
    for (const g of everyone) sizes.set(g.team.id, (sizes.get(g.team.id) ?? 0) + 1);
    return [...sizes.values()].sort((a, b) => b - a)[rosterSize - 1] ?? 0;
}

/** The most teams a league's draft pool can fill, up to the site's own limit of 50. */
export async function mostTeams(league: { poolLimit: PoolLimit; rosterSize: number; format: LeagueFormat }): Promise<number> {
    if (!league.poolLimit) return 50;
    const { gymnasts } = await api.gymnasts();
    const most = Math.min(50, teamsFor(league.poolLimit, gymnasts, league.rosterSize));
    // Sides and pairs need an even number.
    return league.format === 'solo' ? most : most - (most % 2);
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
    const room = teamsFor(limit, everyone, rosterSize);
    const teams = Math.max(2, league.teams);
    if (limit === ONE_PER_SCHOOL) {
        return room < teams
            ? { ok: false, text: `Not enough schools to fill ${teams} teams of ${rosterSize} with one gymnast from each.`, warning: null }
            : { ok: true, text: `Each team can have one gymnast from each school. Enough schools for ${Math.min(50, room)} teams of ${rosterSize}.`, warning: null };
    }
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
