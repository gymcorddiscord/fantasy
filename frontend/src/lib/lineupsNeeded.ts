import type { LeagueMembership } from './api';
import { isPreDraft } from './predraft';
import type { SeasonState } from './season';
import { supabase } from './supabase';

/** Teams that could set a lineup for the open week: playing, drafted, and in a league that has started. */
export function canSetLineup(m: Pick<LeagueMembership, 'isPlaying' | 'league'>, season: Pick<SeasonState, 'phase' | 'week'>): boolean {
    return m.isPlaying && !isPreDraft(m.league) && season.phase !== 'postseason' && m.league.firstWeek <= season.week;
}

const DAY = 86400000;
const EVENTS = ['vault', 'bars', 'beam', 'floor'];

/** Teams (membership ids) to mark "Lineups not yet set". See `lineupNotSet` for the rule. */
export async function lineupsNeeded(memberships: LeagueMembership[], season: SeasonState): Promise<Set<number>> {
    const teams = memberships.filter((m) => canSetLineup(m, season));
    if (teams.length === 0) return new Set();
    let query = supabase
        .from('league_members')
        .select('id, roster_gymnasts (id), lineup_selections (event)')
        .in('id', teams.map((m) => m.id))
        .eq('lineup_selections.season_year', season.season)
        .eq('lineup_selections.week_number', season.week)
        .limit(1, { referencedTable: 'roster_gymnasts' });
    // After Week 1 one spot answers the question, which keeps this small however many leagues someone is in.
    if (season.week > 1) query = query.limit(1, { referencedTable: 'lineup_selections' });
    const { data, error } = await query;
    if (error) throw error;
    const upCount = new Map(teams.map((m) => [m.id, m.league.upCount]));
    return new Set(
        data
            // No gymnasts yet: there's nobody to put up.
            .filter((t) => t.roster_gymnasts.length > 0 && lineupNotSet(t.lineup_selections.map((s) => s.event), upCount.get(t.id)!, season))
            .map((t) => t.id)
    );
}

/**
 * Christa's rule (Dec 23 2026). Week 1 counts as not set until every event is full, however far off the lock is.
 * Later weeks count when nobody is up and the lock is within 7 days.
 */
export function lineupNotSet(spots: string[], upCount: number, season: Pick<SeasonState, 'week' | 'lockAt' | 'now'>): boolean {
    if (season.week === 1) return EVENTS.some((e) => spots.filter((s) => s === e).length < upCount);
    return spots.length === 0 && season.lockAt.getTime() - season.now.getTime() <= 7 * DAY;
}
