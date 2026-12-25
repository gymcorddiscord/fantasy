import { useEffect, useState } from 'react';
import { api, type Gymnast } from './api';
import { byConference } from './conferences';
import type { LeagueFormat } from './groups';
import { EVENTS } from './lineups';

/**
 * Who a league can draft, as saved in leagues.pool_limit. Null is everyone. Otherwise it's its parts joined by "+": 'freshmen',
 * any number of 'division:I' and 'conference:SEC' (a school in any of them counts), and 'one_per_school', where a team can't have
 * two gymnasts from the same school. For example 'freshmen+conference:SEC+conference:Big Ten'.
 * 'only:12,34,56' leaves in just the gymnasts with those ids. 'only:' is a list nobody is on yet, which can't be saved.
 * The database checks every pick, claim and move itself (fits_pool), so keep the two the same.
 */
export type PoolLimit = string | null;

export interface LimitParts {
    freshmen: boolean;
    /** 'division:I' or 'conference:SEC'. None means every school. */
    schools: string[];
    onePerSchool: boolean;
    /** The only gymnasts in the pool, by id. Null when there's no list. */
    only: Set<number> | null;
}

// A list is long and gets asked about for every gymnast, so the last one stays read.
let lastList: { part: string; ids: Set<number> } | null = null;
function readList(part: string | undefined): Set<number> | null {
    if (!part) return null;
    if (lastList?.part !== part) lastList = { part, ids: new Set(part.slice(5).split(',').filter(Boolean).map(Number)) };
    return lastList.ids;
}

export function partsOf(limit: PoolLimit): LimitParts {
    const parts = (limit ?? '').split('+');
    return { freshmen: parts.includes('freshmen'), onePerSchool: parts.includes('one_per_school'), schools: parts.filter((x) => /^(division|conference):/.test(x)), only: readList(parts.find((x) => x.startsWith('only:'))) };
}
export const joinParts = (p: LimitParts): PoolLimit => [p.freshmen && 'freshmen', ...p.schools, p.onePerSchool && 'one_per_school', p.only && `only:${[...p.only].join(',')}`].filter(Boolean).join('+') || null;

export const oneEach = (limit: PoolLimit) => partsOf(limit).onePerSchool;
/** Whether some gymnasts are left out altogether. One per school by itself leaves everyone in. */
export const leavesOut = (limit: PoolLimit) => poolWho(limit) !== 'everyone';

/** Whether this gymnast's school is in 'division:I' or 'conference:SEC'. */
export const inSchools = (g: Gymnast, x: string) => (x.startsWith('division:') ? g.team.division === `Div ${x.slice(9)}` : g.team.conference === x.slice(11));

/** Whether everyone in the pool is a freshman, whatever else the league limits. Limits can be joined by "+". */
export const freshmenOnly = (limit: PoolLimit) => partsOf(limit).freshmen;

export function inPool(g: Gymnast, limit: PoolLimit): boolean {
    const p = partsOf(limit);
    // Redshirts (R-FR) count with their class.
    if (p.only && !p.only.has(g.id)) return false;
    if (p.freshmen && !/^(R-)?FR$/i.test(g.classYear ?? '')) return false;
    return p.schools.length === 0 || p.schools.some((x) => inSchools(g, x));
}

/** "SEC", "SEC and Big Ten", "Division I, ACC and SEC". */
export function schoolsLabel(schools: string[]): string {
    const names = schools.map((x) => (x.startsWith('division:') ? `Division ${x.slice(9)}` : x.slice(11)));
    return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Who's in the pool, in the middle of a sentence: "everyone", "freshmen only", "SEC and Big Ten freshmen only", "a list of 305 gymnasts". */
export function poolWho(limit: PoolLimit): string {
    const p = partsOf(limit);
    const who = [schoolsLabel(p.schools), p.freshmen && 'freshmen'].filter(Boolean).join(' ');
    const list = p.only && `a list of ${p.only.size} gymnasts`;
    if (list) return who ? `${who} only, from ${list}` : list;
    return who ? `${who} only` : 'everyone';
}

/** All of it in the middle of a sentence: "freshmen only", "SEC only, with one gymnast per school". */
export const poolWords = (limit: PoolLimit) => (!oneEach(limit) ? poolWho(limit) : leavesOut(limit) ? `${poolWho(limit)}, with one gymnast per school` : 'one gymnast per school');

/** By itself: "Everyone", "Freshmen only", "SEC only" or "One gymnast per school". */
export const poolLabel = (limit: PoolLimit) => poolWords(limit).replace(/^./, (c) => c.toUpperCase());

/** The limit as the reason for something, in the middle of a sentence. */
export const poolLimitReason = (limit: PoolLimit) =>
    [leavesOut(limit) && `the draft pool is ${poolWho(limit)}`, oneEach(limit) && 'each team can have one gymnast per school'].filter(Boolean).join(', and ');

/** The limit as a sentence, without its full stop. */
export const poolRule = (limit: PoolLimit) => (leavesOut(limit) ? `This league’s draft pool is ${poolWho(limit)}${oneEach(limit) ? ', and each team can have one gymnast per school' : ''}` : 'Each team can have one gymnast per school');

/** Who on a team is from this gymnast's school, when the league allows one. */
export const schoolmate = (limit: PoolLimit, g: Gymnast, team: Gymnast[]) => (oneEach(limit) ? team.find((x) => x.id !== g.id && x.team.id === g.team.id) : undefined);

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
export function siteChoice(limit: PoolLimit, hardMode = false): string {
    const { freshmen } = partsOf(limit);
    if (hardMode) return `a random healthy ${freshmen ? 'freshman' : 'gymnast'}`;
    return freshmen ? 'the healthy freshman with the best club all-around score left' : 'the best healthy gymnast left';
}

/** Conferences to choose from, in the order every list has them. Schools without one aren't a group anyone would draft from. */
export function conferencesOf(gymnasts: Gymnast[]): string[] {
    return [...new Set(gymnasts.map((g) => g.team.conference))].filter((c): c is string => Boolean(c) && c !== 'Independent').sort(byConference);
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
function teamsFor(limit: PoolLimit, pool: Gymnast[], rosterSize: number): number {
    if (!oneEach(limit)) return Math.floor(pool.length / rosterSize);
    const sizes = new Map<number, number>();
    for (const g of pool) sizes.set(g.team.id, (sizes.get(g.team.id) ?? 0) + 1);
    return [...sizes.values()].sort((a, b) => b - a)[rosterSize - 1] ?? 0;
}

/** The most teams a league's draft pool can fill, up to the site's own limit of 50. */
export async function mostTeams(league: { poolLimit: PoolLimit; rosterSize: number; format: LeagueFormat }): Promise<number> {
    if (!league.poolLimit) return 50;
    const { gymnasts } = await api.gymnasts();
    const most = Math.min(50, teamsFor(league.poolLimit, gymnasts.filter((g) => inPool(g, league.poolLimit)), league.rosterSize));
    // Sides and pairs need an even number.
    return league.format === 'solo' ? most : most - (most % 2);
}

export interface PoolCheck {
    /** False when there aren't enough gymnasts for the teams. */
    ok: boolean;
    /** How many gymnasts there are and what that's enough for. Null while loading. */
    text: string | null;
    /** The same in a few words, for while the host is still ticking boxes. */
    count: string | null;
    /** Teams could fill up, but come up short later on. */
    warning: string | null;
    /** When the pool is too small: the biggest team size that would work, or null when none does. */
    fits: number | null;
}

const SMALLEST_TEAM = 5;

/** Whether a limit leaves enough gymnasts. The database refuses one that's too small as well. */
export function checkPool(limit: PoolLimit, everyone: Gymnast[] | null, league: { rosterSize: number; countScore: number; teams: number }): PoolCheck {
    if (!limit || !everyone) return { ok: true, text: null, count: null, warning: null, fits: null };
    const { rosterSize, countScore } = league;
    const p = partsOf(limit);
    const pool = everyone.filter((g) => inPool(g, limit));
    const teams = Math.max(2, league.teams);
    const need = teams * rosterSize;
    const room = teamsFor(limit, pool, rosterSize);
    const who = `${pool.length} ${p.freshmen ? 'freshmen' : 'gymnasts'}`;
    if (p.only?.size === 0) return { ok: false, text: null, count: null, warning: null, fits: null };
    if (room < teams) {
        let fits = rosterSize - 1;
        while (fits >= SMALLEST_TEAM && teamsFor(limit, pool, fits) < teams) fits--;
        return {
            ok: false,
            text: p.onePerSchool
                ? `Not enough schools to fill ${teams} teams of ${rosterSize} with one gymnast from each.`
                : `There are only ${pool.length} ${[schoolsLabel(p.schools), p.freshmen ? 'freshmen' : 'gymnasts'].filter(Boolean).join(' ')}, and ${teams} teams of ${rosterSize} need ${need}.`,
            count: p.onePerSchool ? 'Not enough schools' : `${who}, you need ${need}`,
            warning: null,
            fits: fits >= SMALLEST_TEAM ? fits : null
        };
    }
    const enough = `enough for ${Math.min(50, room)} teams of ${rosterSize}`;
    const scored = EVENTS.map((e) => ({ e, n: pool.filter((g) => g.events[e]).length })).sort((a, b) => a.n - b.n)[0];
    const left = pool.length - need;
    // Without a number of teams yet, only what would happen with a full league can be said.
    const playing = league.teams > 0 ? teams : room;
    return {
        ok: true,
        text: leavesOut(limit) ? `${who}, ${enough}.` : `Enough schools for ${Math.min(50, room)} teams of ${rosterSize}.`,
        count: `${who}, ${enough.replace(/ of \d+$/, '')}`,
        warning:
            league.teams > 0 && !p.onePerSchool && left < teams * 2
                ? `That leaves ${left === 0 ? 'nobody' : `only ${left}`} to pick up on waivers.`
                : // Freshmen have no college scores to go by.
                  (p.schools.length > 0 || p.only) && !p.freshmen && scored.n < playing * countScore
                  ? `Only ${scored.n} of them scored on ${scored.e} last season, so with ${playing} teams some may come up short.`
                  : null,
        fits: null
    };
}
