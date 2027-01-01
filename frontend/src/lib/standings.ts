/**
 * League standings from the team_week_scores view (computed live in the
 * database from lineup_selections + gymnast scores, so totals move as soon as
 * new scores are imported). Ranking and tiebreakers follow PRD 10.4.
 */
import { supabase } from './supabase';
import { Event } from './lineups';

export interface LeagueTeam {
    memberId: number;
    userId: string;
    teamName: string;
    color1: string | null;
    color2: string | null;
    ownerName: string;
    draftPosition: number | null;
    /** The side (1 or 2) or the pair this team is in, or null. */
    group: number | null;
    /** Duel: the team this one asked to be partners. */
    ask: number | null;
}

export interface TeamWeek {
    total: number;
    byEvent: Record<Event, number>;
    dropped: number;
    counted: number;
    scored: number;
    selections: number;
}

export interface StandingRow {
    team: LeagueTeam;
    rank: number;
    /** Rank through the previous week, or null for week 1 / no prior data. */
    prevRank: number | null;
    /** Positive = moved up. */
    movement: number;
    /** Season total through the viewed week. */
    total: number;
    /** The week left out of the total as this team's lowest, or null when nothing is dropped yet. */
    droppedWeek: number | null;
    week: TeamWeek | null;
    /** Rank within the viewed week alone. */
    weekRank: number;
    weeklyWins: number;
    /** Points behind first place. */
    behind: number;
}

/** What a league counts toward the season total. waiver_base_order() in the database follows the same rules. */
export interface SeasonRules {
    /** The league's first week, as a season week number. */
    firstWeek: number;
    /** The first week is practice, and each team's lowest finished week after it is dropped. */
    practiceAndDrop: boolean;
    /** The viewed week is still being played, so it can't be the dropped one yet. */
    live: boolean;
}

const EVERY_WEEK: SeasonRules = { firstWeek: 1, practiceAndDrop: false, live: false };

/** The first week that adds to the season total. */
const firstCounting = (rules: SeasonRules) => rules.firstWeek + (rules.practiceAndDrop ? 1 : 0);

const EMPTY_WEEK = (): TeamWeek => ({
    total: 0,
    byEvent: { vault: 0, bars: 0, beam: 0, floor: 0 },
    dropped: 0,
    counted: 0,
    scored: 0,
    selections: 0
});

export async function fetchLeagueTeams(leagueId: number): Promise<LeagueTeam[]> {
    let res = await supabase
        .from('league_members')
        .select('id, user_id, team_name, team_color_1, team_color_2, draft_position, group_no, partner_ask')
        .eq('league_id', leagueId)
        .eq('is_playing', true)
        .order('draft_position', { ascending: true, nullsFirst: false })
        .order('id');
    // Older database without draft positions yet: fall back to join order.
    if (res.error) {
        res = (await supabase
            .from('league_members')
            .select('id, user_id, team_name, team_color_1, team_color_2')
            .eq('league_id', leagueId)
            .order('id')) as typeof res;
    }
    const { data: members, error } = res;
    if (error) throw error;
    const userIds = Array.from(new Set((members ?? []).map((m) => m.user_id)));
    const names: Record<string, string> = {};
    if (userIds.length > 0) {
        const { data: profiles } = await supabase.from('public_profiles').select('id, display_name').in('id', userIds);
        for (const p of profiles ?? []) names[p.id] = p.display_name ?? '';
    }
    return (members ?? []).map((m) => ({
        memberId: m.id,
        userId: m.user_id,
        teamName: m.team_name,
        color1: m.team_color_1,
        color2: m.team_color_2,
        ownerName: names[m.user_id] || 'Player',
        draftPosition: m.draft_position ?? null,
        group: m.group_no ?? null,
        ask: m.partner_ask ?? null
    }));
}

/** The league host's name, for hosts who aren't playing and so have no team to read it from. */
export async function fetchDisplayName(userId: string): Promise<string | null> {
    const { data } = await supabase.from('public_profiles').select('display_name').eq('id', userId).maybeSingle();
    return data?.display_name || null;
}

export const TEAM_WEEK_COLUMNS = 'league_member_id, week_number, total, vault_total, bars_total, beam_total, floor_total, dropped_total, counted_count, scored_count, selection_count';
/** A row with those columns. */
export const toTeamWeek = (r: any): TeamWeek => ({
    total: Number(r.total),
    byEvent: { vault: Number(r.vault_total), bars: Number(r.bars_total), beam: Number(r.beam_total), floor: Number(r.floor_total) },
    dropped: Number(r.dropped_total),
    counted: Number(r.counted_count),
    scored: Number(r.scored_count),
    selections: Number(r.selection_count)
});

/** memberId -> week -> totals. Only weeks the viewer may see come back (the view hides other teams' unlocked picks). */
export async function fetchTeamWeeks(leagueId: number, season: number): Promise<Map<number, Map<number, TeamWeek>>> {
    const { data, error } = await supabase
        .from('team_week_scores')
        .select(TEAM_WEEK_COLUMNS)
        .eq('league_id', leagueId)
        .eq('season_year', season);
    if (error) throw error;
    const out = new Map<number, Map<number, TeamWeek>>();
    for (const r of data ?? []) {
        const byWeek = out.get(r.league_member_id) ?? new Map<number, TeamWeek>();
        byWeek.set(r.week_number, toTeamWeek(r));
        out.set(r.league_member_id, byWeek);
    }
    return out;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Ranks with shared places ("1, 2, 2, 4") — `same` decides whether two neighbors are fully tied. */
function assignRanks<T>(sorted: T[], same: (a: T, b: T) => boolean): number[] {
    const ranks: number[] = [];
    sorted.forEach((item, i) => {
        ranks.push(i > 0 && same(sorted[i - 1], item) ? ranks[i - 1] : i + 1);
    });
    return ranks;
}

/** Week ranking: score, then dropped-score total (PRD 10.4 weekly tiebreak). */
function rankWeek(teams: LeagueTeam[], weeks: Map<number, Map<number, TeamWeek>>, week: number): Map<number, number> {
    const rows = teams.map((t) => ({ id: t.memberId, w: weeks.get(t.memberId)?.get(week) ?? EMPTY_WEEK() }));
    rows.sort((a, b) => r3(b.w.total) - r3(a.w.total) || r3(b.w.dropped) - r3(a.w.dropped));
    const ranks = assignRanks(rows, (a, b) => r3(a.w.total) === r3(b.w.total) && r3(a.w.dropped) === r3(b.w.dropped));
    return new Map(rows.map((r, i) => [r.id, ranks[i]]));
}

/** One team's season total. A week with no lineup is a 0, so it can be the one dropped. */
function seasonTotal(byWeek: Map<number, TeamWeek> | undefined, throughWeek: number, rules: SeasonRules): { total: number; droppedWeek: number | null } {
    const score = (w: number) => byWeek?.get(w)?.total ?? 0;
    const first = firstCounting(rules);
    const lastFinished = rules.live ? throughWeek - 1 : throughWeek;
    let total = 0;
    for (let w = first; w <= throughWeek; w++) total += score(w);
    // With only one finished week there's nothing to choose between, so it stays.
    if (!rules.practiceAndDrop || lastFinished <= first) return { total: r3(total), droppedWeek: null };
    let droppedWeek = first;
    for (let w = first + 1; w <= lastFinished; w++) if (r3(score(w)) < r3(score(droppedWeek))) droppedWeek = w;
    return { total: r3(total - score(droppedWeek)), droppedWeek };
}

/**
 * Season ranking through `throughWeek`: total, then weekly wins, then the
 * most recent week's score (PRD 10.4 season tiebreaks; there is no
 * head-to-head in this format). A practice week adds no points or weekly wins, so
 * while it's the only week, teams rank by its score.
 */
function rankSeason(teams: LeagueTeam[], weeks: Map<number, Map<number, TeamWeek>>, throughWeek: number, rules: SeasonRules) {
    const winsBy = new Map<number, number>();
    for (let w = firstCounting(rules); w <= throughWeek; w++) {
        const wr = rankWeek(teams, weeks, w);
        const anyScore = teams.some((t) => (weeks.get(t.memberId)?.get(w)?.total ?? 0) > 0);
        if (!anyScore) continue;
        for (const [id, rank] of wr) if (rank === 1) winsBy.set(id, (winsBy.get(id) ?? 0) + 1);
    }
    const rows = teams.map((t) => {
        return {
            id: t.memberId,
            ...seasonTotal(weeks.get(t.memberId), throughWeek, rules),
            wins: winsBy.get(t.memberId) ?? 0,
            last: r3(weeks.get(t.memberId)?.get(throughWeek)?.total ?? 0)
        };
    });
    rows.sort((a, b) => b.total - a.total || b.wins - a.wins || b.last - a.last || a.id - b.id);
    const ranks = assignRanks(rows, (a, b) => a.total === b.total && a.wins === b.wins && a.last === b.last);
    return new Map(rows.map((r, i) => [r.id, { rank: ranks[i], total: r.total, droppedWeek: r.droppedWeek, wins: r.wins }]));
}

/** Whether any team in the league has a score yet, in any week. */
export const anyScored = (weeks: Map<number, Map<number, TeamWeek>>) => Array.from(weeks.values()).some((byWeek) => Array.from(byWeek.values()).some((w) => w.scored > 0));

export function buildStandings(teams: LeagueTeam[], weeks: Map<number, Map<number, TeamWeek>>, week: number, rules: SeasonRules = EVERY_WEEK): StandingRow[] {
    if (teams.length === 0) return [];
    const now = rankSeason(teams, weeks, week, rules);
    const prev = week > rules.firstWeek ? rankSeason(teams, weeks, week - 1, { ...rules, live: false }) : null;
    const weekRanks = rankWeek(teams, weeks, week);
    const leader = Math.max(...Array.from(now.values()).map((v) => v.total));
    const rows: StandingRow[] = teams.map((team) => {
        const s = now.get(team.memberId)!;
        const p = prev?.get(team.memberId) ?? null;
        const prevHadScores = prev ? Array.from(prev.values()).some((v) => v.total > 0) : false;
        const prevRank = p && prevHadScores ? p.rank : null;
        return {
            team,
            rank: s.rank,
            prevRank,
            movement: prevRank === null ? 0 : prevRank - s.rank,
            total: s.total,
            droppedWeek: s.droppedWeek,
            week: weeks.get(team.memberId)?.get(week) ?? null,
            weekRank: weekRanks.get(team.memberId) ?? teams.length,
            weeklyWins: s.wins,
            behind: r3(leader - s.total)
        };
    });
    rows.sort((a, b) => a.rank - b.rank || a.team.teamName.localeCompare(b.team.teamName));
    return rows;
}
