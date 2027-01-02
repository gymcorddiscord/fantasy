import { useEffect, useMemo, useState } from 'react';
import { api, type Gymnast, type League } from './api';
import { byConference } from './conferences';
import { inPool, inSchools, schoolmate, schoolsLabel, schoolsShort, type PoolLimit } from './draftPool';
import { teamForPick, type DraftState } from './liveDraft';
import { KINDS, needsFacts, useThemeFacts, type ThemeFacts } from './kinds';
import { useRefresh } from './refresh';
import { fetchSchoolSpots, sameSchoolNow, schoolFit, type SchoolSpot } from './sameSchool';
import { supabase } from './supabase';
import { schoolsOf, type Wheel } from './wheel';

/**
 * Theme rounds: every round of a draft has its own theme. Saved in leagues.round_themes, one row for each round
 * (db/migrations/20270416_round_themes.sql). The database checks every pick and trade itself, so keep the two the same.
 */
export interface Round {
    /** The theme, in the same words as a draft pool limit: 'conference:SEC+class:SR'. Missing is anyone. */
    t?: string;
    /** What it's called. */
    n?: string;
    /** On the wheel this round, in a wheelie league. Missing is the same as the rest of the draft. */
    w?: Wheel;
}

/** What rounds with no theme are called. */
export const ANYONE = 'Anyone';
export const roundName = (r: Round | null | undefined) => (r?.t ? r.n || ANYONE : ANYONE);
/** What fits in the database. */
export const NAME_MAX = 40;

export { KINDS };
const ONE: Record<string, string> = { freshmen: 'freshman', 'class:SO': 'sophomore', 'class:JR': 'junior', 'class:SR': 'senior', 'class:5TH': '5th-year', 'events:4': 'all-around', 'events:3': '3-event', 'events:2': '2-event', 'events:1': '1-event' };
const MANY = Object.fromEntries(KINDS.map((k) => [k.value, k.name.toLowerCase()]));

export interface ThemeParts {
    schools: string[];
    /** Values from KINDS. */
    kinds: string[];
    only: number[] | null;
}
export function themeParts(theme: string | undefined): ThemeParts {
    const parts = (theme ?? '').split('+').filter(Boolean);
    const only = parts.find((x) => x.startsWith('only:'));
    return {
        schools: parts.filter((x) => /^(division|conference|school):/.test(x)),
        kinds: parts.filter((x) => x in MANY),
        only: only ? only.slice(5).split(',').filter(Boolean).map(Number) : null
    };
}
export const joinTheme = (p: ThemeParts): string | undefined => [...p.schools, ...KINDS.map((k) => k.value).filter((k) => p.kinds.includes(k)), p.only && p.only.length > 0 && `only:${p.only.join(',')}`].filter(Boolean).join('+') || undefined;

const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** "From Texas or Ohio", "cat or dog mascots": any of these is enough. */
function extraNames(kinds: string[]): string[] {
    const of = (start: string) => kinds.filter((k) => k.startsWith(start)).map((k) => k.slice(start.length));
    const or = (names: string[]) => (names.length < 3 ? names.join(' or ') : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`);
    const [homes, mascots] = [of('home:'), of('mascot:')];
    return [homes.length > 0 && `from ${or(homes)}`, kinds.includes('stayed_home') && 'stayed in-state for college', mascots.length > 0 && `${or(mascots)} mascots`, kinds.includes('same_initials') && 'same first and last initial'].filter((x): x is string => Boolean(x));
}

/** "SEC seniors", "Injured freshmen", "Senior transfers", "Big Ten and SEC", "Seniors from Texas", "SEC, cat mascots". */
export function themeName(theme: string | undefined): string {
    const p = themeParts(theme);
    if (p.only) return 'Host’s picks';
    const extra = extraNames(p.kinds);
    if (extra.length > 0) {
        const rest = joinTheme({ ...p, kinds: p.kinds.filter((k) => extraNames([k]).length === 0) });
        const [first, ...others] = extra;
        const start = !rest ? first.replace(/^./, (c) => c.toUpperCase()) : `${themeName(rest)}${first.startsWith('from ') ? ' ' : ', '}${first}`;
        const whole = [start, ...others].join(', ');
        return whole.length <= NAME_MAX ? whole : `${whole.slice(0, NAME_MAX - 1).trimEnd()}…`;
    }
    if (p.schools.length + p.kinds.length === 0) return ANYONE;
    const has = (k: string) => p.kinds.includes(k);
    const years = p.kinds.filter((k) => k === 'freshmen' || k.startsWith('class:'));
    const events = p.kinds.filter((k) => k.startsWith('events:'));
    // The last word says who they are, and everything else goes in front of it.
    const noun = has('transfers') ? 'transfers' : events.length ? list(events.map((k) => MANY[k])) : years.length ? list(years.map((k) => MANY[k])) : has('elite') ? 'former elites' : [has('injured'), has('abroad'), p.schools.length > 0].filter(Boolean).length > 1 ? 'gymnasts' : '';
    const front = [
        has('injured') && 'injured',
        has('abroad') && 'international',
        has('elite') && noun !== 'former elites' && 'former elite',
        'schools',
        years.length > 0 && (events.length > 0 || has('transfers')) && list(years.map((k) => ONE[k])),
        events.length > 0 && has('transfers') && list(events.map((k) => ONE[k])),
        noun
    ];
    const say = (schools: string) => front.map((x) => (x === 'schools' ? schools : x)).filter(Boolean).join(' ').replace(/^./, (c) => c.toUpperCase());
    const whole = say(schoolsLabel(p.schools));
    if (whole.length <= NAME_MAX) return whole;
    const short = say(schoolsShort(p.schools));
    return short.length <= NAME_MAX ? short : `${short.slice(0, NAME_MAX - 1).trimEnd()}…`;
}

export type { ThemeFacts };

/** Whether a gymnast fits, the same as pool_gymnasts() in the database. */
export function themeTest(theme: string | undefined, facts: ThemeFacts | null): (g: Gymnast) => boolean {
    if (!theme) return () => true;
    const p = themeParts(theme);
    const only = p.only && new Set(p.only);
    const years = p.kinds.flatMap((k) => (k === 'freshmen' ? 'FR' : k.startsWith('class:') ? k.slice(6) : []));
    const events = p.kinds.flatMap((k) => (k.startsWith('events:') ? Number(k.slice(7)) : []));
    // Any of the states is enough, and so is any of the mascots. Everything else has to fit too.
    const known = ['home:', 'mascot:'].map((start) => p.kinds.filter((k) => k.startsWith(start))).filter((any) => any.length > 0);
    known.push(...['transfers', 'abroad', 'elite', 'stayed_home', 'same_initials'].filter((k) => p.kinds.includes(k)).map((k) => [k]));
    const injured = p.kinds.includes('injured');
    return (g) =>
        (!only || only.has(g.id)) &&
        (p.schools.length === 0 || p.schools.some((x) => inSchools(g, x))) &&
        (years.length === 0 || years.includes((g.classYear ?? '').toUpperCase().replace(/^R-/, ''))) &&
        (events.length === 0 || events.includes([g.eventAverages.vault, g.eventAverages.bars, g.eventAverages.beam, g.eventAverages.floor].filter((x) => x !== null).length)) &&
        (!injured || g.injuryStatus !== 'healthy') &&
        known.every((any) => any.some((k) => facts?.[k]?.has(g.id)));
}

export { useThemeFacts };

export interface ThemeCount {
    gymnasts: number;
    schools: number;
}
/** How many in this league's draft pool fit. */
export function countTheme(theme: string | undefined, pool: Gymnast[], facts: ThemeFacts | null): ThemeCount {
    const who = theme ? pool.filter(themeTest(theme, facts)) : pool;
    return { gymnasts: who.length, schools: new Set(who.map((g) => g.team.id)).size };
}
const waits = (theme: string | undefined, facts: ThemeFacts | null) => !facts && needsFacts(themeParts(theme).kinds);

/** One row for each round, whatever the number of rounds was when the host picked them. */
export const fitRounds = (rounds: Round[], size: number): Round[] => Array.from({ length: size }, (_, i) => rounds[i] ?? {});

/** How to save them, or null when no round has a theme. Without a wheel, rounds have none either. */
export function savedRounds(rounds: Round[], size: number, wheel: Wheel | null): Round[] | null {
    const rows = fitRounds(rounds, size).map((r) => ({ ...(r.t && { t: r.t, n: (r.n || themeName(r.t)).slice(0, NAME_MAX) }), ...(wheel && r.w && { w: r.w }) }));
    return rows.some((r) => r.t) ? rows : null;
}

export interface RoundCheck extends ThemeCount {
    /** Still loading what it takes to count them. */
    waiting: boolean;
    /** Nobody in the draft pool fits, so this can't be saved. */
    nobody: boolean;
    /** Teams could run out, because other rounds with the same theme use them up too. */
    few: boolean;
}
export function checkRounds(rounds: Round[], pool: Gymnast[] | null, facts: ThemeFacts | null, teams: number): RoundCheck[] {
    const seen = new Map<string, ThemeCount>();
    const uses = new Map<string, number>();
    for (const r of rounds) if (r.t) uses.set(r.t, (uses.get(r.t) ?? 0) + 1);
    return rounds.map(({ t }) => {
        if (!pool || waits(t, facts)) return { gymnasts: 0, schools: 0, waiting: true, nobody: false, few: false };
        const c = seen.get(t ?? '') ?? countTheme(t, pool, facts);
        seen.set(t ?? '', c);
        return { ...c, waiting: false, nobody: Boolean(t) && c.gymnasts === 0, few: Boolean(t) && c.gymnasts > 0 && c.gymnasts < teams * ((uses.get(t!) ?? 1) + 1) };
    });
}

/** Themes for the rounds that don't have one, in a new mix each time. Only ones with plenty of gymnasts and that leave someone out. */
export function fillRounds(rounds: Round[], pool: Gymnast[], facts: ThemeFacts | null, teams: number, random: () => number = Math.random): Round[] {
    const used = new Set(rounds.flatMap((r) => r.t ?? []));
    const good = (t: string) => {
        if (used.has(t) || waits(t, facts)) return false;
        const n = countTheme(t, pool, facts).gymnasts;
        return n >= teams * 3 && n < pool.length * 0.9;
    };
    const mixed = <T,>(xs: T[]) => xs.map((x) => [random(), x] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    const conferences = [...new Set(pool.map((g) => g.team.conference))].filter((c): c is string => Boolean(c) && c !== 'Independent').sort(byConference).map((c) => `conference:${c}`);
    const kinds = KINDS.map((k) => k.value).filter((k) => k !== 'injured');
    const schools = schoolsOf(pool).map((t) => `school:${t.shortName}`);
    // Division I is most of any draft pool, so it's hardly a theme.
    const main = mixed([...kinds, ...conferences, 'division:II', 'division:III'].filter(good));
    const open = rounds.filter((r) => !r.t).length;
    const themes = main.length >= open ? main : [...main, ...mixed(schools.filter(good))];
    let i = 0;
    return rounds.map((r) => {
        if (r.t || i >= themes.length) return r;
        const t = themes[i++];
        return { ...r, t, n: themeName(t) };
    });
}

// ---------- During a draft ----------

type Themed = Pick<DraftState, 'teams' | 'order' | 'themes' | 'themesSpun' | 'themesOwn' | 'themeOrder' | 'wheel' | 'phase'>;

/** Who decides the themes: the host puts the rounds in order, one spin a round for everyone, or a spin on every turn for your own. */
export type ThemesBy = 'set' | 'spun' | 'own';
export const themesBy = (x: { themesSpun?: boolean; themesOwn?: boolean }): ThemesBy => (x.themesOwn ? 'own' : x.themesSpun ? 'spun' : 'set');

/** Which round pick `n` is in, counting from 0. */
export const roundOf = (s: Pick<DraftState, 'teams'>, n: number) => Math.floor(n / Math.max(1, s.teams.length));
/** Which row of the themes pick `n` has, or null when nobody has spun for it yet. `themeOrder` has a row for each round, or for each pick when everyone spins for their own. */
export const rowOf = (s: Pick<Themed, 'teams' | 'themesSpun' | 'themesOwn' | 'themeOrder'>, n: number): number | null => (s.themesOwn ? s.themeOrder?.[n] ?? null : s.themesSpun ? s.themeOrder?.[roundOf(s, n)] ?? null : roundOf(s, n));
/** The theme pick `n` has to fit. Null when the league has no themes, or nobody has spun for this one yet. */
export function themeAt(s: Themed, n: number): Round | null {
    const row = s.themes ? rowOf(s, n) : null;
    return row === null ? null : s.themes?.[row] ?? {};
}
/** Whoever is up has to spin for a theme first. */
export const unspun = (s: Themed, n: number) => Boolean(s.themes && (s.themesSpun || s.themesOwn)) && rowOf(s, n) === null;
/** What's on the wheel for pick `n`. */
export const wheelAt = (s: Themed, n: number): Wheel | null => (!s.wheel || !s.themes || s.phase === 'lobby' ? s.wheel ?? null : unspun(s, n) ? null : themeAt(s, n)?.w ?? s.wheel);
/** A gymnast wheel in every round, so nobody needs a draft list. */
export const listless = (s: Pick<Themed, 'wheel' | 'themes'>) => Boolean(s.wheel) && (s.themes ? s.themes.every((r) => (r.w ?? s.wheel) === 'gymnast') : s.wheel === 'gymnast');
/** What the "How it works" pop-ups say about the wheel. Any round with a school wheel is a reason to make a draft list. */
export function guideWheel(s: Pick<Themed, 'wheel' | 'themes'>): { wheel: Wheel | null; mixed: boolean } {
    if (!s.wheel || !s.themes) return { wheel: s.wheel ?? null, mixed: false };
    const kinds = new Set(s.themes.map((r) => r.w ?? s.wheel));
    return { wheel: listless(s) ? 'gymnast' : 'school', mixed: kinds.size > 1 };
}
/** Rows this team has spun up to and including pick `n`, by the pick, in a league where everyone spins for their own. */
export const ownRows = (s: Themed, teamId: number, n: number): { n: number; row: number }[] => (s.themeOrder ?? []).slice(0, n + 1).flatMap((row, i) => (s.teams.length > 0 && teamForPick(s, i).id === teamId ? [{ n: i, row }] : []));
/** What's on the wheel for pick `n`: rows nobody has had yet, or that this team hasn't. */
export function rowsLeft(s: Themed, n: number): number[] {
    const had = !s.themesOwn ? s.themeOrder ?? [] : s.teams.length === 0 ? [] : ownRows(s, teamForPick(s, n).id, n - 1).map((x) => x.row);
    return (s.themes ?? []).map((_, i) => i).filter((i) => !had.includes(i));
}

/** Everyone who fits each theme, by its text. */
export type ThemeFits = ReadonlyMap<string, ReadonlySet<number>>;
export interface RoundInfo {
    fits: ThemeFits;
    /** Themes in the order they were spun, in a league where a wheel picks them. */
    order: number[];
    /** The round each rostered gymnast is in, counting from 1. */
    rounds: ReadonlyMap<number, number>;
    /** Teams that replaced someone in the injury draft: who they have, and who can't come back to them. */
    gone?: { has: number[]; ids: number[] }[];
}
const readInfo = (v: { fits: Record<string, number[]>; order: number[]; rounds: Record<string, number>; gone?: RoundInfo['gone'] } | null): RoundInfo | null =>
    v && { fits: new Map(Object.entries(v.fits).map(([t, ids]) => [t, new Set(ids)])), order: v.order ?? [], rounds: new Map(Object.entries(v.rounds).map(([g, r]) => [Number(g), r])), gone: v.gone };
export async function fetchRoundInfo(leagueId: number): Promise<RoundInfo | null> {
    const { data, error } = await supabase.rpc('round_themes_league', { p_league: leagueId });
    if (error) throw error;
    return readInfo(data);
}
/** Null while loading, and in leagues without theme rounds. The database still checks every pick if it never loads. `again` changes when it's time for a new look. */
export function useRoundInfo(leagueId: number | null | undefined, on: boolean, again: unknown = null): RoundInfo | null {
    const [info, setInfo] = useState<RoundInfo | null>(null);
    const [tries, setTries] = useState(0);
    useEffect(() => {
        if (!on || !leagueId) return;
        let gone = false;
        let timer = 0;
        fetchRoundInfo(leagueId).then(
            (x) => !gone && setInfo(x),
            () => !gone && tries < 5 && (timer = window.setTimeout(() => setTries((n) => n + 1), 4000))
        );
        return () => {
            gone = true;
            window.clearTimeout(timer);
        };
    }, [leagueId, on, again, tries]);
    useRefresh(async () => {
        if (on && leagueId) setInfo(await fetchRoundInfo(leagueId));
    });
    return on ? info : null;
}

/** Who a team can add in a round, or null for anyone: no theme, or nobody who fits is left for them, not counting anyone out for the season. */
export function openTo(theme: string | undefined, fits: ThemeFits | null, free: Gymnast[]): ReadonlySet<number> | null {
    const who = theme ? fits?.get(theme) : undefined;
    return who && free.some((g) => who.has(g.id) && g.injuryStatus !== 'long_term') ? who : null;
}

/** The matching in theme_plan(): which round each of `adds` would go into, or null when they can't all fit. `rounds` are the open spots and who fits them. */
export function planRounds(adds: number[], rounds: { round: number; who: ReadonlySet<number> | null }[]): number[] | null {
    const owner: (number | null)[] = rounds.map(() => null);
    const place = (add: number, seen: Set<number>): boolean =>
        rounds.some((r, i) => {
            if (seen.has(i) || (r.who && !r.who.has(adds[add]))) return false;
            seen.add(i);
            if (owner[i] !== null && !place(owner[i]!, seen)) return false;
            owner[i] = add;
            return true;
        });
    for (let a = 0; a < adds.length; a++) if (!place(a, new Set())) return null;
    return adds.map((_, a) => rounds[owner.indexOf(a)].round);
}

/** Everything needed to say which trades fit the rounds. */
export interface RoundTrades {
    themes: Round[];
    spun: boolean;
    /** Every team spun for its own, so a spot has a theme and no round. */
    own?: boolean;
    info: RoundInfo;
    /** Everyone nobody has, in this league's draft pool. */
    free: Gymnast[];
    limit: PoolLimit;
}
/** This round's theme after the draft. A round added later was never on the wheel, so it has the row at the end. */
export const themeOfRound = (t: Pick<RoundTrades, 'themes' | 'spun' | 'info'>, round: number): Round => t.themes[t.spun ? t.info.order[round - 1] ?? round - 1 : round - 1] ?? {};

/** The spots a team has open once `drops` are gone, each with who fits it. */
export function openSpots(t: RoundTrades, team: Gymnast[], drops: ReadonlySet<number>) {
    const staying = team.filter((g) => !drops.has(g.id));
    const held = new Set(staying.map((g) => t.info.rounds.get(g.id)));
    const gone = t.info.gone?.find((x) => team.some((g) => x.has.includes(g.id)))?.ids ?? [];
    const free = t.free.filter((g) => !gone.includes(g.id) && !schoolmate(t.limit, g, staying));
    const from = new Set([...drops].map((id) => t.info.rounds.get(id)));
    return t.themes
        .map((_, i) => i + 1)
        .filter((r) => !held.has(r))
        .sort((a, b) => Number(from.has(b)) - Number(from.has(a)) || a - b)
        .map((round) => ({ round, theme: themeOfRound(t, round), who: openTo(themeOfRound(t, round).t, t.info.fits, free) }));
}

/** What the trade pages ask about a league where a replacement has to fit something: the theme of a round, or a school (lib/sameSchool.ts). */
export interface TradeFit {
    by: 'theme' | 'school';
    /** What a replacement has to fit, in words. */
    rule: string;
    /** "Round 3: SEC seniors", or "Theme: SEC seniors" where every team spun for its own, for someone who's on a team. */
    spot: (g: Gymnast) => string | null;
    /** Who could join this team once `drops` are gone, one at a time. Null for anyone. */
    takers: (team: Gymnast[], drops: Gymnast[]) => ReadonlySet<number> | null;
    /** Whether all of them can join together. */
    fits: (adds: Gymnast[], team: Gymnast[], drops: Gymnast[]) => boolean;
}
export function tradeFit(t: RoundTrades): TradeFit {
    const open = (team: Gymnast[], drops: Gymnast[]) => openSpots(t, team, new Set(drops.map((g) => g.id)));
    return {
        by: 'theme',
        rule: themeTrades(t.own ? 'own' : 'set'),
        spot: (g) => {
            const round = t.info.rounds.get(g.id);
            return round ? `${t.own ? 'Theme' : `Round ${round}`}: ${roundName(themeOfRound(t, round))}` : null;
        },
        takers: (team, drops) => {
            const all = new Set<number>();
            for (const s of open(team, drops)) {
                if (!s.who) return null;
                s.who.forEach((id) => all.add(id));
            }
            return all;
        },
        fits: (adds, team, drops) => {
            const spots = open(team, drops);
            // More gymnasts than spots is for the roster size to say.
            return adds.length > spots.length || planRounds(adds.map((g) => g.id), spots) !== null;
        }
    };
}
/** The open spots that need someone from a school. Null while loading, and in other leagues. `again` changes when it's time for a new look. */
function useSchoolSpots(leagueId: number | undefined, on: boolean, again: unknown): SchoolSpot[] | null {
    const [spots, setSpots] = useState<SchoolSpot[] | null>(null);
    useEffect(() => {
        if (!on || !leagueId) return;
        let gone = false;
        fetchSchoolSpots(leagueId).then((x) => !gone && setSpots(x), () => {});
        return () => {
            gone = true;
        };
    }, [leagueId, on, again]);
    return on ? spots : null;
}

/** Null in leagues without theme rounds or a school wheel, and while it loads. The database checks every trade itself. */
export function useTradeFit(league: Pick<League, 'id' | 'roundThemes' | 'themesSpun' | 'themesOwn' | 'rosterSize' | 'tradeMode' | 'draftStyle' | 'tradeWheel' | 'draftWheel' | 'aliasMode' | 'placeholders'> | null | undefined, rostered: ReadonlyMap<number, number | { leagueMemberId: number }>, limit: PoolLimit): TradeFit | null {
    const themes = useRounds(league);
    const school = Boolean(league && sameSchoolNow(league));
    const spots = useSchoolSpots(league?.id, school, rostered);
    const info = useRoundInfo(league?.id, Boolean(themes), rostered);
    const [everyone, setEveryone] = useState<Gymnast[] | null>(null);
    useEffect(() => {
        if (!themes && !school) return;
        let gone = false;
        api.gymnasts({}).then((r) => !gone && setEveryone(r.gymnasts), () => {});
        return () => {
            gone = true;
        };
    }, [Boolean(themes) || school]);
    return useMemo(() => {
        if (!everyone) return null;
        const free = () => everyone.filter((g) => !rostered.has(g.id) && inPool(g, limit));
        if (themes && info) return tradeFit({ themes, spun: Boolean(league?.themesSpun), own: Boolean(league?.themesOwn), info, limit, free: free() });
        if (!school || !spots) return null;
        const teamOf = (id: number) => {
            const at = rostered.get(id);
            return typeof at === 'object' ? at.leagueMemberId : at;
        };
        return schoolFit({ spots, teamOf, size: league!.rosterSize, limit, free: free() });
    }, [themes, info, school, spots, everyone, rostered, limit, league?.rosterSize, league?.themesSpun, league?.themesOwn]);
}

/** True because these leagues always use the rotating order. The database sets it (20270428_themes_rotate.sql). */
export const WHO_SPINS = 'Each round starts with a different person, and that person spins the theme.';
/** The two kinds of theme rounds. Use these words everywhere. Each also works with a wheel for schools or gymnasts. */
export const YOU_PICK = 'You pick a theme for each round';
export const HOST_PICKS = 'The league host picks a theme for each round';
export const WHEEL_PICKS = 'A wheel picks each round’s theme';
/** What everyone reads about theme rounds, before joining and in League info. */
export const ROUNDS_RULE = {
    set: `${HOST_PICKS}, and everyone gets a gymnast who fits it.`,
    spun: `${WHEEL_PICKS}, and everyone gets a gymnast who fits it. ${WHO_SPINS}`,
    own: 'On every turn, you spin a wheel for a theme and pick someone who fits it. Every team gets each theme once, in its own random order.'
};
export const roundsRule = (by: ThemesBy) => ROUNDS_RULE[by];
export const ROUNDS_TRADES = 'When a gymnast leaves a team, her replacement takes over her round and has to fit its theme.';
export const OWN_TRADES = 'When a gymnast leaves a team, her replacement has to fit the same theme.';
export const themeTrades = (by: ThemesBy) => (by === 'own' ? OWN_TRADES : ROUNDS_TRADES);

/** Memoized for a page: which rows a league has, with none for leagues without themes. Teams can get smaller after the draft, and then the last rounds stay. */
export const useRounds = (league: { roundThemes: Round[] | null; rosterSize: number } | null | undefined) => useMemo(() => (league?.roundThemes ? fitRounds(league.roundThemes, Math.max(league.rosterSize, league.roundThemes.length)) : null), [league?.roundThemes, league?.rosterSize]);
