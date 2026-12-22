/**
 * Data access layer, backed directly by Supabase (Postgres + PostgREST) —
 * no custom backend. Auth lives in AuthContext; this file covers reads of
 * public catalog data and feedback submission.
 */
import { supabase } from './supabase';
import { Category, MetricSet } from './scoreMetrics';

export interface User {
    id: string;
    email: string | null;
    displayName: string;
    role: 'player' | 'commissioner' | 'admin' | string;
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
    team: NcaaTeam;
}

export type DraftStyle = 'previously_drafted' | 'autodraft';
export type DraftOrder = 'snake' | 'rotating' | 'fixed';
export type TradeMode = 'no_trades' | 'waiver';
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
    | 'yin-yang';

export interface League {
    id: number;
    name: string;
    joinCode: string;
    commissionerId: string;
    rosterSize: number;
    upCount: number;
    countScore: number;
    injuryTradesAllowed: boolean;
    injuryTradeTiming: 'as_it_happens' | 'draft';
    lateRosterAdds: boolean;
    manualInjuryTrades: boolean;
    seasonEndingOnly: boolean;
    regularSeasonTrades: boolean;
    otherTradeRules: string | null;
    themeText: string | null;
    draftStyle: DraftStyle;
    draftOrder: DraftOrder | null;
    autodraftStartAt: string | null;
    tradeMode: TradeMode;
    waiverProcessDay: string | null;
    waiverPriority: WaiverPriority | null;
    leagueIcon: LeagueIcon;
    autodraftCompletedAt: string | null;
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
    league: League;
}

/** Thrown by `joinLeague` for the two spec'd unique-constraint conflicts, so pages can render the exact matching error copy without parsing Postgres error text themselves. */
export class JoinLeagueError extends Error {
    constructor(public reason: 'already_member' | 'team_name_taken', message: string) {
        super(message);
        this.name = 'JoinLeagueError';
    }
}

export type EventFilter = 'vault' | 'bars' | 'beam' | 'floor' | 'aa';

const EVENT_COLUMN: Record<EventFilter, string> = {
    vault: 'competes_vault',
    bars: 'competes_bars',
    beam: 'competes_beam',
    floor: 'competes_floor',
    aa: 'is_all_around'
};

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

function toLeague(row: any): League {
    return {
        id: row.id,
        name: row.name,
        joinCode: row.join_code,
        commissionerId: row.commissioner_id,
        rosterSize: row.roster_size,
        upCount: row.up_count,
        countScore: row.count_score,
        injuryTradesAllowed: row.injury_trades_allowed,
        injuryTradeTiming: row.injury_trade_timing,
        lateRosterAdds: row.late_roster_adds,
        manualInjuryTrades: row.manual_injury_trades,
        seasonEndingOnly: row.season_ending_only,
        regularSeasonTrades: row.regular_season_trades,
        otherTradeRules: row.other_trade_rules,
        themeText: row.theme_text,
        draftStyle: row.draft_style,
        draftOrder: row.draft_order,
        autodraftStartAt: row.autodraft_start_at,
        tradeMode: row.trade_mode,
        waiverProcessDay: row.waiver_process_day,
        waiverPriority: row.waiver_priority,
        leagueIcon: row.league_icon,
        autodraftCompletedAt: row.autodraft_completed_at ?? null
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
    injury_status, injury_note,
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
        team: toNcaaTeam(g.ncaa_teams)
    };
}

function toMembership(row: any): LeagueMembership {
    return {
        id: row.id,
        leagueId: row.league_id,
        userId: row.user_id,
        teamName: row.team_name,
        teamColor1: row.team_color_1,
        teamColor2: row.team_color_2,
        isPlaying: row.is_playing !== false,
        league: toLeague(row.leagues)
    };
}

/** Placeholder team name on a host-only membership; never shown as a team. */
export const HOST_ONLY_TEAM_NAME = 'League host';

const MEMBERSHIP_SELECT = 'id, league_id, user_id, team_name, team_color_1, team_color_2, is_playing, leagues (*)';

// No 0/O/1/I — avoids ambiguous characters in a code someone has to read
// off a screen or type out.
const JOIN_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomJoinCode(): string {
    let code = '';
    for (let i = 0; i < 8; i++) {
        code += JOIN_CODE_ALPHABET[Math.floor(Math.random() * JOIN_CODE_ALPHABET.length)];
    }
    return code;
}

export const api = {
    ncaaTeams: async (): Promise<{ teams: NcaaTeam[] }> => {
        const { data, error } = await supabase
            .from('ncaa_teams')
            .select('id, slug, name, short_name, conference, primary_color, division')
            .order('name');
        if (error) throw error;
        return { teams: (data || []).map(toNcaaTeam) };
    },

    gymnasts: async (
        params: { teams?: string[]; divisions?: Division[]; search?: string; event?: EventFilter } = {}
    ): Promise<{ count: number; gymnasts: Gymnast[] }> => {
        // `!inner` on the embedded team is required so filtering by
        // `ncaa_teams.slug`/`ncaa_teams.division` below works (PostgREST
        // only supports filtering an embedded resource when it's an
        // inner join).
        // PostgREST's `or=()` logic tree can't reference an embedded
        // table's columns alongside the base table's, so a school-name
        // match resolves matching ncaa_teams ids first, then joins them
        // into the same or-tree as a base-table `ncaa_team_id.in.(...)`.
        let searchTeamIds: number[] = [];
        if (params.search) {
            const term = params.search.replace(/[%,]/g, '');
            const { data: teams, error: teamsError } = await supabase
                .from('ncaa_teams')
                .select('id')
                .or(`name.ilike.%${term}%,short_name.ilike.%${term}%`);
            if (teamsError) throw teamsError;
            searchTeamIds = (teams || []).map((t) => t.id);
        }

        const buildQuery = () => {
            let query = supabase
                .from('gymnasts')
                .select(GYMNAST_SELECT, { count: 'exact' })
                .eq('active', true)
                .order('last_name');

            if (params.search) {
                const term = params.search.replace(/[%,()]/g, '');
                const teamClause = searchTeamIds.length > 0 ? `,ncaa_team_id.in.(${searchTeamIds.join(',')})` : '';
                // A "First Last" query (the pattern the search box's own
                // placeholder suggests) won't match first_name or last_name
                // alone, since neither column contains the full string.
                // Try every word-boundary split against first_name/last_name
                // pairs too — first_name itself can be two words (e.g.
                // "Sadie Jane" Berry), so only splitting on the first space
                // would miss her.
                const words = term.trim().split(/\s+/).filter(Boolean);
                const splitClauses: string[] = [];
                for (let i = 1; i < words.length; i++) {
                    const first = words.slice(0, i).join(' ');
                    const rest = words.slice(i).join(' ');
                    splitClauses.push(`and(first_name.ilike.%${first}%,last_name.ilike.%${rest}%)`);
                }
                const fullNameClause = splitClauses.length > 0 ? `,${splitClauses.join(',')}` : '';
                query = query.or(`first_name.ilike.%${term}%,last_name.ilike.%${term}%${fullNameClause}${teamClause}`);
            }
            if (params.teams && params.teams.length > 0) {
                query = query.in('ncaa_teams.slug', params.teams);
            }
            if (params.divisions && params.divisions.length > 0) {
                query = query.in('ncaa_teams.division', params.divisions);
            }
            if (params.event) {
                query = query.eq(EVENT_COLUMN[params.event], true);
            }
            return query;
        };

        // PostgREST caps a single request at 1000 rows regardless of an
        // explicit range past that — well under the ~2150-gymnast pool, so
        // fetch in pages until a page comes back short.
        const PAGE_SIZE = 1000;
        let rows: any[] = [];
        let count = 0;
        for (let from = 0; ; from += PAGE_SIZE) {
            const { data, count: pageCount, error } = await buildQuery().range(from, from + PAGE_SIZE - 1);
            if (error) throw error;
            count = pageCount ?? rows.length + (data?.length ?? 0);
            rows = rows.concat(data || []);
            if (!data || data.length < PAGE_SIZE) break;
        }

        const gymnasts: Gymnast[] = rows.map(toGymnast);

        return { count: count || gymnasts.length, gymnasts };
    },

    weeklyScores: async (
        gymnastId: number,
        seasonYear = 2026
    ): Promise<Record<'vault' | 'bars' | 'beam' | 'floor', { week: number; score: number }[]>> => {
        const { data, error } = await supabase
            .from('scores')
            .select('event, week_number, score')
            .eq('gymnast_id', gymnastId)
            .eq('season_year', seasonYear)
            .order('week_number');
        if (error) throw error;

        const byEvent: Record<'vault' | 'bars' | 'beam' | 'floor', { week: number; score: number }[]> = {
            vault: [], bars: [], beam: [], floor: []
        };
        for (const row of data || []) {
            byEvent[row.event as 'vault' | 'bars' | 'beam' | 'floor']?.push({ week: row.week_number, score: row.score });
        }
        return byEvent;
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

        const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

        // Same 1000-row PostgREST cap as gymnasts() — up to 5 event rows
        // per gymnast, so a full active-roster fetch pages past one request.
        const PAGE_SIZE = 1000;
        let rows: any[] = [];
        for (let from = 0; ; from += PAGE_SIZE) {
            const { data, error } = await supabase
                .from('gymnast_event_season_metrics')
                .select('gymnast_id, event, average_score, median_score, most_recent_score, high_score, avg_home_score, avg_away_score, rolling3_score')
                .eq('season_year', seasonYear)
                .in('gymnast_id', gymnastIds)
                // Explicit order is required, not cosmetic — same reasoning
                // as gymnasts()'s paging above.
                .order('gymnast_id')
                .order('event')
                .range(from, from + PAGE_SIZE - 1);
            if (error) throw error;
            rows = rows.concat(data || []);
            if (!data || data.length < PAGE_SIZE) break;
        }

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
    },

    submitFeedback: async (pagePath: string, message: string): Promise<{ ok: true }> => {
        const {
            data: { user }
        } = await supabase.auth.getUser();
        const { error } = await supabase
            .from('feedback')
            .insert({ user_id: user?.id ?? null, page_path: pagePath, message });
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
        autodraftStartAt: Date | null;
        tradeMode: TradeMode;
        manualInjuryTrades: boolean;
        seasonEndingOnly: boolean;
        waiverProcessDay: string | null;
        waiverPriority: WaiverPriority | null;
        leagueIcon: LeagueIcon;
    }): Promise<{ league: League; membership: LeagueMembership | null }> => {
        const {
            data: { user }
        } = await supabase.auth.getUser();
        if (!user) throw new Error('Not signed in.');

        // Trade-related fields not collected by this wizard (preseason
        // injury trades, late roster adds) get sensible off defaults —
        // `tradeRulesSummary()` (Join/View League) already treats them as
        // optional extras layered on top of the trade mode.
        const isWaiver = params.tradeMode === 'waiver';

        // Retry a couple of times in the vanishingly unlikely case the
        // random join code collides with an existing one.
        let row: any = null;
        let lastError: unknown = null;
        for (let attempt = 0; attempt < 3 && !row; attempt++) {
            const { data, error } = await supabase
                .from('leagues')
                .insert({
                    name: params.name,
                    join_code: randomJoinCode(),
                    commissioner_id: user.id,
                    roster_size: params.rosterSize,
                    up_count: params.upCount,
                    count_score: params.countScore,
                    injury_trades_allowed: false,
                    injury_trade_timing: 'as_it_happens',
                    late_roster_adds: false,
                    manual_injury_trades: isWaiver && params.manualInjuryTrades,
                    season_ending_only: isWaiver && params.manualInjuryTrades && params.seasonEndingOnly,
                    regular_season_trades: isWaiver,
                    other_trade_rules: null,
                    theme_text: params.themeText.trim() || null,
                    draft_style: params.draftStyle,
                    draft_order: params.draftStyle === 'autodraft' ? params.draftOrder : null,
                    autodraft_start_at: params.draftStyle === 'autodraft' ? params.autodraftStartAt?.toISOString() : null,
                    trade_mode: params.tradeMode,
                    waiver_process_day: isWaiver ? params.waiverProcessDay : null,
                    waiver_priority: isWaiver ? params.waiverPriority : null,
                    league_icon: params.leagueIcon
                })
                .select()
                .single();
            if (!error) {
                row = data;
                break;
            }
            lastError = error;
            if (error.code !== '23505') break; // only retry on unique_violation
        }
        if (!row) throw lastError;

        const league = toLeague(row);
        // A host who isn't playing still gets a membership (with no team), so every
        // league page and host tool opens for them.
        const { data: memberRow, error: memberError } = await supabase
            .from('league_members')
            .insert(
                params.hostPlaying
                    ? {
                          league_id: row.id,
                          user_id: user.id,
                          team_name: params.teamName,
                          team_color_1: params.teamColor1,
                          team_color_2: params.teamColor2
                      }
                    : { league_id: row.id, user_id: user.id, team_name: HOST_ONLY_TEAM_NAME, is_playing: false }
            )
            .select(MEMBERSHIP_SELECT)
            .single();
        if (memberError) throw memberError;

        return { league, membership: toMembership(memberRow) };
    },

    getLeagueByCode: async (code: string): Promise<League | null> => {
        const { data, error } = await supabase
            .from('leagues')
            .select('*')
            .eq('join_code', code.trim().toUpperCase())
            .maybeSingle();
        if (error) throw error;
        return data ? toLeague(data) : null;
    },

    leagueMemberCount: async (leagueId: number): Promise<number> => {
        const { count, error } = await supabase
            .from('league_members')
            .select('*', { count: 'exact', head: true })
            .eq('league_id', leagueId);
        if (error) throw error;
        return count ?? 0;
    },

    joinLeague: async (
        leagueId: number,
        teamName: string,
        teamColor1: string,
        teamColor2: string
    ): Promise<LeagueMembership> => {
        const {
            data: { user }
        } = await supabase.auth.getUser();
        if (!user) throw new Error('Not signed in.');
        const { data, error } = await supabase
            .from('league_members')
            .insert({
                league_id: leagueId,
                user_id: user.id,
                team_name: teamName,
                team_color_1: teamColor1,
                team_color_2: teamColor2
            })
            .select(MEMBERSHIP_SELECT)
            .single();
        if (error) {
            if (error.code === '23505') {
                if (error.message.includes('league_id_team_name')) {
                    throw new JoinLeagueError('team_name_taken', 'That team name is already taken in this league.');
                }
                throw new JoinLeagueError('already_member', "You're already in this league!");
            }
            throw error;
        }
        return toMembership(data);
    },

    // Single-membership lookup for the current user in a league, independent
    // of myLeagues() — used by the Join wizard's Step 1 "already a member?" check.
    getMembership: async (leagueId: number): Promise<LeagueMembership | null> => {
        const {
            data: { user }
        } = await supabase.auth.getUser();
        if (!user) return null;
        const { data, error } = await supabase
            .from('league_members')
            .select(MEMBERSHIP_SELECT)
            .eq('league_id', leagueId)
            .eq('user_id', user.id)
            .maybeSingle();
        if (error) throw error;
        return data ? toMembership(data) : null;
    },

    getMembershipById: async (membershipId: number): Promise<LeagueMembership | null> => {
        const { data, error } = await supabase
            .from('league_members')
            .select(MEMBERSHIP_SELECT)
            .eq('id', membershipId)
            .maybeSingle();
        if (error) throw error;
        return data ? toMembership(data) : null;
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
        return toMembership(data);
    },

    // Deletes the membership; roster_gymnasts rows for this team cascade-delete
    // with it (FK ON DELETE CASCADE), freeing every gymnast on the team back
    // to the league's exclusive pool for any other team to draft.
    leaveLeague: async (membershipId: number): Promise<void> => {
        const { error } = await supabase.from('league_members').delete().eq('id', membershipId);
        if (error) throw error;
    },

    myLeagues: async (): Promise<LeagueMembership[]> => {
        const {
            data: { user }
        } = await supabase.auth.getUser();
        if (!user) return [];

        const { data, error } = await supabase
            .from('league_members')
            .select(MEMBERSHIP_SELECT)
            .eq('user_id', user.id);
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
            const again = await supabase.from('league_members').select(MEMBERSHIP_SELECT).eq('user_id', user.id);
            if (!again.error) return (again.data || []).map(toMembership);
        }

        return (data || []).map(toMembership);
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
