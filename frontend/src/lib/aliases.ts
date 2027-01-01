import { createContext, useContext } from 'react';
import type { Gymnast, League } from './api';
import { matchGymnastName, normalizeName } from './nameMatch';
import { supabase } from './supabase';

/**
 * Alias leagues: players draft names the host typed, and find out which gymnast each one is when the draft ends.
 * The database (db/migrations/20270421_alias_mode.sql) says who's who to nobody but the host until then.
 * On the draft pages an alias stands in for a gymnast, with its own number below zero, so the same lists and boards work.
 */
export type AliasMode = 'host' | 'site';

/** When the site does the matching there are this many more gymnasts than aliases, so the last ones left aren't a giveaway. The database checks it too. */
export const SPARE_GYMNASTS = 10;

export interface AliasPool {
    revealed: boolean;
    /** Why the draft can't start yet. */
    waitsFor: string | null;
    aliases: Alias[];
}

export interface Alias {
    id: number;
    /** Null: someone everyone knew before the league had aliases. */
    name: string | null;
    /** Only once everyone knows who it is: after the draft, or once a trade for it went through. */
    gymnastId: number | null;
    /** The team that drafted it. */
    pickedBy: number | null;
}

export type Row = [number, string | null, number?, number?];

const NOWHERE: Gymnast['team'] = { id: 0, slug: '', name: '', shortName: '', conference: null, color: null, division: null, logoUrl: null } as unknown as Gymnast['team'];

/** An alias where the page expects a gymnast. */
export const aliasGymnast = ([id, name]: Row): Gymnast => ({
    id: -id,
    firstName: '',
    lastName: name ?? '',
    classYear: null,
    events: { vault: false, bars: false, beam: false, floor: false, allAround: false },
    eventAverages: { vault: null, bars: null, beam: null, floor: null },
    eventNqs: { vault: null, bars: null, beam: null, floor: null },
    aaNqs: null,
    seasonAverage: null,
    injuryStatus: 'healthy',
    injuryNote: null,
    team: NOWHERE
});

export const isAlias = (g: Pick<Gymnast, 'id'>) => g.id < 0;

export async function fetchAliasPool(leagueId: number): Promise<AliasPool> {
    const { data, error } = await supabase.rpc('alias_pool', { p_league: leagueId });
    if (error) throw error;
    const d = data as { revealed: boolean; waits_for: string | null; aliases: Row[] } | null;
    return { revealed: d?.revealed ?? false, waitsFor: d?.waits_for ?? null, aliases: (d?.aliases ?? []).map(toAlias) };
}

const toAlias = ([id, name, gymnastId, pickedBy]: Row): Alias => ({ id, name, gymnastId: gymnastId ?? null, pickedBy: pickedBy ?? null });
/** The same rows, as someone watching the draft gets them. */
export const watchedAliases = (rows: Row[]): AliasPool => ({ revealed: false, waitsFor: null, aliases: rows.map(toAlias) });

const asGymnast = (a: Alias) => aliasGymnast([a.id, a.name]);
export const aliasGymnasts = (pool: AliasPool) => pool.aliases.filter((a) => a.name).map(asGymnast);

/** Who a team can trade for: the aliases nobody has met, and gymnasts everyone knows by now. */
export const tradePool = (pool: AliasPool, everyone: Gymnast[]): Gymnast[] => {
    const known = new Set(pool.aliases.flatMap((a) => a.gymnastId ?? []));
    return [...pool.aliases.filter((a) => a.name && !a.gymnastId).map(asGymnast), ...everyone.filter((g) => known.has(g.id))];
};

/** The alias each gymnast had, for beside her name. */
const Names = createContext<ReadonlyMap<number, string>>(new Map());
export const AliasNamesProvider = Names.Provider;
export const useAliasNames = () => useContext(Names);
export const aliasNames = (pool: AliasPool | null) => new Map((pool?.aliases ?? []).flatMap((a) => (a.name && a.gymnastId ? [[a.gymnastId, a.name] as const] : [])));

/** Your own list, as numbers below zero, top choice first. */
export async function loadAliasListIds(memberId: number): Promise<number[]> {
    const { data, error } = await supabase.rpc('my_alias_list', { p_member: memberId });
    if (error) throw error;
    return ((data ?? []) as (number | string)[]).map(Number);
}

export async function saveAliasList(memberId: number, ids: number[]): Promise<void> {
    const { error } = await supabase.rpc('save_draft_list', { p_member: memberId, p_gymnast_ids: ids });
    if (error) throw error;
}

/** Every alias in this league, around a draft list, or everyone to trade for, around Trades. Null in any other league. */
const Aliases = createContext<Gymnast[] | null>(null);
export const AliasesProvider = Aliases.Provider;
export const useAliases = () => useContext(Aliases);

/** What the league host sees on the Aliases page. */
export interface HostAliases {
    mode: AliasMode;
    teams: number;
    max_teams: number;
    roster_size: number;
    /** The draft is going on. */
    locked: boolean;
    /** It's over, or it was held elsewhere, so new aliases are for trades. */
    finished: boolean;
    aliases: { id: number; name: string | null; gymnast_id: number | null; /** Everyone knows who it is. */ known: boolean }[];
    /** When the site does the matching: everyone it draws from. */
    gymnasts: number[];
}

export async function fetchHostAliases(leagueId: number): Promise<HostAliases> {
    const { data, error } = await supabase.rpc('host_aliases', { p_league: leagueId });
    if (error) throw error;
    return data as HostAliases;
}

export interface AliasPatch {
    add?: { name: string; gymnast_id: number | null }[];
    change?: { id: number; name: string; gymnast_id: number | null };
    remove?: number[];
    gymnasts?: number[];
}

export async function saveAliases(leagueId: number, patch: AliasPatch): Promise<HostAliases> {
    const { data, error } = await supabase.rpc('save_aliases', { p_league: leagueId, p_patch: patch });
    if (error) throw error;
    return data as HostAliases;
}

export const ALIAS_MAX = 40;

/** How a league with aliases is described, in its rules and settings. */
export const aliasRule = (drafted: boolean, trades: boolean) =>
    !drafted
        ? `You draft aliases, and find out which gymnast each one is when the draft ends.${trades ? ' Trades are a surprise too: you find out who an alias is when the trade goes through.' : ''}`
        : trades
          ? 'Gymnasts who haven’t been on a team yet go by an alias. You find out who it is when a trade for it goes through.'
          : 'Teams drafted aliases, and found out which gymnast each one was when the draft ended.';

/** Someone who hasn't met their team yet goes there before anything else spoils it. A host without a team sees everyone else's there. */
export const hasRevealAhead = (m: { league: Pick<League, 'aliasMode' | 'autodraftCompletedAt'> }, seen: boolean) =>
    Boolean(m.league.aliasMode && m.league.autodraftCompletedAt && !seen);

/** One line of a pasted list: "Pikachu, Kailin Chio", or a row of two columns from a spreadsheet. Without a gymnast, just the alias. */
export function splitAliasLine(line: string): [string, string] {
    const [, alias, rest] = /^(.*?)(?:\t+|\s*[,;=:]\s*|\s+[-\u2013\u2014]+>?\s+|\s*\u2192\s*)(.*)$/.exec(line) ?? [];
    return alias?.trim() ? [clean(alias), rest.replace(/\t.*$/, '').trim()] : [clean(line), ''];
}
/** Without a number or bullet in front. */
const clean = (s: string) => s.replace(/^\s*(?:#?\d+[.):]\s+|[-\u2013\u2014*\u2022]\s+)/, '').replace(/\s+/g, ' ').trim();

/** A line of a pasted list, as an alias and who it is. */
export interface PastedAlias {
    name: string;
    /** What was typed for the gymnast. */
    pasted: string;
    gymnast: Gymnast | null;
    candidates: Gymnast[];
    /** The spelling was off, so the match is worth a look. */
    guessed: boolean;
}

/** As many as one save takes. */
const MOST = 1000;
const linesOf = (text: string) => text.slice(0, 150_000).replace(/\r/g, '').split('\n').filter((l) => l.trim());

/** For a league where the site does the matching: only names, on lines of their own or with commas between them. */
export const readAliasNames = (text: string): PastedAlias[] =>
    linesOf(text)
        .flatMap((l) => l.split(/[\t,;]/))
        .map(clean)
        .filter(Boolean)
        .slice(0, MOST)
        .map((name) => ({ name, pasted: '', gymnast: null, candidates: [], guessed: false }));

/** An alias and a gymnast on each line, in either order. */
export function readAliasPairs(text: string, everyone: Gymnast[]): PastedAlias[] {
    const exact = new Map<string, Gymnast[]>();
    for (const g of everyone) {
        const key = normalizeName(`${g.firstName} ${g.lastName}`);
        exact.set(key, [...(exact.get(key) ?? []), g]);
    }
    const is = (s: string) => exact.has(normalizeName(s));
    const pairs = linesOf(text).slice(0, MOST).map(splitAliasLine);
    const flipped = pairs.filter(([a, b]) => is(a) && !is(b)).length > pairs.filter(([a, b]) => is(b) && !is(a)).length;
    let guesses = 0;
    return pairs
        .map(([a, b]) => (flipped && b ? [clean(b), a] : [a, b]))
        .filter(([name]) => name)
        .map(([name, pasted]) => {
            const none = { name, pasted, gymnast: null, candidates: [], guessed: false };
            if (!pasted) return none;
            const same = exact.get(normalizeName(pasted)) ?? [];
            if (same.length === 1) return { ...none, gymnast: same[0] };
            if (same.length > 1) return { ...none, candidates: same };
            if (pasted.length > 60 || ++guesses > 200) return none;
            const close = matchGymnastName(pasted, everyone);
            if (close.state === 'matched') return { ...none, gymnast: close.gymnast, guessed: true };
            return { ...none, candidates: close.state === 'ambiguous' ? close.candidates : [] };
        });
}

/** What's wrong with each line, if anything. `skip`: it can't be added at all. Otherwise it's added without its gymnast. */
export function aliasProblem(lines: PastedAlias[], used: ReadonlyMap<number, string | null>): { text: string | null; skip: boolean }[] {
    const names = new Set<string>();
    const mine = new Map<number, string>();
    return lines.map(({ name, gymnast }) => {
        const key = name.toLowerCase();
        if (name.length > ALIAS_MAX) return { text: `too long, so it’s left out. Up to ${ALIAS_MAX} letters fit.`, skip: true };
        if (names.has(key)) return { text: 'on your list twice, so the second one is left out.', skip: true };
        names.add(key);
        if (!gymnast) return { text: null, skip: false };
        const full = `${gymnast.firstName} ${gymnast.lastName}`;
        const other = mine.get(gymnast.id) ?? (used.has(gymnast.id) && used.get(gymnast.id)?.toLowerCase() !== key ? used.get(gymnast.id) ?? '' : undefined);
        if (other !== undefined) return { text: other ? `${full} is already ${other}.` : `${full} has already been on a team here.`, skip: false };
        mine.set(gymnast.id, name);
        return { text: null, skip: false };
    });
}
