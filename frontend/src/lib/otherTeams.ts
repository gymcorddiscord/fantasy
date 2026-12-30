import { useEffect, useState } from 'react';
import { isLeftover, without, type PoolLimit } from './draftPool';
import { supabase } from './supabase';
import { tradeErrorMessage } from './trades';

/** The gymnasts you said you drafted on another site or in a spreadsheet. They only count until this league has drafted, and nobody else can read them. */
export async function fetchElsewhere(leagueId: number, userId: string): Promise<number[]> {
    const { data, error } = await supabase
        .from('elsewhere_gymnasts')
        .select('gymnast_ids, leagues!inner ( id )')
        .eq('league_id', leagueId)
        .eq('user_id', userId)
        .is('leagues.autodraft_completed_at', null)
        .maybeSingle();
    if (error) throw error;
    return (data?.gymnast_ids as number[] | undefined) ?? [];
}

/** Saves the whole list. The database refuses it once the draft starts, or when it leaves too few to pick from. */
export async function saveElsewhere(memberId: number, ids: number[]): Promise<void> {
    const { error } = await supabase.rpc('save_elsewhere_gymnasts', { p_member: memberId, p_gymnasts: ids });
    if (error) throw new Error(tradeErrorMessage(error));
}

/** A leftover league's limit for one player, without everyone on their other teams, here or elsewhere. Other leagues' limits come back as they are. */
export async function poolFor(limit: PoolLimit, leagueId: number, userId: string): Promise<PoolLimit> {
    if (!isLeftover(limit)) return limit;
    const [{ data, error }, elsewhere] = await Promise.all([
        supabase.from('roster_gymnasts').select('gymnast_id, league_members!inner ( user_id )').eq('league_members.user_id', userId).neq('league_id', leagueId),
        fetchElsewhere(leagueId, userId)
    ]);
    if (error) throw error;
    // In order, so the same teams always give the same text.
    return without(limit, [...new Set([...(data ?? []).map((r) => r.gymnast_id as number), ...elsewhere])].sort((a, b) => a - b));
}

/** The same for a page that's already open. A new `version` loads it again. It's the league's own limit until the other teams load, and if they don't: the database checks every pick itself. */
export function usePoolFor(limit: PoolLimit, leagueId: number | undefined, userId: string | undefined, version = 0): PoolLimit {
    const [mine, setMine] = useState<{ key: string; limit: PoolLimit } | null>(null);
    const key = `${leagueId}:${userId}:${limit}`;
    useEffect(() => {
        if (!isLeftover(limit) || !leagueId || !userId) return;
        let cancelled = false;
        poolFor(limit, leagueId, userId).then(
            (x) => !cancelled && setMine({ key, limit: x }),
            () => {}
        );
        return () => {
            cancelled = true;
        };
    }, [key, version]); // eslint-disable-line react-hooks/exhaustive-deps
    return mine?.key === key ? mine.limit : limit;
}
