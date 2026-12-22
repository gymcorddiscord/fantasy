/**
 * Teams removed after 3 weeks in a row with no lineup, and teams one missed week away from it. The database decides who
 * that is, who may see it, and that only the league host can undo it; this only fetches and saves.
 */
import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';
import { useSeason } from './SeasonContext';
import { LeagueMembership } from './api';

export interface InactiveTeam {
    /** Null once the player has left the league. */
    memberId: number | null;
    teamName: string;
    /** Weeks missed in a row, for a team being warned. */
    missed: number;
    /** With 3 or more missed: when the team is removed. */
    dueAt: Date | null;
    /** Set for a removed team. */
    removed: { id: number; at: string; gymnasts: number; stillFree: number } | null;
}

async function fetchInactiveTeams(leagueId: number): Promise<InactiveTeam[]> {
    const { data, error } = await supabase.rpc('inactive_teams', { p_league: leagueId });
    if (error) throw error;
    return ((data as any[]) ?? []).map((r) => ({
        memberId: r.member_id,
        teamName: r.team_name,
        missed: r.missed ?? 0,
        dueAt: r.due_at ? new Date(r.due_at) : null,
        removed: r.removed_id ? { id: r.removed_id, at: r.removed_at, gymnasts: r.gymnasts, stillFree: r.still_free } : null
    }));
}

/** Loads once per league. Nothing can be missed before Week 2 locks, so it doesn't ask until then. If it fails, the page just goes without. */
export function useInactiveTeams(membership: LeagueMembership | null) {
    const season = useSeason();
    const [teams, setTeams] = useState<InactiveTeam[]>([]);
    const leagueId = membership?.leagueId;
    const started = season.phase === 'postseason' || (season.phase !== 'preseason' && season.week > 2);
    const reload = useCallback(async () => {
        if (!leagueId || !started) return setTeams([]);
        await fetchInactiveTeams(leagueId).then(setTeams).catch(() => {});
    }, [leagueId, started]);
    useEffect(() => {
        reload();
    }, [reload]);
    const of = (memberId: number) => teams.find((t) => t.memberId === memberId) ?? null;
    return { teams, of, reload };
}

export async function restoreTeam(removedId: number): Promise<{ back: number; total: number; left: boolean }> {
    const { data, error } = await supabase.rpc('restore_removed_team', { p_removed: removedId });
    if (error) throw error;
    return data as { back: number; total: number; left: boolean };
}
