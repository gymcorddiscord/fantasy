import type { LeagueMembership } from './api';
import { lineupsNeeded } from './lineupsNeeded';
import { buildStandings, fetchTeamWeeks, type LeagueTeam } from './standings';
import { weekStatus, type SeasonState } from './season';
import { supabase } from './supabase';
import { tradeRequestsOpen } from './trades';

/** What a league is waiting on you for, and the page that deals with it. */
export interface LeagueNeed {
    /** Said by screen readers. On screen it's the symbol of the tab that deals with it. */
    label: string;
    /** Trades to review. Left out for a lineup. */
    trades?: number;
    path: string;
}

/** The leagues (by membership id) that need something from you: a lineup, or a trade to review if you're the host. */
export async function leagueNeeds(memberships: LeagueMembership[], season: SeasonState): Promise<Map<number, LeagueNeed>> {
    const [lineups, trades] = await Promise.all([lineupsNeeded(memberships, season), tradesToReview(memberships)]);
    const needs = new Map<number, LeagueNeed>();
    for (const m of memberships) {
        const waiting = trades.get(m.leagueId) ?? 0;
        // A lineup has a deadline, so it comes before a trade.
        if (lineups.has(m.id)) needs.set(m.id, { label: 'Lineups not yet set', path: `/leagues/${m.id}/lineups` });
        else if (waiting > 0) needs.set(m.id, { label: `${waiting} ${waiting === 1 ? 'trade' : 'trades'} to review`, trades: waiting, path: `/leagues/${m.id}/trades?tab=host` });
    }
    return needs;
}

/** League id -> trade requests waiting on you as the host. */
async function tradesToReview(memberships: LeagueMembership[]): Promise<Map<number, number>> {
    const hosted = memberships.filter((m) => m.league.commissionerId === m.userId && tradeRequestsOpen(m.league)).map((m) => m.leagueId);
    const count = new Map<number, number>();
    if (hosted.length === 0) return count;
    const { data, error } = await supabase.from('trade_requests').select('league_id').in('league_id', hosted).eq('status', 'pending');
    if (error) throw error;
    for (const r of data) count.set(r.league_id, (count.get(r.league_id) ?? 0) + 1);
    return count;
}

// Working out places reads every team's weeks, so keep the answer for a while.
const KEEP_MS = 10 * 60000;
let kept: { key: string; at: number; places: Map<number, number> } | null = null;

/** Your season place in each league (by membership id), once a week has locked. The same sums as the Leaderboard. */
export async function myPlaces(memberships: LeagueMembership[], season: SeasonState): Promise<Map<number, number>> {
    const week = season.phase === 'preseason' ? 0 : season.phase === 'postseason' ? season.lastWeek : season.week - 1;
    // In a league's first week, or its practice week alone, there's no season total to be placed by.
    const counting = memberships.filter((m) => m.isPlaying && week >= m.league.firstWeek + (m.league.practiceAndDrop ? 1 : 0));
    if (counting.length === 0) return new Map();
    const key = `${season.season}-${week}-${counting.map((m) => m.id).join()}`;
    if (kept?.key === key && Date.now() - kept.at < KEEP_MS) return kept.places;

    const { data, error } = await supabase.from('league_members').select('id, league_id').in('league_id', counting.map((m) => m.leagueId)).eq('is_playing', true);
    if (error) throw error;
    const live = weekStatus(season.season, week, season.now) === 'live';
    const places = new Map<number, number>();
    await Promise.all(
        counting.map(async (m) => {
            const teams = data.filter((t) => t.league_id === m.leagueId).map((t) => ({ memberId: t.id, teamName: '' }) as LeagueTeam);
            const weeks = await fetchTeamWeeks(m.leagueId, season.season);
            // Nobody has a score yet: a place would mean nothing.
            if (![...weeks.values()].some((w) => [...w.values()].some((t) => t.scored > 0))) return;
            const { firstWeek, practiceAndDrop } = m.league;
            const mine = buildStandings(teams, weeks, week, { firstWeek, practiceAndDrop, live }).find((r) => r.team.memberId === m.id);
            if (mine) places.set(m.id, mine.rank);
        })
    );
    kept = { key, at: Date.now(), places };
    return places;
}
