/**
 * Data access layer, backed directly by Supabase (Postgres + PostgREST) —
 * no custom backend. Auth lives in AuthContext; this file covers reads of
 * public catalog data and feedback submission.
 */
import type { LeagueFormat, PlacedBy } from './groups';
import { supabase } from './supabase';
import type { Round } from './roundThemes';
import { factsFor } from './kinds';
import type { Wheel } from './wheel';
import { Category, MetricSet } from './scoreMetrics';
import { rankBySearch } from './search';

export interface User {
    id: string;
    email: string | null;
    displayName: string;
    /** Their Discord photo, on Discord's servers. */
    photoUrl: string | null;
    role: 'player' | 'scorer' | 'admin' | string;
    /** When they first logged in. */
    createdAt: string | null;
}

export type Division = 'Div I' | 'Div II' | 'Div III';

export interface NcaaTeam {
    id: number;
    slug: string;
    name: string;
    shortName: string;
    conference: string | null;
    color: string | null;
    division: Division | null;
    logoUrl: string | null;
}

export type InjuryStatus = 'healthy' | 'short_term' | 'long_term';

/** The season that eventAverages and seasonAverage come from. */
export const AVERAGES_SEASON = 2026;

export interface Gymnast {
    id: number;
    firstName: string;
    lastName: string;
    classYear: string | null;
    events: {
        vault: boolean;
        bars: boolean;
        beam: boolean;
        floor: boolean;
        allAround: boolean;
    };
    eventAverages: {
        vault: number | null;
        bars: number | null;
        beam: number | null;
        floor: number | null;
    };
    // Official NCAA National Qualifying Score — 2026 regular-season
    // snapshot scraped from roadtonationals.com, null where not yet
    // calculable (needs >=3 home + >=3 away scores) or no catalog match.
    eventNqs: {
        vault: number | null;
        bars: number | null;
        beam: number | null;
        floor: number | null;
    };
    aaNqs: number | null;
    seasonAverage: number | null;
    injuryStatus: InjuryStatus;
    injuryNote: string | null;
    /** She's not on her school's roster anymore. */
    leftSchool?: boolean;
    team: NcaaTeam;
}

export type DraftStyle = 'previously_drafted' | 'autodraft' | 'live';
export type DraftOrder = 'snake' | 'rotating' | 'fixed';
/** 'no_trades' is host-approved trades (its first name); 'none' is a league where teams can't trade at all. */
export type TradeMode = 'no_trades' | 'waiver' | 'none';
/** Who goes first in waivers each week. WaiverPriority is only about the rounds within one run. */
export type WaiverFirst = 'snake' | 'rotating' | 'standings';
export type WaiverPriority = 'reverse_snake' | 'reverse_rotating' | 'reverse_fixed';
export type LeagueIcon =
    | 'books'
    | 'butterfly'
    | 'coins'
    | 'confetti'
    | 'crown'
    | 'dice-three'
    | 'evergreen-tree'
    | 'exam'
    | 'fast-forward'
    | 'fire'
    | 'gift'
    | 'globe'
    | 'graduation-cap'
    | 'hand-peace'
    | 'magic-wand'
    | 'medal'
    | 'moon-stars'
    | 'music-notes'
    | 'palette'
    | 'paw-print'
    | 'shooting-star'
    | 'snowflake'
    | 'sparkle'
    | 'star'
    | 'student'
    | 'trophy'
    | 'unicorn'
    | 'yin-yang'
    | 'acc'
    | 'bars'
    | 'beam'
    | 'floor'
    | 'big-12'
    | 'big-ten'
    | 'gem'
    | 'hair-bow'
    | 'heart'
    | 'leotard'
    | 'lightning'
    | 'perfect-10'
    | 'rainbow'
    | 'sec'
    | 'vault'
    | 'ferris-wheel'
    | 'boxing-glove'
    | 'detective'
    | 'map-pin'
    | 'checklist'
    | 'pennant'
    | 'cat'
    | 'dog'
    | 'speedy-snail'
    | 'castle';

export interface League {
    id: number;
    name: string;
    /** Only filled in for the league's host. */
    joinCode: string | null;
    commissionerId: string;
    rosterSize: number;
    upCount: number;
    countScore: number;
    injuryTradesAllowed: boolean;
    injuryTradeTiming: 'as_it_happens' | 'draft';
    lateRosterAdds: boolean;
    manualInjuryTrades: boolean;
    seasonEndingOnly: boolean;
    /** In a waiver league that takes requests: any reason is fine, not just injuries. */
    anyReasonSwaps: boolean;
    /** First week waivers count for. 2 means trade lists open when Week 1 locks. */
    waiverStartWeek: number;
    regularSeasonTrades: boolean;
    otherTradeRules: string | null;
    themeText: string | null;
    draftStyle: DraftStyle;
    /** A live draft with turns that last hours. draftStyle is 'live' too. */
    slowDraft: boolean;
    /** Slow drafts: the host's own time for each pick. Null: the site works it out. */
    slowSeconds: number | null;
    /** Slow drafts: it starts once every spot is taken. autodraftStartAt is null until then. */
    startWhenFull: boolean;
    /** A wheelie draft (lib/wheel.ts), live or slow. */
    draftWheel: Wheel | null;
    /** That wheel leaves out injured gymnasts and anyone who sat out last season. */
    wheelReadyOnly: boolean;
    /** What every team must have one of, as in lib/everyTeam.ts. Null in other leagues. */
    everyTeam: string[] | null;
    /** Theme rounds (lib/roundThemes.ts): one row for each round. Null without them. */
    roundThemes: Round[] | null;
    /** Whoever is first in a round spins a wheel for its theme. Otherwise the rows go in order. */
    themesSpun: boolean;
    /** For a league that drafted somewhere else: how teams add a gymnast. Ask `spinsForTrades()` in lib/tradeSpin.ts or `sameSchool()` in lib/sameSchool.ts, which know about site drafts too. */
    tradeWheel: Wheel | null;
    /** Everyone spins for a theme of their own on every turn, and every team gets each row once. Never with the one above or a wheel. */
    themesOwn: boolean;
    draftOrder: DraftOrder | null;
    /** The site draws which team picks first when the autodraft runs. */
    randomDraftOrder: boolean;
    autodraftStartAt: string | null;
    tradeMode: TradeMode;
    waiverProcessDay: string | null;
    waiverPriority: WaiverPriority | null;
    waiverFirst: WaiverFirst;
    leagueIcon: LeagueIcon;
    autodraftCompletedAt: string | null;
    /** The host's team limit, or null for the site-wide one. */
    maxTeams: number | null;
    /** Teams with no lineup 3 weeks in a row are removed (never in a league without trades, or in Versus and Duel). */
    removeInactive: boolean;
    /** The season week this league starts in. */
    firstWeek: number;
    /** The league's first week is practice and each team's lowest week after it is dropped. Hosts can't change it. */
    practiceAndDrop: boolean;
    /** Stats are hidden on the draft pages until the draft ends (lib/hardMode.ts). */
    hardMode: boolean;
    /** Live drafts: the bot posts every round's picks in the league's Discord channel. */
    postPicks: boolean;
    /** Players draft aliases (lib/aliases.ts). 'host': the host says who each one is. 'site': the site matches them at random when the draft ends. */
    aliasMode: 'host' | 'site' | null;
    /** Who can be drafted: null is everyone, 'freshmen', or 'conference:SEC' (lib/draftPool.ts). */
    poolLimit: string | null;
    /** For drafts held elsewhere: open roster spots show as "Placeholder", and nobody can add or drop gymnasts themselves. */
    placeholders: boolean;
    /** Duel: partners can swap one gymnast for another, once a week. */
    partnerSwaps: boolean;
    /** Every team for itself, two sides, or teams of two (lib/groups.ts). */
    format: LeagueFormat;
    /** Versus only: what the two sides are called. */
    sideNames: string[] | null;
    /** How teams get a side or a partner. */
    placedBy: PlacedBy;
}

export interface InvitedLeague extends League {
    partner: number | null;
}

export interface LeagueMembership {
    id: number;
    leagueId: number;
    userId: string;
    teamName: string;
    teamColor1: string | null;
    teamColor2: string | null;
    /** False for a league host who runs the league without a team of their own. */
    isPlaying: boolean;
    /** The league host picked the team name, so only the host can change it. */
    nameLocked: boolean;
    /** Nobody else is in the league. */
    alone: boolean;
    /** Every spot is taken. Only right for the league's host, who may not have a team themselves. */
    full: boolean;
    league: League;
}

/** Thrown by `joinLeague` for the two spec'd unique-constraint conflicts, so pages can render the exact matching error copy without parsing Postgres error text themselves. */
export class JoinLeagueError extends Error {
    constructor(public reason: 'already_member' | 'team_name_taken' | 'full' | 'removed' | 'side_full', message: string) {
        super(message);
        this.name = 'JoinLeagueError';
    }
}

/** The league row saved but the host's own membership didn't. Carries the league, so trying again finishes it instead of making a second one. */
export class LeagueTeamNotSavedError extends Error {
    constructor(public league: League) {
        super("The league was saved, but the host's team wasn't.");
        this.name = 'LeagueTeamNotSavedError';
    }
}

export type EventFilter = 'vault' | 'bars' | 'beam' | 'floor' | 'aa';


function toNcaaTeam(row: any): NcaaTeam {
    return {
        id: row.id,
        slug: row.slug,
        name: row.name,
        shortName: row.short_name,
        conference: row.conference,
        color: row.primary_color,
        division: row.division,
        logoUrl: row.logo_url
    };
}

function toLeague(row: any, joinCode: string | null = null): League {
    return {
        id: row.id,
        name: row.name,
        joinCode,
        commissionerId: row.commissioner_id,
        rosterSize: row.roster_size,
        upCount: row.up_count,
        countScore: row.count_score,
        injuryTradesAllowed: row.injury_trades_allowed,
        injuryTradeTiming: row.injury_trade_timing,
        lateRosterAdds: row.late_roster_adds,
        manualInjuryTrades: row.manual_injury_trades,
        seasonEndingOnly: row.season_ending_only,
        anyReasonSwaps: row.any_reason_swaps ?? false,
        waiverStartWeek: row.waiver_start_week ?? 2,
        regularSeasonTrades: row.regular_season_trades,
        otherTradeRules: row.other_trade_rules,
        themeText: row.theme_text,
        draftStyle: row.draft_style,
        draftOrder: row.draft_order,
        randomDraftOrder: row.random_draft_order ?? false,
        autodraftStartAt: row.autodraft_start_at,
        tradeMode: row.trade_mode,
        waiverProcessDay: row.waiver_process_day,
        waiverPriority: row.waiver_priority,
        waiverFirst: row.waiver_first ?? 'standings',
        leagueIcon: row.league_icon,
        autodraftCompletedAt: row.autodraft_completed_at ?? null,
        maxTeams: row.max_teams ?? null,
        removeInactive: row.remove_inactive ?? true,
        firstWeek: row.first_week ?? 1,
        practiceAndDrop: row.practice_and_drop ?? true,
        poolLimit: row.pool_limit ?? null,
        hardMode: row.hard_mode === true,
        postPicks: row.post_picks === true,
        aliasMode: row.alias_mode ?? null,
        placeholders: row.placeholders === true,
        partnerSwaps: row.partner_swaps ?? true,
        format: row.format ?? 'solo',
        sideNames: row.side_names ?? null,
        placedBy: row.placed_by ?? 'players',
        slowDraft: row.slow_draft === true,
        slowSeconds: row.slow_seconds ?? null,
        startWhenFull: row.start_when_full === true,
        draftWheel: row.draft_wheel ?? null,
        wheelReadyOnly: row.wheel_ready_only === true,
        everyTeam: row.every_team ?? null,
        roundThemes: row.round_themes ?? null,
        themesSpun: row.themes_spun === true,
        tradeWheel: row.trade_wheel ?? null,
        themesOwn: row.themes_own === true
    };
}

// `!inner` is safe unconditionally — gymnasts.ncaa_team_id is NOT NULL, so
// it behaves like a normal join here, and it's required (not just safe)
// wherever a caller filters by ncaa_teams.slug/division (PostgREST only
// supports filtering an embedded resource when it's an inner join).
export const GYMNAST_SELECT = `
    id, first_name, last_name, class_year,
    competes_vault, competes_bars, competes_beam, competes_floor, is_all_around,
    vault_avg, bars_avg, beam_avg, floor_avg, season_average,
    vault_nqs, bars_nqs, beam_nqs, floor_nqs, aa_nqs,
    injury_status, injury_note, active,
    ncaa_teams!inner ( id, slug, name, short_name, conference, primary_color, division, logo_url )
`;

export function toGymnast(g: any): Gymnast {
    return {
        id: g.id,
        firstName: g.first_name,
        lastName: g.last_name,
        classYear: g.class_year,
        events: {
            vault: g.competes_vault,
            bars: g.competes_bars,
            beam: g.competes_beam,
            floor: g.competes_floor,
            allAround: g.is_all_around
        },
        eventAverages: {
            vault: g.vault_avg,
            bars: g.bars_avg,
            beam: g.beam_avg,
            floor: g.floor_avg
        },
        eventNqs: {
            vault: g.vault_nqs,
            bars: g.bars_nqs,
            beam: g.beam_nqs,
            floor: g.floor_nqs
        },
        aaNqs: g.aa_nqs,
        seasonAverage: g.season_average,
        injuryStatus: g.injury_status,
        injuryNote: g.injury_note,
        leftSchool: g.active === false,
        team: toNcaaTeam(g.ncaa_teams)
    };
}

// Invite codes of the leagues this person hosts. A code never changes, so each is fetched once.
const inviteCodes = new Map<number, string>();

/** For a league this person just stopped hosting. */
export const forgetInviteCode = (leagueId: number) => void inviteCodes.delete(leagueId);

/** toMembership, plus the invite code when the membership is the league host's own. */
async function withInviteCodes(rows: any[]): Promise<LeagueMembership[]> {
    if (rows.some((r) => r.leagues.commissioner_id === r.user_id && !inviteCodes.has(r.league_id))) {
        // Without the code the page still works; it just can't offer the invite link.
        const { data } = await supabase.rpc('my_invite_codes');
        for (const c of data ?? []) inviteCodes.set(c.league_id, c.join_code);
    }
    return Promise.all(rows.map(readMembership));
}

/** toMembership, once the league's draft pool can be worked out. */
async function readMembership(row: any): Promise<LeagueMembership> {
    await factsFor([row.leagues.pool_limit]);
    return toMembership(row);
}

function toMembership(row: any): LeagueMembership {
    const members: number | undefined = row.leagues.league_members?.[0]?.count;
    // A host who isn't playing is counted too, but takes no spot.
    const teams = (members ?? 0) - (row.is_playing === false ? 1 : 0);
    return {
        id: row.id,
        leagueId: row.league_id,
        userId: row.user_id,
        teamName: row.team_name,
        teamColor1: row.team_color_1,
        teamColor2: row.team_color_2,
        isPlaying: row.is_playing !== false,
        nameLocked: row.name_locked === true,
        alone: (members ?? 2) <= 1,
        full: teams >= (row.leagues.max_teams ?? 50),
        league: toLeague(row.leagues, inviteCodes.get(row.league_id))
    };
}

/** Placeholder team name on a host-only membership; never shown as a team. */
export const HOST_ONLY_TEAM_NAME = 'League host';

// Named one by one because browsers can't read the invite code (join_code). A new column the site reads goes here.
const LEAGUE_COLUMNS = `
    id, name, commissioner_id, roster_size, up_count, count_score, injury_trades_allowed, injury_trade_timing,
    late_roster_adds, manual_injury_trades, season_ending_only, regular_season_trades, other_trade_rules, theme_text,
    draft_style, draft_order, random_draft_order, autodraft_start_at, autodraft_completed_at, trade_mode,
    waiver_process_day, waiver_priority, waiver_first, league_icon, max_teams, any_reason_swaps, waiver_start_week, remove_inactive,
    first_week, practice_and_drop, pool_limit, hard_mode, post_picks, placeholders, format, side_names, placed_by,
    slow_draft, slow_seconds, start_when_full, partner_swaps, draft_wheel, wheel_ready_only, every_team, round_themes, themes_spun, themes_own, alias_mode, trade_wheel
`;

const MEMBERSHIP_SELECT = `id, league_id, user_id, team_name, team_color_1, team_color_2, is_playing, name_locked, my_order, leagues (${LEAGUE_COLUMNS}, league_members (count))`;

// No 0/O/1/I — avoids ambiguous characters in a code someone has to read
// off a screen or type out.
const JOIN_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomJoinCode(): string {
    // 32 letters divide 256 evenly, so every letter is equally likely.
    return Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => JOIN_CODE_ALPHABET[n % JOIN_CODE_ALPHABET.length]).join('');
}

// PostgREST caps a single request at 1000 rows, so big reads go in pages.
const DB_PAGE = 1000;

/**
 * Reads every page of a query. The first `expectedPages` go out together
 * instead of one after another; any beyond that follow only if needed. The
 * query must have a unique sort order, or rows could repeat or go missing
 * between pages.
 */
export async function fetchAllPages(
    page: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: unknown }>,
    expectedPages: number
): Promise<any[]> {
    const load = async (i: number) => {
        const { data, error } = await page(i * DB_PAGE, (i + 1) * DB_PAGE - 1);
        if (error) throw error;
        return data ?? [];
    };
    const pages = await Promise.all(Array.from({ length: expectedPages }, (_, i) => load(i)));
    while (pages[pages.length - 1].length === DB_PAGE) pages.push(await load(pages.length));
    return pages.flat();
}

// The gymnast pool rarely changes, so pages share one copy for a few minutes.
const POOL_MAX_AGE_MS = 5 * 60 * 1000;
let pool: { at: number; rows: Promise<Gymnast[]> } | null = null;

function gymnastPool(): Promise<Gymnast[]> {
    if (pool && Date.now() - pool.at < POOL_MAX_AGE_MS) return pool.rows;
    const rows = fetchAllPages(
        (from, to) =>
            supabase.from('gymnasts').select(GYMNAST_SELECT).eq('active', true).order('last_name').order('id').range(from, to),
        2
    ).then((r) => r.map(toGymnast));
    const entry = { at: Date.now(), rows };
    pool = entry;
    // A failed load must not be remembered.
    rows.catch(() => {
        if (pool === entry) pool = null;
    });
    return rows;
}

/** Call after changing a gymnast, so the next read is fresh. */
export function forgetGymnastPool() {
    pool = null;
}

/** For a swipe down to refresh: the next read is fresh, unless the copy is under a minute old. It's one of the bigger downloads. */
export function refreshGymnastPool() {
    if (pool && Date.now() - pool.at > 60_000) pool = null;
}

/** Narrows the pool. With a search, best matches come first; equal matches keep the order they came in. */
export function filterGymnasts(
    all: Gymnast[],
    params: { teams?: string[]; divisions?: Division[]; search?: string; event?: EventFilter }
): Gymnast[] {
    const kept = all.filter((g) => {
        if (params.teams?.length && !params.teams.includes(g.team.slug)) return false;
        if (params.divisions?.length && !(g.team.division && params.divisions.includes(g.team.division))) return false;
        return !params.event || g.events[params.event === 'aa' ? 'allAround' : params.event];
    });
    return rankBySearch(kept, params.search ?? '');
}

const METRIC_COLUMNS =
    'gymnast_id, event, average_score, median_score, most_recent_score, high_score, avg_home_score, avg_away_score, rolling3_score';

let regularEvents: Promise<Set<string>> | null = null;
let everyonesMetrics: Promise<Record<number, Record<Category, MetricSet>>> | null = null;

function toMetrics(rows: any[]): Record<number, Record<Category, MetricSet>> {
    const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
    const result: Record<number, Record<Category, MetricSet>> = {};
    for (const row of rows) {
        const set: MetricSet = {
            average: num(row.average_score),
            median: num(row.median_score),
            mostRecent: num(row.most_recent_score),
            high: num(row.high_score),
            avgHome: num(row.avg_home_score),
            avgAway: num(row.avg_away_score),
            rolling3: num(row.rolling3_score)
        };
        (result[row.gymnast_id] ??= {} as Record<Category, MetricSet>)[row.event as Category] = set;
    }
    return result;
}

/** The signed-in user's id from the saved session, without a trip to the auth server. The database checks every read and write itself. */
async function sessionUser(): Promise<{ id: string } | null> {
    const {
        data: { session },
        error
    } = await supabase.auth.getSession();
    if (!session && error) throw error; // couldn't check the login: not the same as logged out
    return session?.user ?? null;
}

export const api = {
    ncaaTeams: async (): Promise<{ teams: NcaaTeam[] }> => {
        const { data, error } = await supabase
            .from('ncaa_teams')
            .select('id, slug, name, short_name, conference, primary_color, division, logo_url')
            // Not schools anyone can pick: two dropped programs and the placeholder for uncommitted gymnasts.
            .not('slug', 'in', '(fisk,iowa-state,uncommitted)')
            .order('name');
        if (error) throw error;
        return { teams: (data || []).map(toNcaaTeam) };
    },

    /**
     * Active gymnasts, optionally narrowed. The whole pool is loaded once and
     * filtered here, so searching and filtering don't wait on the network.
     */
    gymnasts: async (
        params: { teams?: string[]; divisions?: Division[]; search?: string; event?: EventFilter } = {}
    ): Promise<{ count: number; gymnasts: Gymnast[] }> => {
        const gymnasts = filterGymnasts(await gymnastPool(), params);
        return { count: gymnasts.length, gymnasts };
    },

    // Every metric (Average/Median/Most Recent/High/Avg-Home/Avg-Away/
    // Rolling-3) x category (VT/UB/BB/FX/AA) for a batch of gymnasts,
    // read straight from the gymnast_event_season_metrics SQL view — see
    // gymcord_fantasy_score_view_metrics memory for the view chain. NQS is
    // not included even though the view computes it: NQS is still surfaced
    // from the flat gymnasts.*_nqs snapshot columns until scores.location
    // is populated enough to make the live NQS column meaningful.
    scoreMetrics: async (
        gymnastIds: number[],
        seasonYear = 2026
    ): Promise<Record<number, Record<Category, MetricSet>>> => {
        if (gymnastIds.length === 0) return {};
        const rows = await fetchAllPages(
            (from, to) =>
                supabase
                    .from('gymnast_event_season_metrics')
                    .select(METRIC_COLUMNS)
                    .eq('season_year', seasonYear)
                    .in('gymnast_id', gymnastIds)
                    .order('gymnast_id')
                    .order('event')
                    .range(from, to),
            1
        );
        return toMetrics(rows);
    },

    /** The same metrics for every gymnast in last season's stats. Those numbers are final, so they load once per visit. */
    allScoreMetrics: (): Promise<Record<number, Record<Category, MetricSet>>> => {
        if (!everyonesMetrics) {
            everyonesMetrics = fetchAllPages(
                (from, to) =>
                    supabase
                        .from('gymnast_event_season_metrics')
                        .select(METRIC_COLUMNS)
                        .eq('season_year', 2026)
                        .order('gymnast_id')
                        .order('event')
                        .range(from, to),
                3
            ).then(toMetrics);
            everyonesMetrics.catch(() => {
                everyonesMetrics = null;
            });
        }
        return everyonesMetrics;
    },

    /** The events each gymnast had at least `least` scores on last season, as `id:event`. */
    eventsWithScores: (least: number): Promise<Set<string>> => {
        regularEvents ??= fetchAllPages(
            (from, to) =>
                supabase
                    .from('gymnast_event_season_metrics')
                    .select('gymnast_id, event')
                    .eq('season_year', AVERAGES_SEASON)
                    .neq('event', 'aa')
                    .gte('meet_count', least)
                    .order('gymnast_id')
                    .order('event')
                    .range(from, to),
            2
        ).then((rows) => new Set(rows.map((r) => `${r.gymnast_id}:${r.event}`)));
        // A failed load must not be remembered.
        regularEvents.catch(() => {
            regularEvents = null;
        });
        return regularEvents;
    },

    submitFeedback: async (pagePath: string, message: string): Promise<{ ok: true }> => {
        const user = await sessionUser();
        if (!user) throw new Error('Log in to send feedback');
        const { error } = await supabase
            .from('feedback')
            .insert({ user_id: user.id, page_path: pagePath, message });
        if (error) throw error;
        return { ok: true };
    },

    createLeague: async (params: {
        name: string;
        themeText: string;
        hostPlaying: boolean;
        teamName: string;
        teamColor1: string;
        teamColor2: string;
        rosterSize: number;
        upCount: number;
        countScore: number;
        draftStyle: DraftStyle;
        draftOrder: DraftOrder | null;
        randomDraftOrder: boolean;
        autodraftStartAt: Date | null;
        /** Live draft: how long each pick can take. Null keeps the database's own minute. */
        pickSeconds: number | null;
        tradeMode: TradeMode;
        manualInjuryTrades: boolean;
        seasonEndingOnly: boolean;
        anyReasonSwaps: boolean;
        waiverStartWeek: number;
        waiverProcessDay: string | null;
        waiverPriority: WaiverPriority | null;
        waiverFirst: WaiverFirst;
        leagueIcon: LeagueIcon;
        poolLimit: string | null;
        hardMode: boolean;
        postPicks?: boolean;
        /** Players draft aliases. */
        aliases: boolean;
        format: LeagueFormat;
        sideNames: string[] | null;
        placedBy: PlacedBy;
        maxTeams: number | null;
        /** A live draft with turns that last hours. */
        slowDraft?: boolean;
        /** Slow drafts: the host's own time for each pick. */
        slowSeconds?: number | null;
        /** Slow drafts: no start time, it starts once the league is full. */
        startWhenFull?: boolean;
        /** Live and slow drafts: a wheel decides who you can pick. */
        draftWheel?: Wheel | null;
        wheelReadyOnly?: boolean;
        everyTeam?: string[] | null;
        /** Drafts on the site: a theme for each round. */
        roundThemes?: Round[] | null;
        themesSpun?: boolean;
        themesOwn?: boolean;
        /** Versus: the side the host plays on, when players pick their own. */
        side: number | null;
        /** Set when an earlier try saved the league but not the host's team: only the team is added. */
        savedLeague?: League | null;
    }): Promise<{ league: League; membership: LeagueMembership | null; pickSecondsSaved: boolean }> => {
        const user = await sessionUser();
        if (!user) throw new Error('Not signed in.');

        // Trade-related fields not collected by this wizard (preseason
        // injury trades, late roster adds) get sensible off defaults —
        // `tradeRulesSummary()` (Join/View League) already treats them as
        // optional extras layered on top of the trade mode.
        const isWaiver = params.tradeMode === 'waiver';

        // Retry a couple of times in the vanishingly unlikely case the
        // random join code collides with an existing one.
        let row: any = null;
        let joinCode = '';
        let lastError: unknown = null;
        for (let attempt = 0; attempt < 3 && !row && !params.savedLeague; attempt++) {
            joinCode = randomJoinCode();
            const { data, error } = await supabase
                .from('leagues')
                .insert({
                    name: params.name,
                    join_code: joinCode,
                    commissioner_id: user.id,
                    roster_size: params.rosterSize,
                    up_count: params.upCount,
                    count_score: params.countScore,
                    injury_trades_allowed: false,
                    injury_trade_timing: 'as_it_happens',
                    late_roster_adds: false,
                    manual_injury_trades: isWaiver && params.manualInjuryTrades,
                    season_ending_only: isWaiver && params.manualInjuryTrades && params.seasonEndingOnly,
                    any_reason_swaps: isWaiver && params.anyReasonSwaps,
                    waiver_start_week: isWaiver ? params.waiverStartWeek : 2,
                    regular_season_trades: isWaiver,
                    other_trade_rules: null,
                    theme_text: params.themeText.trim() || null,
                    draft_style: params.draftStyle,
                    draft_order: params.draftStyle !== 'previously_drafted' ? params.draftOrder : null,
                    autodraft_start_at: params.draftStyle !== 'previously_drafted' ? params.autodraftStartAt?.toISOString() : null,
                    random_draft_order: params.randomDraftOrder,
                    trade_mode: params.tradeMode,
                    waiver_process_day: isWaiver ? params.waiverProcessDay : null,
                    waiver_priority: isWaiver ? params.waiverPriority : null,
                    ...(isWaiver && { waiver_first: params.waiverFirst }),
                    league_icon: params.leagueIcon,
                    pool_limit: params.aliases ? null : params.poolLimit,
                    ...(params.postPicks && { post_picks: true }),
                    hard_mode: params.draftStyle !== 'previously_drafted' && params.hardMode && !params.aliases,
                    // A host with a team can't know who anyone is, so the site does the matching.
                    ...(params.aliases && { alias_mode: params.hostPlaying ? 'site' : 'host' }),
                    format: params.format,
                    side_names: params.sideNames,
                    placed_by: params.placedBy,
                    max_teams: params.maxTeams,
                    ...(params.slowDraft && { slow_draft: true, slow_seconds: params.slowSeconds ?? null, start_when_full: params.startWhenFull ?? false }),
                    ...(params.draftStyle === 'live' && params.draftWheel && { draft_wheel: params.draftWheel, wheel_ready_only: params.wheelReadyOnly ?? false }),
                    ...(params.draftStyle !== 'previously_drafted' && params.everyTeam && { every_team: params.everyTeam }),
                    ...(params.draftStyle !== 'previously_drafted' && params.roundThemes && { round_themes: params.roundThemes, themes_spun: params.draftStyle === 'live' && params.themesSpun === true, ...(params.draftStyle === 'live' && params.themesOwn && { themes_own: true }) })
                })
                .select(LEAGUE_COLUMNS)
                .single();
            if (!error) {
                row = data;
                break;
            }
            lastError = error;
            if (error.code !== '23505') break; // only retry on unique_violation
        }
        if (!row && !params.savedLeague) throw lastError;

        const league = params.savedLeague ?? toLeague(row, joinCode);
        if (league.joinCode) inviteCodes.set(league.id, league.joinCode);
        // The clock is saved with the draft, not the league. The league is fine without it, so a failure is only passed on.
        let pickSecondsSaved = true;
        if (params.draftStyle === 'live' && params.pickSeconds !== null) {
            const { error } = await supabase.rpc('live_draft_settings', { p_league: league.id, p_seconds: params.pickSeconds });
            pickSecondsSaved = !error;
        }
        // A host who isn't playing still gets a membership (with no team), so every
        // league page and host tool opens for them.
        const { data: memberRow, error: memberError } = await supabase
            .from('league_members')
            .insert(
                params.hostPlaying
                    ? {
                          league_id: league.id,
                          user_id: user.id,
                          team_name: params.teamName,
                          team_color_1: params.teamColor1,
                          team_color_2: params.teamColor2,
                          group_no: params.side
                      }
                    : { league_id: league.id, user_id: user.id, team_name: HOST_ONLY_TEAM_NAME, is_playing: false }
            )
            .select(MEMBERSHIP_SELECT)
            .single();
        if (memberError) {
            // Already there: an earlier try got through and only its answer was lost.
            const existing = memberError.code === '23505' ? await api.getMembership(league.id).catch(() => null) : null;
            if (!existing) throw new LeagueTeamNotSavedError(league);
            return { league, membership: existing, pickSecondsSaved };
        }

        return { league, membership: await readMembership(memberRow), pickSecondsSaved };
    },

    /** The league an invite leads to. `partner` is the team that sent it, when it's a partner link in a Duel league. */
    getLeagueByCode: async (code: string): Promise<InvitedLeague | null> => {
        const { data, error } = await supabase.rpc('league_by_code', { p_code: code });
        if (error) throw error;
        await factsFor([data?.pool_limit]);
        return data ? { ...toLeague(data), partner: data.partner ?? null } : null;
    },

    leagueMemberCount: async (leagueId: number): Promise<number> => {
        const { count, error } = await supabase
            .from('league_members')
            .select('*', { count: 'exact', head: true })
            .eq('league_id', leagueId)
            .eq('is_playing', true);
        if (error) throw error;
        return count ?? 0;
    },

    joinLeague: async (
        code: string,
        teamName: string,
        teamColor1: string,
        teamColor2: string,
        /** The side to join (Versus), or the team to ask to be partners (Duel). */
        group: { side?: number | null; ask?: number | null } = {}
    ): Promise<LeagueMembership> => {
        const user = await sessionUser();
        if (!user) throw new Error('Not signed in.');
        const { data, error } = await supabase
            .rpc('join_league', { p_code: code, p_team_name: teamName, p_color_1: teamColor1, p_color_2: teamColor2, p_side: group.side ?? null, p_ask: group.ask ?? null })
            .select(MEMBERSHIP_SELECT)
            .single();
        if (error) {
            if (error.code === '23505') {
                if (error.message.includes('league_id_team_name')) {
                    throw new JoinLeagueError('team_name_taken', 'That team name is already taken in this league.');
                }
                throw new JoinLeagueError('already_member', "You're already in this league!");
            }
            if (error.message.includes('This league is full')) throw new JoinLeagueError('full', 'This league just filled up. Ask the league host if a spot opens up.');
            // A partner's link works once.
            if (error.message.includes('No league has that code')) throw new JoinLeagueError('full', 'Someone already used that link. Ask for a new one.');
            if (error.message.includes('is full. Pick the other side')) throw new JoinLeagueError('side_full', error.message);
            if (error.message.includes('is drafting right now')) throw new JoinLeagueError('full', error.message);
            if (error.message.includes('Your team was removed') || error.message.includes('You left this league')) throw new JoinLeagueError('removed', error.message);
            throw error;
        }
        return readMembership(data);
    },

    // Single-membership lookup for the current user in a league, independent
    // of myLeagues() — used by the Join wizard's Step 1 "already a member?" check.
    getMembership: async (leagueId: number): Promise<LeagueMembership | null> => {
        const user = await sessionUser();
        if (!user) return null;
        const { data, error } = await supabase
            .from('league_members')
            .select(MEMBERSHIP_SELECT)
            .eq('league_id', leagueId)
            .eq('user_id', user.id)
            .maybeSingle();
        if (error) throw error;
        return data ? (await withInviteCodes([data]))[0] : null;
    },

    getMembershipById: async (membershipId: number): Promise<LeagueMembership | null> => {
        const { data, error } = await supabase
            .from('league_members')
            .select(MEMBERSHIP_SELECT)
            .eq('id', membershipId)
            .maybeSingle();
        if (error) throw error;
        return data ? (await withInviteCodes([data]))[0] : null;
    },

    // Rename/recolor a team the user already belongs to — same unique-name
    // conflict as joinLeague, so it reuses JoinLeagueError for the error copy.
    updateTeam: async (
        membershipId: number,
        params: { teamName: string; teamColor1: string; teamColor2: string }
    ): Promise<LeagueMembership> => {
        const { data, error } = await supabase
            .from('league_members')
            .update({ team_name: params.teamName, team_color_1: params.teamColor1, team_color_2: params.teamColor2 })
            .eq('id', membershipId)
            .select(MEMBERSHIP_SELECT)
            .single();
        if (error) {
            if (error.code === '23505' && error.message.includes('league_id_team_name')) {
                throw new JoinLeagueError('team_name_taken', 'That team name is already taken in this league.');
            }
            throw error;
        }
        return readMembership(data);
    },

    // Deletes the membership; roster_gymnasts rows for this team cascade-delete
    // with it (FK ON DELETE CASCADE), freeing every gymnast on the team back
    // to the league's exclusive pool for any other team to draft.
    leaveLeague: async (membershipId: number): Promise<void> => {
        const { error } = await supabase.from('league_members').delete().eq('id', membershipId);
        if (error) throw error;
    },

    /** Saves the order your leagues are listed in, top first, by membership id. */
    setLeagueOrder: async (membershipIds: number[]) => {
        const { error } = await supabase.rpc('set_league_order', { p_members: membershipIds });
        if (error) throw error;
    },

    /** Your leagues in your own order. Ones you haven't placed since joining go on top, newest first. */
    myLeagues: async (): Promise<LeagueMembership[]> => {
        const user = await sessionUser();
        if (!user) return [];

        const { data, error } = await supabase
            .from('league_members')
            .select(MEMBERSHIP_SELECT)
            .eq('user_id', user.id)
            .order('my_order', { nullsFirst: true })
            .order('id', { ascending: false });
        if (error) throw error;

        // Leagues made before hosts who don't play got a membership: add one now so the
        // host can reach their league.
        const have = new Set((data || []).map((r: any) => r.league_id));
        const { data: hosted } = await supabase.from('leagues').select('id').eq('commissioner_id', user.id);
        const missing = (hosted ?? []).filter((l) => !have.has(l.id));
        if (missing.length > 0) {
            await supabase
                .from('league_members')
                .insert(missing.map((l) => ({ league_id: l.id, user_id: user.id, team_name: HOST_ONLY_TEAM_NAME, is_playing: false })));
            const again = await supabase.from('league_members').select(MEMBERSHIP_SELECT).eq('user_id', user.id).order('my_order', { nullsFirst: true }).order('id', { ascending: false });
            if (!again.error) return withInviteCodes(again.data || []);
        }

        return withInviteCodes(data || []);
    },

    // Every rostered gymnast in a league, with which team has them — used to
    // disable/label Search & Add rows and to flag "Already Rostered" pastes.
    rosterForLeague: async (
        leagueId: number
    ): Promise<{ gymnastId: number; leagueMemberId: number; teamName: string }[]> => {
        const { data, error } = await supabase
            .from('roster_gymnasts')
            .select('gymnast_id, league_member_id, league_members ( team_name )')
            .eq('league_id', leagueId);
        if (error) throw error;
        return (data || []).map((row: any) => ({
            gymnastId: row.gymnast_id,
            leagueMemberId: row.league_member_id,
            teamName: row.league_members?.team_name ?? ''
        }));
    },

    /** Every team's gymnasts, by team. */
    rostersInLeague: async (leagueId: number): Promise<Map<number, Gymnast[]>> => {
        const rows = await fetchAllPages(
            (from, to) => supabase.from('roster_gymnasts').select(`league_member_id, gymnasts ( ${GYMNAST_SELECT} )`).eq('league_id', leagueId).order('id').range(from, to),
            1
        );
        const rosters = new Map<number, Gymnast[]>();
        for (const r of rows) rosters.set(r.league_member_id, [...(rosters.get(r.league_member_id) ?? []), toGymnast(r.gymnasts)]);
        return rosters;
    },

    addToRoster: async (leagueId: number, leagueMemberId: number, gymnastId: number): Promise<void> => {
        const { error } = await supabase
            .from('roster_gymnasts')
            .insert({ league_id: leagueId, league_member_id: leagueMemberId, gymnast_id: gymnastId });
        if (error) throw error;
    },

    // Bulk add via upsert-with-ignoreDuplicates rather than a plain insert,
    // so a gymnast sniped by another team between name-matching and
    // confirming is silently skipped instead of failing the whole batch.
    // Returns the gymnast ids that actually landed.
    addManyToRoster: async (leagueId: number, leagueMemberId: number, gymnastIds: number[]): Promise<number[]> => {
        if (gymnastIds.length === 0) return [];
        const { data, error } = await supabase
            .from('roster_gymnasts')
            .upsert(
                gymnastIds.map((gymnastId) => ({ league_id: leagueId, league_member_id: leagueMemberId, gymnast_id: gymnastId })),
                { onConflict: 'league_id,gymnast_id', ignoreDuplicates: true }
            )
            .select('gymnast_id');
        if (error) throw error;
        return (data || []).map((row: any) => row.gymnast_id);
    },

    // One team's roster, in the player's own custom order — nulls (never
    // explicitly reordered) sort after any explicitly-ordered rows, and ties
    // (e.g. two freshly-added gymnasts) fall back to insertion order.
    rosterForMember: async (leagueMemberId: number): Promise<{ gymnastId: number; gymnast: Gymnast }[]> => {
        const { data, error } = await supabase
            .from('roster_gymnasts')
            .select(`gymnast_id, gymnasts ( ${GYMNAST_SELECT} )`)
            .eq('league_member_id', leagueMemberId)
            .order('sort_order', { ascending: true, nullsFirst: false })
            .order('id', { ascending: true });
        if (error) throw error;
        return (data || []).map((row: any) => ({ gymnastId: row.gymnast_id, gymnast: toGymnast(row.gymnasts) }));
    },

    // Persists a full custom order in one round trip via upsert (rather than
    // one UPDATE per row) — every id in orderedGymnastIds must already be on
    // this team's roster.
    reorderRoster: async (leagueId: number, leagueMemberId: number, orderedGymnastIds: number[]): Promise<void> => {
        if (orderedGymnastIds.length === 0) return;
        const { error } = await supabase.from('roster_gymnasts').upsert(
            orderedGymnastIds.map((gymnastId, index) => ({
                league_id: leagueId,
                league_member_id: leagueMemberId,
                gymnast_id: gymnastId,
                sort_order: index
            })),
            { onConflict: 'league_member_id,gymnast_id' }
        );
        if (error) throw error;
    },

    removeFromRoster: async (leagueMemberId: number, gymnastId: number): Promise<void> => {
        const { error } = await supabase
            .from('roster_gymnasts')
            .delete()
            .eq('league_member_id', leagueMemberId)
            .eq('gymnast_id', gymnastId);
        if (error) throw error;
    }
};
