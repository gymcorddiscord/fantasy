/** Duel: partners swap one gymnast for another, once a week. The rules are in the database (20270328_partner_swaps.sql). */
import { Gymnast, GYMNAST_SELECT, League, toGymnast } from './api';
import type { LeagueTeam } from './standings';
import { lockAt } from './season';
import { supabase } from './supabase';

/** What the database writes on the History entry. */
export const PARTNER_SWAP = 'Partner swap';

export type SwapStatus = 'pending' | 'done' | 'declined' | 'cancelled' | 'failed';

export interface PartnerSwap {
    id: number;
    /** Your team asked, so your partner answers. */
    mine: boolean;
    /** The gymnast leaving your team, and the one joining it. */
    give: Gymnast;
    get: Gymnast;
    status: SwapStatus;
    note: string | null;
}

export const partnerSwapsOn = (l: Pick<League, 'format' | 'partnerSwaps' | 'tradeMode'>) => l.format === 'duel' && l.partnerSwaps && l.tradeMode !== 'none';

export const partnerOf = (memberId: number, teams: LeagueTeam[]) => {
    const group = teams.find((t) => t.memberId === memberId)?.group ?? null;
    return group === null ? undefined : teams.find((t) => t.group === group && t.memberId !== memberId);
};

/** The pair's swap to show for the week that locks next: the one waiting or done, or else how the newest one ended. */
export async function fetchPartnerSwap(memberId: number, season: number, week: number): Promise<PartnerSwap | null> {
    const { data, error } = await supabase
        .from('partner_swaps')
        .select(`id, from_member_id, status, result_note, give:gymnasts!partner_swaps_give_id_fkey ( ${GYMNAST_SELECT} ), get:gymnasts!partner_swaps_get_id_fkey ( ${GYMNAST_SELECT} )`)
        .or(`from_member_id.eq.${memberId},to_member_id.eq.${memberId}`)
        .eq('season_year', season)
        .eq('week_number', week)
        .order('id', { ascending: false })
        .limit(1);
    if (error) throw error;
    const r = data?.[0] as any;
    if (!r) return null;
    const mine = r.from_member_id === memberId;
    return { id: r.id, mine, give: toGymnast(mine ? r.give : r.get), get: toGymnast(mine ? r.get : r.give), status: r.status, note: r.result_note };
}

/** Gymnasts who joined either team since the last lock. They can't be swapped until the next one. */
export async function fetchNewThisWeek(memberIds: number[], season: number, week: number): Promise<Set<number>> {
    const { data, error } = await supabase.from('roster_gymnasts').select('gymnast_id').in('league_member_id', memberIds).gte('created_at', lockAt(season, week - 1).toISOString());
    if (error) throw error;
    return new Set((data ?? []).map((r) => r.gymnast_id));
}

async function run(fn: string, args: Record<string, unknown>) {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) throw error;
    return data;
}

export const askPartnerSwap = (memberId: number, give: number, get: number) => run('ask_partner_swap', { p_member: memberId, p_give: give, p_get: get });
export const answerPartnerSwap = (id: number, yes: boolean) => run('answer_partner_swap', { p_id: id, p_yes: yes }) as Promise<SwapStatus>;
export const cancelPartnerSwap = (id: number) => run('cancel_partner_swap', { p_id: id }) as Promise<SwapStatus>;
export const setPartnerSwaps = (leagueId: number, on: boolean) => run('set_partner_swaps', { p_league: leagueId, p_on: on });
