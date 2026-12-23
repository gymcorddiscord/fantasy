/** What a league host can do to a team or the whole league. The database checks who's asking and does the work (host_tools.sql). */
import { api, forgetInviteCode, HOST_ONLY_TEAM_NAME } from './api';
import { syncDiscord, fetchLeagueDiscord, removePost } from './discord';
import { announceLeaguesChanged } from './firstRun';
import { supabase } from './supabase';
import { tradeErrorMessage } from './trades';

async function call<T>(name: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await supabase.rpc(name, args);
    if (error) throw error;
    return data as T;
}

/** `left` means the team is out of the league. Otherwise it was emptied, and keeps its place in the standings. */
export async function removeTeam(leagueId: number, memberId: number): Promise<{ left: boolean; gymnasts: number }> {
    const result = await call<{ left: boolean; gymnasts: number }>('host_remove_team', { p_member: memberId });
    syncDiscord(leagueId);
    return result;
}

/** With `lock`, the player can't change the name themselves. */
export const renameTeam = (memberId: number, name: string, lock: boolean) => call<void>('host_rename_team', { p_member: memberId, p_name: name, p_lock: lock });

/** `left` means the old host had no team, so they're out of the league now. */
export async function handOverLeague(leagueId: number, memberId: number): Promise<{ left: boolean }> {
    const result = await call<{ left: boolean }>('hand_over_league', { p_member: memberId });
    forgetInviteCode(leagueId);
    syncDiscord(leagueId);
    announceLeaguesChanged();
    return result;
}

/** The bot can only take the Discord post down while the league exists, so that goes first. */
export async function deleteLeague(leagueId: number, name: string): Promise<void> {
    if ((await fetchLeagueDiscord(leagueId))?.isUp) await removePost(leagueId);
    await call<void>('delete_league', { p_league: leagueId, p_name: name });
    forgetInviteCode(leagueId);
    announceLeaguesChanged();
}

export function hostToolError(e: unknown): string {
    const message = (e as { message?: string })?.message ?? '';
    if (message.includes('league_id_team_name')) return 'That team name is already taken in this league.';
    if (message.includes('team_name_not_host_label')) return `A team can't be called ${HOST_ONLY_TEAM_NAME}.`;
    if (message.includes('team_name_readable')) return 'That name has characters people can’t see or read. Try another.';
    return tradeErrorMessage(e);
}

/** Where someone goes when they're no longer in the league on screen. */
export async function pageAfterLeague(): Promise<string> {
    return (await api.myLeagues().catch(() => [])).length > 0 ? '/home' : '/join';
}
