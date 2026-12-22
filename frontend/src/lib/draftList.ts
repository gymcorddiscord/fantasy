import { Gymnast, GYMNAST_SELECT, toGymnast } from './api';
import { supabase } from './supabase';

export const MAX_LIST = 300;

export async function loadDraftList(memberId: number): Promise<Gymnast[]> {
    const { data, error } = await supabase
        .from('draft_list_entries')
        .select(`rank, gymnasts ( ${GYMNAST_SELECT} )`)
        .eq('league_member_id', memberId)
        .order('rank');
    if (error) throw error;
    return (data ?? []).map((r: any) => toGymnast(r.gymnasts));
}

/**
 * Saves the list in place: ranks first, then removals, so the draft never
 * finds it empty halfway through. `stored` holds the ids that may be in the
 * database. It's kept up to date here, even when a save fails partway, so
 * trying again still clears out everyone who was removed.
 */
export async function saveDraftList(memberId: number, list: Gymnast[], stored: Set<number>): Promise<void> {
    if (list.length > 0) {
        list.forEach((g) => stored.add(g.id));
        const { error } = await supabase
            .from('draft_list_entries')
            .upsert(list.map((g, i) => ({ league_member_id: memberId, gymnast_id: g.id, rank: i + 1 })));
        if (error) throw error;
    }
    const keep = new Set(list.map((g) => g.id));
    const removed = [...stored].filter((id) => !keep.has(id));
    if (removed.length > 0) {
        const { error } = await supabase.from('draft_list_entries').delete().eq('league_member_id', memberId).in('gymnast_id', removed);
        if (error) throw error;
        removed.forEach((id) => stored.delete(id));
    }
}
