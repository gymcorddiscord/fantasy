import { useCallback, useState } from 'react';
import { api, Gymnast, LeagueMembership } from './api';
import { loadDraftList } from './draftList';
import { useLoad } from './refresh';
import { supabase } from './supabase';

export interface OtherList {
    team: LeagueMembership;
    list: Gymnast[];
}

/**
 * Draft lists of your teams in other leagues. The page only asks whether there are any;
 * the lists themselves load when you open the pop-up. The database never shows anyone else's.
 */
export function useOtherLists(memberId: number) {
    const [any, setAny] = useState(false);
    useLoad(
        async (run) => {
            const { data, error } = await supabase.from('draft_list_entries').select('league_member_id').neq('league_member_id', memberId).limit(1);
            // Only a shortcut is missing, so there's nothing to tell anyone.
            if (!error && !run.stale) setAny((data ?? []).length > 0);
        },
        [memberId]
    );
    const load = useCallback(async (): Promise<OtherList[]> => {
        const teams = (await api.myLeagues()).filter((m) => m.id !== memberId && m.isPlaying);
        const lists = await Promise.all(teams.map(async (team) => ({ team, list: await loadDraftList(team.id) })));
        return lists.filter((x) => x.list.length > 0);
    }, [memberId]);
    return { any, load };
}
