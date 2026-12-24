import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';
import { useRefresh } from './refresh';

/**
 * Teams (membership ids) with nobody up for the open week. The database answers only in the last 2 days before the lock,
 * and never says who is in a lineup. If it fails, the page just goes without.
 */
export function useLineupsMissing(leagueId: number | undefined, week: number): Set<number> {
    const [missing, setMissing] = useState<Set<number>>(new Set());
    const asked = useRef(0);
    const load = useCallback(async () => {
        const ask = ++asked.current;
        if (!leagueId) return;
        const { data, error } = await supabase.rpc('teams_without_lineup', { p_league: leagueId });
        // An answer that comes after the week or league changed is about the old one.
        if (!error && ask === asked.current) setMissing(new Set((data as number[] | null) ?? []));
        // The week isn't sent (the database knows it), but a new one needs a new answer.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [leagueId, week]);
    useEffect(() => {
        setMissing(new Set());
        load();
    }, [load]);
    useRefresh(load);
    return missing;
}
