/**
 * Data access + scoring logic for lineups: lineup_selections, the meet
 * schedule (gymnast_meet_schedule view over ncaa_meets), and per-week
 * results. The week/season calendar lives in season.ts.
 */
import { supabase } from './supabase';
import { MeetLocation } from './scoreMetrics';

export type Event = 'vault' | 'bars' | 'beam' | 'floor';
export const EVENTS: Event[] = ['vault', 'bars', 'beam', 'floor'];
export const EVENT_SHORT: Record<Event, string> = { vault: 'VT', bars: 'UB', beam: 'BB', floor: 'FX' };
export const EVENT_LONG: Record<Event, string> = { vault: 'Vault', bars: 'Bars', beam: 'Beam', floor: 'Floor' };

export interface MeetScheduleEntry {
    meetId: number | null;
    meetDate: string;
    meetTime: string | null;
    opponent: string | null;
    location: MeetLocation | null;
    meetFormat: 'dual' | 'tri' | 'quad' | null;
}

// Zero entries = bye (if the school has a schedule at all), one = normal
// week, two+ = double meet — derived from row count, not a stored flag.
export async function fetchMeetSchedule(
    gymnastIds: number[],
    seasonYear: number,
    weekNumber: number
): Promise<Record<number, MeetScheduleEntry[]>> {
    if (gymnastIds.length === 0) return {};
    const { data, error } = await supabase
        .from('gymnast_meet_schedule')
        .select('gymnast_id, meet_id, meet_date, meet_time, opponent, location, meet_format')
        .eq('season_year', seasonYear)
        .eq('week_number', weekNumber)
        .in('gymnast_id', gymnastIds)
        .order('meet_date');
    if (error) throw error;

    const result: Record<number, MeetScheduleEntry[]> = {};
    for (const row of data || []) {
        const list = result[row.gymnast_id] ?? (result[row.gymnast_id] = []);
        list.push({
            meetId: row.meet_id,
            meetDate: row.meet_date,
            meetTime: row.meet_time,
            opponent: row.opponent,
            location: row.location,
            meetFormat: row.meet_format
        });
    }
    return result;
}

/** NCAA team ids that have at least one meet loaded for the season. A team not in this set has no schedule yet, so "no meet this week" means unknown, not bye. */
export function fetchScheduledTeamIds(seasonYear: number): Promise<Set<number>> {
    let teams = scheduledTeams.get(seasonYear);
    if (!teams) {
        teams = loadScheduledTeamIds(seasonYear);
        scheduledTeams.set(seasonYear, teams);
        teams.catch(() => scheduledTeams.delete(seasonYear));
    }
    return teams;
}

// Which schools have a schedule barely changes, so ask once per visit.
const scheduledTeams = new Map<number, Promise<Set<number>>>();

async function loadScheduledTeamIds(seasonYear: number): Promise<Set<number>> {
    const { data, error } = await supabase
        .from('ncaa_meet_teams')
        .select('ncaa_team_id, ncaa_meets!inner(season_year)')
        .eq('ncaa_meets.season_year', seasonYear);
    if (error) throw error;
    return new Set((data || []).map((r: any) => r.ncaa_team_id as number));
}

// gymnastId -> set of events currently selected for that gymnast this week.
export type SelectionMap = Map<number, Set<Event>>;

export async function fetchSelections(leagueMemberId: number, seasonYear: number, weekNumber: number): Promise<SelectionMap> {
    const { data, error } = await supabase
        .from('lineup_selections')
        .select('gymnast_id, event')
        .eq('league_member_id', leagueMemberId)
        .eq('season_year', seasonYear)
        .eq('week_number', weekNumber);
    if (error) throw error;

    const map: SelectionMap = new Map();
    for (const row of data || []) {
        const set = map.get(row.gymnast_id) ?? new Set<Event>();
        set.add(row.event);
        map.set(row.gymnast_id, set);
    }
    return map;
}

/** Events the site filled in after the lock, because the team left them empty. Only Versus and Duel leagues do that. */
export async function fetchFilledEvents(leagueMemberId: number, seasonYear: number, weekNumber: number): Promise<Event[]> {
    const { data, error } = await supabase
        .from('lineup_selections')
        .select('event')
        .eq('league_member_id', leagueMemberId)
        .eq('season_year', seasonYear)
        .eq('week_number', weekNumber)
        .eq('filled', true);
    // Only a note on the page, so the lineup still shows without it.
    if (error) return [];
    return EVENTS.filter((e) => data.some((r) => r.event === e));
}

/** Turns a Postgres/PostgREST error from a lineup write into a sentence a player can act on. */
export function lineupWriteErrorMessage(err: unknown): string {
    const e = err as { code?: string; message?: string };
    if (e?.code === '42501' || /row-level security/i.test(e?.message ?? '')) {
        return 'This week is locked, so the lineup can no longer change.';
    }
    if (e?.code === '23514' && /up on|closed for an update|team just changed/i.test(e?.message ?? '')) return e.message as string;
    return "Couldn't save that change. Check your connection and try again.";
}

// Selecting inserts a row, deselecting deletes it.
export async function setSelection(
    leagueMemberId: number,
    leagueId: number,
    gymnastId: number,
    event: Event,
    seasonYear: number,
    weekNumber: number,
    selected: boolean
): Promise<void> {
    if (selected) {
        const { error } = await supabase
            .from('lineup_selections')
            .insert({ league_member_id: leagueMemberId, league_id: leagueId, gymnast_id: gymnastId, event, season_year: seasonYear, week_number: weekNumber });
        if (error && error.code !== '23505') throw error; // ignore duplicate-select races
    } else {
        const { data, error } = await supabase
            .from('lineup_selections')
            .delete()
            .eq('league_member_id', leagueMemberId)
            .eq('gymnast_id', gymnastId)
            .eq('event', event)
            .eq('season_year', seasonYear)
            .eq('week_number', weekNumber)
            .select('id');
        if (error) throw error;
        // RLS silently filters a delete on a locked week down to zero rows.
        if (!data || data.length === 0) throw { code: '42501', message: 'row-level security' };
    }
}

/**
 * Replaces one or more weeks' lineups in a single database step (Use last
 * week, Copy to later weeks, Clear). It either all saves or nothing changes,
 * so a dropped connection can't leave a week empty.
 */
export async function replaceWeeks(leagueMemberId: number, seasonYear: number, weeks: number[], selections: SelectionMap): Promise<void> {
    const picks = [...selections.entries()].flatMap(([gymnastId, events]) => [...events].map((event) => ({ gymnast_id: gymnastId, event })));
    const { error } = await supabase.rpc('replace_lineups', { p_member: leagueMemberId, p_season: seasonYear, p_weeks: weeks, p_picks: picks });
    if (error) throw error;
}

/** Weeks (after `fromWeek`) that already have at least one selection — so "Fill future weeks" can warn before overwriting. */
export async function weeksWithSelections(leagueMemberId: number, seasonYear: number, fromWeek: number): Promise<number[]> {
    const { data, error } = await supabase
        .from('lineup_selections')
        .select('week_number')
        .eq('league_member_id', leagueMemberId)
        .eq('season_year', seasonYear)
        .gt('week_number', fromWeek);
    if (error) throw error;
    return [...new Set((data || []).map((r) => r.week_number as number))].sort((a, b) => a - b);
}

/** The `count` highest values, best first. Anyone without one is left out, and ties keep the order given. */
export function topPicks(candidates: { gymnastId: number; value: number | null }[], count: number): number[] {
    return candidates
        .filter((c): c is { gymnastId: number; value: number } => c.value != null)
        .sort((a, b) => b.value - a.value)
        .slice(0, count)
        .map((c) => c.gymnastId);
}

/** The same lineup with some events' picks swapped for others. Events not named stay as they are. */
export function withEventPicks(selections: SelectionMap, picks: Partial<Record<Event, number[]>>): SelectionMap {
    const next: SelectionMap = new Map();
    for (const [id, events] of selections) {
        const kept = [...events].filter((e) => !picks[e]);
        if (kept.length > 0) next.set(id, new Set(kept));
    }
    for (const e of EVENTS) for (const id of picks[e] ?? []) next.set(id, new Set([...(next.get(id) ?? []), e]));
    return next;
}

/** Who is up on an event. */
export function picksOn(selections: SelectionMap, event: Event): number[] {
    return [...selections].filter(([, events]) => events.has(event)).map(([id]) => id);
}

// ---- results --------------------------------------------------------------

export interface WeekScoreRow {
    gymnastId: number;
    event: Event;
    score: number;
}

/** Each gymnast's best score per event for the week (double-meet rule, PRD 10.2). */
export async function fetchWeekScores(gymnastIds: number[], seasonYear: number, weekNumber: number): Promise<WeekScoreRow[]> {
    if (gymnastIds.length === 0) return [];
    const { data, error } = await supabase
        .from('gymnast_event_week_scores')
        .select('gymnast_id, event, score')
        .eq('season_year', seasonYear)
        .eq('week_number', weekNumber)
        .in('gymnast_id', gymnastIds);
    if (error) throw error;
    return (data || []).map((r) => ({ gymnastId: r.gymnast_id, event: r.event, score: Number(r.score) }));
}

// How many weeks back the trend lines go.
export const TREND_WEEKS = 5;

/** Every score from `fromWeek` to `toWeek`, oldest week first. One request, however many weeks. */
export async function fetchScoresBetween(gymnastIds: number[], seasonYear: number, fromWeek: number, toWeek: number): Promise<(WeekScoreRow & { week: number })[]> {
    if (gymnastIds.length === 0 || toWeek < fromWeek) return [];
    const { data, error } = await supabase
        .from('gymnast_event_week_scores')
        .select('gymnast_id, event, score, week_number')
        .eq('season_year', seasonYear)
        .gte('week_number', fromWeek)
        .lte('week_number', toWeek)
        .in('gymnast_id', gymnastIds)
        // Newest first, so if a huge roster ever hits the 1,000-row limit only the oldest weeks are cut.
        .order('week_number', { ascending: false });
    if (error) throw error;
    return (data || []).map((r) => ({ gymnastId: r.gymnast_id, event: r.event, score: Number(r.score), week: r.week_number })).reverse();
}

/** "school|date|event" for every score that has loaded this week, for the schools asked about. */
export type ScoresIn = Set<string>;

const scoresInKey = (teamId: number, date: string, event: Event) => `${teamId}|${date}|${event}`;

/** Null if we can't tell (the page still works, and past meets count as loaded). */
export async function fetchScoresIn(teamIds: number[], seasonYear: number, weekNumber: number): Promise<ScoresIn | null> {
    const { data, error } = await supabase
        .from('team_scores_in')
        .select('ncaa_team_id, meet_date, event')
        .eq('season_year', seasonYear)
        .eq('week_number', weekNumber)
        .in('ncaa_team_id', [...new Set(teamIds)]);
    if (error) return null;
    return new Set((data || []).filter((r) => r.meet_date).map((r) => scoresInKey(r.ncaa_team_id, r.meet_date, r.event)));
}

// Scores are rechecked for 9 days. After that a meet with none was most likely canceled.
const STOP_WAITING_DAYS = 10;

/**
 * True if a gymnast could still get a score on this event this week: one of
 * her meets hasn't happened, or nobody from her school has a score from it.
 */
export function isScorePending(meets: MeetScheduleEntry[], teamId: number, event: Event, scoresIn: ScoresIn | null, at: Date): boolean {
    return meets.some((m) => {
        const daysSince = (at.getTime() - Date.parse(`${m.meetDate}T12:00:00Z`)) / 86_400_000;
        if (daysSince > STOP_WAITING_DAYS) return false;
        if (!scoresIn) return daysSince < 0;
        return !scoresIn.has(scoresInKey(teamId, m.meetDate, event));
    });
}

/**
 * The result states from PRD 8.2 C, per (gymnast, event):
 *  counted — was up, in the top COUNT
 *  missed  — not up, but would have counted
 *  dropped — was up, outside the top COUNT (or scratched)
 *  bench   — not up, and wouldn't have counted anyway
 * No entry: didn't compete and wasn't up.
 */
export type CellState = 'counted' | 'missed' | 'dropped' | 'bench';

export interface CellResult {
    state: CellState;
    score: number | null;
    /** 1-based rank among the selected scores on this event, for counted/dropped. */
    rank?: number;
}

export interface EventBreakdown {
    total: number;
    best: number;
    up: number;
    counted: number[];
    dropped: number[];
}

export interface WeekBreakdown {
    cells: Map<string, CellResult>;
    events: Record<Event, EventBreakdown>;
    total: number;
    hasAnyScores: boolean;
}

export const cellKey = (gymnastId: number, event: Event) => `${gymnastId}-${event}`;

export function computeWeekBreakdown(rosterIds: number[], selections: SelectionMap, scores: WeekScoreRow[], countScore: number): WeekBreakdown {
    const scoreByKey = new Map<string, number>();
    for (const s of scores) scoreByKey.set(cellKey(s.gymnastId, s.event), s.score);

    const cells = new Map<string, CellResult>();
    const events = {} as Record<Event, EventBreakdown>;
    let total = 0;

    for (const event of EVENTS) {
        const up = rosterIds
            .filter((id) => selections.get(id)?.has(event))
            .map((id) => ({ id, score: scoreByKey.get(cellKey(id, event)) ?? null }));
        const ranked = [...up].sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
        const counted: number[] = [];
        const dropped: number[] = [];
        ranked.forEach((row, i) => {
            const isCounted = row.score !== null && i < countScore;
            if (isCounted) counted.push(row.score as number);
            else if (row.score !== null) dropped.push(row.score);
            if (row.score !== null) cells.set(cellKey(row.id, event), { state: isCounted ? 'counted' : 'dropped', score: row.score, rank: i + 1 });
        });
        const eventTotal = counted.reduce((a, b) => a + b, 0);

        // Not up: would she have counted if she had been?
        const selectedScores = ranked.map((r) => r.score ?? 0);
        for (const id of rosterIds) {
            if (selections.get(id)?.has(event)) continue;
            const score = scoreByKey.get(cellKey(id, event));
            if (score == null) continue;
            const better = selectedScores.filter((s) => s > score).length;
            cells.set(cellKey(id, event), { state: better < countScore ? 'missed' : 'bench', score });
        }

        // Best possible: the top COUNT scores anyone on the roster posted this week.
        const best = rosterIds
            .map((id) => scoreByKey.get(cellKey(id, event)))
            .filter((s): s is number => s != null)
            .sort((a, b) => b - a)
            .slice(0, countScore)
            .reduce((a, b) => a + b, 0);

        events[event] = { total: eventTotal, best, up: up.length, counted, dropped };
        total += eventTotal;
    }

    return { cells, events, total, hasAnyScores: scores.length > 0 };
}

export function fmtScore(n: number | null | undefined, digits = 3): string {
    if (n == null) return '—';
    // The nudge rounds 9.7875 up to 9.788, like the database, not down to 9.787.
    const score = (n + 1e-9).toFixed(digits);
    // A perfect 10 is as wide as any other score.
    return score === '10.000' ? '10.00' : score;
}

/** Scores that get a hint of green, on Gymnast stats, on draft lists and in the picture of a team’s week: 9.9 and up, or 9.95 and up for a season high. */
export function isTopScore(score: number, seasonHigh = false): boolean {
    return score >= (seasonHigh ? 9.95 : 9.9);
}

export function ordinal(n: number): string {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
