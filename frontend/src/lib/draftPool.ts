import type { HiddenStats } from './hardMode';
import { useEffect, useState } from 'react';
import { api, AVERAGES_SEASON, type Gymnast } from './api';
import { factsReady, isKind, kindName, kindsInOrder } from './kinds';
import { byConference } from './conferences';
import type { LeagueFormat } from './groups';
import { EVENTS } from './lineups';
import { readyOnly, sitsOut, type Wheel } from './wheel';

/**
 * Who a league can draft, as saved in leagues.pool_limit. Null is everyone. Otherwise it's its parts joined by "+": 'freshmen',
 * any number of 'division:I', 'conference:SEC' and 'school:Utah' (a school in any of them counts), and 'one_per_school', where a team can't have
 * two gymnasts from the same school, and 'leftovers', where nobody can add someone who's on one of their other teams. For example 'freshmen+conference:SEC+conference:Big Ten'.
 * 'any:class:5TH,transfers' leaves in everyone who's at least one of those types (lib/kinds.ts). 'freshmen' is the same with only that one, because a league of freshmen goes by club scores.
 * 'only:12,34,56' leaves in just the gymnasts with those ids. 'only:' is a list nobody is on yet, which can't be saved.
 * The database checks every pick, trade and move itself (fits_pool and leftover_taken), so keep the two the same.
 *
 * On a page, a leftover league's limit also gets 'not:12,34': who this player has on other teams, here or elsewhere (lib/otherTeams.ts). That part is never saved.
 * A wheelie league's gets 'ready' (forWheel), for everyone who isn't left off the wheel. That isn't saved either.
 */
export type PoolLimit = string | null;

export interface LimitParts {
    /** Types of gymnasts, like 'class:5TH' and 'transfers'. Being one of them is enough. None means every type. */
    kinds: string[];
    /** Freshmen and nobody else. */
    freshmen: boolean;
    /** 'division:I', 'conference:SEC' or 'school:Utah', by its short name. None means every school. */
    schools: string[];
    onePerSchool: boolean;
    /** The only gymnasts in the pool, by id. Null when there's no list. */
    only: Set<number> | null;
    /** A leftover league: each player's other teams are out of their own pool. */
    leftovers: boolean;
    /** Only on a page: a wheelie league, without anyone who's injured or sat out last season. */
    ready: boolean;
}

// A list is long and gets asked about for every gymnast, so the last one of each kind stays read.
const lastLists: Record<string, { part: string; ids: Set<number> }> = {};
function readList(limit: PoolLimit, kind: 'only:' | 'not:'): Set<number> | null {
    const part = limit?.split('+').find((x) => x.startsWith(kind));
    if (!part) return null;
    if (lastLists[kind]?.part !== part) lastLists[kind] = { part, ids: new Set(part.slice(kind.length).split(',').filter(Boolean).map(Number)) };
    return lastLists[kind].ids;
}

export function partsOf(limit: PoolLimit): LimitParts {
    const parts = (limit ?? '').split('+');
    const kinds = parts.includes('freshmen') ? ['freshmen'] : (parts.find((x) => x.startsWith('any:'))?.slice(4).split(',') ?? []);
    return { kinds, freshmen: kinds.join() === 'freshmen', onePerSchool: parts.includes('one_per_school'), schools: parts.filter((x) => /^(division|conference|school):/.test(x)), only: readList(limit, 'only:'), leftovers: parts.includes('leftovers'), ready: parts.includes('ready') };
}
export const joinParts = (p: Omit<LimitParts, 'ready' | 'freshmen'>): PoolLimit => [p.kinds.join() === 'freshmen' ? 'freshmen' : p.kinds.length > 0 && `any:${kindsInOrder(p.kinds).join(',')}`, ...p.schools, p.onePerSchool && 'one_per_school', p.only && `only:${[...p.only].join(',')}`, p.leftovers && 'leftovers'].filter(Boolean).join('+') || null;

/** The limit in a draft whose wheel leaves out anyone who's injured or sat out last season (readyOnly), or the same limit in others. */
export const forWheel = (limit: PoolLimit, ready: boolean): PoolLimit => (!ready || partsOf(limit).ready ? limit : limit ? `${limit}+ready` : 'ready');

/** A leftover league: nobody can add someone who's on one of their other teams. */
export const isLeftover = (limit: PoolLimit) => partsOf(limit).leftovers;
/** A leftover league with nothing else that leaves gymnasts out. */
export const limitedOnlyByTeams = (limit: PoolLimit) => isLeftover(limit) && sharedWho(limit) === 'everyone';
/** The limit for one player, without everyone on their other teams. */
export const without = (limit: PoolLimit, ids: Iterable<number>): PoolLimit => {
    const list = [...ids].join(',');
    return isLeftover(limit) && list ? `${limit}+not:${list}` : limit;
};
/** Everyone this player can't add because of their other teams. */
export const onOtherTeams = (limit: PoolLimit): ReadonlySet<number> => readList(limit, 'not:') ?? NOBODY;
const NOBODY: ReadonlySet<number> = new Set();

export const oneEach = (limit: PoolLimit) => partsOf(limit).onePerSchool;
/** Whether some gymnasts are left out altogether. One per school by itself leaves everyone in. */
export const leavesOut = (limit: PoolLimit) => poolWho(limit) !== 'everyone';

/** Whether this gymnast's school is in 'division:I' or 'conference:SEC', or is 'school:Utah'. */
export const inSchools = (g: Gymnast, x: string) =>
    x.startsWith('division:') ? g.team.division === `Div ${x.slice(9)}` : x.startsWith('school:') ? g.team.shortName === x.slice(7) : g.team.conference === x.slice(11);

/** Whether everyone in the pool is a freshman, whatever else the league limits. Limits can be joined by "+". */
export const freshmenOnly = (limit: PoolLimit) => partsOf(limit).freshmen;

export function inPool(g: Gymnast, limit: PoolLimit): boolean {
    const p = partsOf(limit);
    if (onOtherTeams(limit).has(g.id)) return false;
    if (p.only && !p.only.has(g.id)) return false;
    if (p.ready && sitsOut(g)) return false;
    // When the types couldn't load, nobody is hidden or taken off a saved list. The database still checks every pick.
    if (p.kinds.length > 0 && factsReady(limit) && !p.kinds.some((k) => isKind(g, k))) return false;
    return p.schools.length === 0 || p.schools.some((x) => inSchools(g, x));
}

/** "Division I", "SEC" or "Utah". */
export const schoolName = (x: string) => (x.startsWith('division:') ? `Division ${x.slice(9)}` : x.startsWith('school:') ? x.slice(7) : x.slice(11));

/** More schools than this are counted in a sentence, not named. SeePool names them. */
const NAMED = 4;
const single = (x: string) => x.startsWith('school:');
export const tooManyToName = (schools: string[]) => schools.filter(single).length > NAMED;

/** "SEC", "SEC and Big Ten", "Division I, ACC and Utah", "12 schools", "SEC and 12 other schools". */
export function schoolsLabel(schools: string[]): string {
    const groups = schools.filter((x) => !single(x));
    const names = tooManyToName(schools) ? [...groups.map(schoolName), `${schools.length - groups.length} ${groups.length ? 'other ' : ''}schools`] : schools.map(schoolName);
    return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Schools with more than one type need a sentence, because "SEC freshmen and transfers" could be read as every transfer. */
const needsBoth = (p: LimitParts) => p.schools.length > 0 && p.kinds.length > 1;
/** "SEC freshmen", "freshmen from 12 schools" when the schools are only counted, or "SEC or Utah gymnasts who are freshmen or transfers". */
const people = (p: LimitParts, noun: string) => (needsBoth(p) ? `${p.schools.length > 3 ? `gymnasts from ${schoolsLabel(p.schools)}` : `${listed(p.schools.map(schoolName), 'or')} gymnasts`} ${whoAre(p.kinds)}` : tooManyToName(p.schools) ? `${noun || 'gymnasts'} from ${schoolsLabel(p.schools)}` : [schoolsLabel(p.schools), noun].filter(Boolean).join(' '));

const listed = (names: string[], and = 'and') => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${and} ${names[names.length - 1]}`);
/** In the middle of a sentence: "freshmen and sophomores", "5th years and transfers". Always every one of them. */
const kindsWords = (kinds: string[]) => listed(kinds.map((k) => (k === 'abroad' ? 'international gymnasts' : kindName(k).toLowerCase())));
/** When there are both, so nobody has to guess what the two do together: "SEC or Utah gymnasts who are freshmen or transfers". */
export function bothWords(schools: string[], kinds: string[]): string {
    const who = schools.length > 3 ? `Gymnasts from ${schoolsShort(schools)}` : `${listed(schools.map(schoolName), 'or')} gymnasts`;
    return `${who} ${whoAre(kinds)}`;
}
const whoAre = (kinds: string[]) => `who are ${listed(kinds.map((k) => kindName(k).toLowerCase()), 'or')}`;
/** Both for a button: "SEC freshmen", "SEC: freshmen and transfers", or "8 schools: 3 types" when they're only counted. */
export function categoriesLabel(schools: string[], kinds: string[]): string {
    if (kinds.length === 0) return schoolsShort(schools);
    const types = kindsLabel(kinds);
    return schools.length === 0 ? types : `${schoolsShort(schools)}${kinds.length === 1 ? ' ' : ': '}${types[0].toLowerCase()}${types.slice(1)}`;
}
/** For a button or a line in a form: "Freshmen and sophomores", or "3 types" when they don't fit. */
export const kindsLabel = (kinds: string[]) => (kinds.length > 2 ? `${kinds.length} types` : kindsWords(kinds).replace(/^./, (c) => c.toUpperCase()));

/** Who a wheel leaves out. Freshmen can't have sat out, and saying so would be odd when they're the only ones in the pool. */
const leftOut = (p: LimitParts) => (p.freshmen ? 'injured gymnasts' : `injured gymnasts and anyone who sat out ${AVERAGES_SEASON}`);

/** Who's in everyone's pool, in the middle of a sentence: "everyone", "freshmen only", "SEC and Big Ten freshmen only", "gymnasts from 12 schools only", "a list of 305 gymnasts". */
function sharedWho(limit: PoolLimit): string {
    const p = partsOf(limit);
    const who = people(p, kindsWords(p.kinds));
    const list = p.only && `a list of ${p.only.size} gymnasts`;
    const only = needsBoth(p) ? `only ${who}` : `${who} only`;
    const all = list ? (who ? `${only}, from ${list}` : list) : who ? only : 'everyone';
    if (!p.ready) return all;
    const out = leftOut(p);
    return all === 'everyone' ? `everyone except ${out}` : `${all}, minus ${out}`;
}

/** The same for one player, so a leftover league leaves out their other teams: "anyone who isn't on your other teams", "SEC only, minus anyone on your other teams". */
export function poolWho(limit: PoolLimit, whose = 'your'): string {
    const who = sharedWho(limit);
    if (!isLeftover(limit)) return who;
    return who === 'everyone' ? `anyone who isn’t on ${whose} other teams` : `${who}, minus anyone on ${whose} other teams`;
}

/** All of it in the middle of a sentence: "freshmen only", "SEC only, with one gymnast per school". */
export const poolWords = (limit: PoolLimit) => (!oneEach(limit) ? poolWho(limit) : leavesOut(limit) ? `${poolWho(limit)}, with one gymnast per school` : 'one gymnast per school');

/** By itself: "Everyone", "Freshmen only", "SEC only" or "One gymnast per school". */
export const poolLabel = (limit: PoolLimit) => (isLeftover(limit) ? `Leftover league: ${poolWords(limit)}` : poolWords(limit).replace(/^./, (c) => c.toUpperCase()));

/** For a button or a line in a form: "Utah", "SEC and Utah", "8 schools", "SEC and 3 more". */
export const schoolsShort = (schools: string[]) => (schools.length < 3 ? schoolsLabel(schools) : schools.every(single) ? `${schools.length} schools` : `${schoolName(schools[0])} and ${schools.length - 1} more`);

/** The limit as the reason for something, in the middle of a sentence. */
export const poolLimitReason = (limit: PoolLimit) =>
    // Everyone's other teams are different, so they aren't why a league is small.
    [sharedWho(limit) !== 'everyone' && `the draft pool is ${sharedWho(limit)}`, oneEach(limit) && 'each team can have one gymnast per school'].filter(Boolean).join(', and ');

/** The limit as a sentence, without its full stop. */
export const poolRule = (limit: PoolLimit, whose = 'your') => (limitedOnlyByTeams(limit) && !oneEach(limit) ? `Leftover league: gymnasts on ${whose} other teams are hidden` : leavesOut(limit) ? `This league’s draft pool is ${poolWho(limit, whose)}${oneEach(limit) ? ', and each team can have one gymnast per school' : ''}` : 'Each team can have one gymnast per school');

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

/** Who the site picks when nobody is left on a team's list. In hard mode it draws one, so an empty list isn't a way around the hidden stats. `past` is for a draft that's over. */
export function siteChoice(limit: PoolLimit, hardMode: boolean | HiddenStats = false, past = false): string {
    if (hardMode === 'aliases') return 'a random alias';
    const { freshmen } = partsOf(limit);
    if (hardMode) return `a random healthy ${freshmen ? 'freshman' : 'gymnast'}`;
    return freshmen ? 'the healthy freshman with the best club all-around score left' : `a competitive and healthy gymnast who ${past ? 'hadn' : 'hasn'}\u2019t been taken`;
}

/** Conferences to choose from, in the order every list has them. Schools without one aren't a group anyone would draft from. */
export function conferencesOf(gymnasts: Gymnast[]): string[] {
    return [...new Set(gymnasts.map((g) => g.team.conference))].filter((c): c is string => Boolean(c) && c !== 'Independent').sort(byConference);
}

/** Every school with a gymnast, A to Z. */
export function schoolsOf(gymnasts: Gymnast[]): Gymnast['team'][] {
    return [...new Map(gymnasts.map((g) => [g.team.id, g.team])).values()].sort((a, b) => a.shortName.localeCompare(b.shortName));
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

/** The same from every gymnast, up to the site's own limit of 50. */
export const teamsFitting = (limit: PoolLimit, everyone: Gymnast[], rosterSize: number): number =>
    Math.min(50, teamsFor(limit, everyone.filter((g) => inPool(g, limit)), rosterSize));

/** The most teams a league's draft pool can fill, up to the site's own limit of 50. */
export async function mostTeams(league: { poolLimit: PoolLimit; draftWheel?: Wheel | null; wheelReadyOnly?: boolean; rosterSize: number; format: LeagueFormat }): Promise<number> {
    if (!league.poolLimit || !factsReady(league.poolLimit)) return 50;
    const { gymnasts } = await api.gymnasts();
    const most = teamsFitting(forWheel(league.poolLimit, readyOnly(league)), gymnasts, league.rosterSize);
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
/** About as many gymnasts as someone in a lot of leagues has. */
const ON_OTHER_TEAMS = 200;

/** Why this pool is too small, and what to change. */
export function poolProblem(limit: PoolLimit, check: PoolCheck): string {
    const p = partsOf(limit);
    return `${check.text} ${p.only ? (p.onePerSchool ? 'Add gymnasts from more schools' : 'Add more') : 'Let more gymnasts in'}${check.fits ? `, or have ${check.fits} or fewer gymnasts per team` : ''}.`;
}

/** Whether a limit leaves enough gymnasts. The database refuses one that's too small as well. */
export function checkPool(limit: PoolLimit, everyone: Gymnast[] | null, league: { rosterSize: number; countScore: number; teams: number }): PoolCheck {
    if (!limit || !everyone || !factsReady(limit)) return { ok: true, text: null, count: null, warning: null, fits: null };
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
                : `There are only ${pool.length} ${people(p, kindsWords(p.kinds) || 'gymnasts')}${p.ready ? ` left without ${leftOut(p)}` : ''}, and ${teams} teams of ${rosterSize} need ${need}.`,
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
        text: p.leftovers && !p.onePerSchool ? `Up to ${who}, fewer for anyone with other teams.` : !p.onePerSchool || sharedWho(limit) !== 'everyone' ? `${who}, ${enough}.` : `Enough schools for ${Math.min(50, room)} teams of ${rosterSize}.`,
        count: `${who}, ${enough.replace(/ of \d+$/, '')}`,
        warning:
            p.leftovers && !p.onePerSchool && left < ON_OTHER_TEAMS
                ? 'This is a small draft pool, so someone in a lot of leagues could run out of gymnasts to pick.'
                : league.teams > 0 && !p.onePerSchool && left < teams * 2
                ? `That leaves ${left === 0 ? 'nobody' : `only ${left}`} to pick up on waivers.`
                : // Freshmen have no college scores to go by.
                  (p.schools.length > 0 || p.only) && !p.freshmen && scored.n < playing * countScore
                  ? `Only ${scored.n} of them scored on ${scored.e} last season, so with ${playing} teams some may come up short.`
                  : null,
        fits: null
    };
}
