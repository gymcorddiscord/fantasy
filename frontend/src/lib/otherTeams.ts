import { useEffect, useState } from 'react';
import { isLeftover, without, type PoolLimit } from './draftPool';
import { supabase } from './supabase';

/** A leftover league's limit for one player, without everyone on their teams in other leagues. Other leagues' limits come back as they are. */
export async function poolFor(limit: PoolLimit, leagueId: number, userId: string): Promise<PoolLimit> {
    if (!isLeftover(limit)) return limit;
    const { data, error } = await supabase
        .from('roster_gymnasts')
        .select('gymnast_id, league_members!inner ( user_id )')
        .eq('league_members.user_id', userId)
        .neq('league_id', leagueId);
    if (error) throw error;
    // In order, so the same teams always give the same text.
    return without(limit, [...new Set((data ?? []).map((r) => r.gymnast_id as number))].sort((a, b) => a - b));
}

/** The same for a page that's already open. It's the league's own limit until the other teams load, and if they don't: the database checks every pick itself. */
export function usePoolFor(limit: PoolLimit, leagueId: number | undefined, userId: string | undefined): PoolLimit {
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
    }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
    return mine?.key === key ? mine.limit : limit;
}
