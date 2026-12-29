import { api, type LeagueMembership } from './api';
import { fetchLockedRoster } from './bestPossible';
import { computeWeekBreakdown, fetchMeetSchedule, fetchScoresIn, fetchSelections, fetchWeekScores, isScorePending } from './lineups';
import { now, weekFinished, weekStatus } from './season';
import { supabase } from './supabase';
import type { PlayedWeek } from './weekReport';

/**
 * True once every meet of the week is over and its scores have loaded. Most weeks that's Monday morning.
 * If we can't tell, it isn't: a score can still say "so far", but it can't be called final too soon.
 */
export async function fetchWeekFinished(season: number, week: number): Promise<boolean> {
    if (weekStatus(season, week) === 'final') return true;
    const { data } = await supabase.from('ncaa_meets').select('meet_date').eq('season_year', season).eq('week_number', week).order('meet_date', { ascending: false }).limit(1).maybeSingle();
    return data ? weekFinished(season, week, data.meet_date) : false;
}

/** How many could go up on an event that week. Locked weeks keep the rules they had. */
export async function fetchUpCount({ leagueId, league }: LeagueMembership, season: number, week: number): Promise<number> {
    const { data, error } = await supabase.from('league_scoring_periods').select('up_count').eq('league_id', leagueId).eq('season_year', season).lte('from_week', week).order('from_week', { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    return data?.up_count ?? league.upCount;
}

export interface WeekScore {
    week: number;
    total: number;
    /** Left out when nobody else in the league has a score that week. */
    rank?: number;
    teams: number;
    finished: boolean;
}

/** One team's score in a locked week and its place in the league, or null if nothing it put up has scored. */
export async function fetchWeekScore({ id, leagueId }: LeagueMembership, season: number, week: number): Promise<WeekScore | null> {
    const [{ data, error }, { count }, finished] = await Promise.all([
        supabase.from('team_week_scores').select('league_member_id, total, dropped_total, scored_count').eq('league_id', leagueId).eq('season_year', season).eq('week_number', week),
        // Teams that set no lineup have no row above, and still count in "1st of 8".
        supabase.from('league_members').select('id', { count: 'exact', head: true }).eq('league_id', leagueId).eq('is_playing', true),
        fetchWeekFinished(season, week)
    ]);
    if (error) throw error;
    const rows = (data ?? []).map((r) => ({ id: r.league_member_id, total: Math.round(Number(r.total) * 1000), dropped: Math.round(Number(r.dropped_total) * 1000), scored: Number(r.scored_count) }));
    const mine = rows.find((r) => r.id === id);
    if (!mine || mine.total === 0) return null;
    // The same order as the Leaderboard: the score, then the scores that didn't count.
    const ahead = rows.filter((r) => r.total > mine.total || (r.total === mine.total && r.dropped > mine.dropped)).length;
    return { week, total: mine.total / 1000, rank: rows.filter((r) => r.scored > 0).length > 1 ? ahead + 1 : undefined, teams: count ?? rows.length, finished };
}

/** Everything the picture of a past week needs, with the roster the team had that week. */
export async function loadPlayedWeek({ id, leagueId, league }: LeagueMembership, season: number, week: number): Promise<PlayedWeek> {
    const { roster: rows, countScore } = await fetchLockedRoster(id, { id: leagueId, countScore: league.countScore }, season, week, await api.rosterForMember(id));
    const ids = rows.map((r) => r.gymnastId);
    const [selections, scores, schedule, scoresIn] = await Promise.all([
        fetchSelections(id, season, week),
        fetchWeekScores(ids, season, week),
        fetchMeetSchedule(ids, season, week),
        fetchScoresIn(rows.map((r) => r.gymnast.team.id), season, week)
    ]);
    return {
        week,
        live: weekStatus(season, week) === 'live',
        countScore,
        roster: rows.map((r) => r.gymnast),
        results: computeWeekBreakdown(ids, selections, scores, countScore),
        pending: (g, e) => Boolean(selections.get(g.id)?.has(e)) && isScorePending(schedule[g.id] ?? [], g.team.id, e, scoresIn, now())
    };
}
