import { useEffect, useState } from 'react';
import { Gymnast, GYMNAST_SELECT, toGymnast } from './api';
import { inPool, PoolLimit } from './draftPool';
import { GYMCORD_RANKING, gymcordList } from './gymcordList';
import { supabase } from './supabase';

// The database returns at most this many rows at a time, and a list can hold every gymnast.
const PAGE = 1000;
// Removed ids travel in the web address, which can't be too long.
const DELETE_AT_ONCE = 200;

/** Lists longer than this get a search box. */
export const SEARCH_FROM = 10;

async function loadEntries(memberId: number, columns: string): Promise<any[]> {
    const rows: any[] = [];
    for (;;) {
        const { data, error } = await supabase
            .from('draft_list_entries')
            .select(columns)
            .eq('league_member_id', memberId)
            .order('rank')
            .order('gymnast_id')
            .range(rows.length, rows.length + PAGE - 1);
        if (error) throw error;
        rows.push(...(data ?? []));
        if ((data ?? []).length < PAGE) return rows;
    }
}

export async function loadDraftList(memberId: number): Promise<Gymnast[]> {
    const rows = await loadEntries(memberId, `rank, gymnasts ( ${GYMNAST_SELECT} )`);
    return rows.map((r) => toGymnast(r.gymnasts));
}

/** Just the gymnast ids, top choice first. */
export async function loadDraftListIds(memberId: number): Promise<number[]> {
    const rows = await loadEntries(memberId, 'gymnast_id');
    return rows.map((r) => r.gymnast_id);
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
    for (let i = 0; i < removed.length; i += DELETE_AT_ONCE) {
        const some = removed.slice(i, i + DELETE_AT_ONCE);
        const { error } = await supabase.from('draft_list_entries').delete().eq('league_member_id', memberId).in('gymnast_id', some);
        if (error) throw error;
        some.forEach((id) => stored.delete(id));
    }
}

/** Everyone healthy on the Gymcord list who's in the league's draft pool and isn't on this list yet, in Gymcord order. */
export async function gymcordAdditions(list: Gymnast[], poolLimit: PoolLimit): Promise<Gymnast[]> {
    const { data, error } = await supabase.from('gymnasts').select(GYMNAST_SELECT).in('id', GYMCORD_RANKING).eq('active', true).eq('injury_status', 'healthy');
    if (error) throw error;
    const byId = new Map((data ?? []).map((r: any) => [r.id as number, toGymnast(r)]));
    const have = new Set(list.map((g) => g.id));
    return gymcordList((id) => byId.has(id) && inPool(byId.get(id)!, poolLimit))
        .filter((id) => !have.has(id))
        .map((id) => byId.get(id)!);
}

/** Whether the Gymcord list has anyone healthy who isn't on this list yet. `inThisPool` is the part of the ranking the league can draft. False until both have loaded. */
export function useCanAddGymcord(offered: boolean, list: Gymnast[] | null, inThisPool: readonly number[]): boolean {
    const [ids, setIds] = useState<number[] | null>(null);
    useEffect(() => {
        if (!offered) return;
        let gone = false;
        supabase
            .from('gymnasts')
            .select('id')
            .in('id', GYMCORD_RANKING)
            .eq('active', true)
            .eq('injury_status', 'healthy')
            .then(({ data }) => {
                // If this didn't load, still offer the list. Adding it checks again.
                if (!gone) setIds(data ? data.map((r) => r.id as number) : GYMCORD_RANKING);
            });
        return () => {
            gone = true;
        };
    }, [offered]);
    if (!offered || !list || !ids) return false;
    const have = new Set(list.map((g) => g.id));
    const fits = new Set(inThisPool);
    const healthy = new Set(ids);
    return gymcordList((id) => healthy.has(id) && fits.has(id)).some((id) => !have.has(id));
}
