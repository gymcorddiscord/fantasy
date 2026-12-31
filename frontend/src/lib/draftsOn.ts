import type { LeagueMembership } from './api';
import { draftNow, slowStarted, type DraftNow } from './draftNow';
import { isPreDraft } from './predraft';
import { supabase } from './supabase';
import type { DraftView } from './useSharedDraft';

/** Asks the database about each draft that could be running. One that can't be reached is left out. */
export async function askDrafts(memberships: LeagueMembership[], now: Date): Promise<Map<number, DraftNow>> {
    const could = memberships.filter((m) => m.league.draftStyle === 'live' && isPreDraft(m.league) && (!m.league.slowDraft || slowStarted(m, now)));
    const found = new Map<number, DraftNow>();
    await Promise.all(
        could.map(async (m) => {
            const { data, error } = await supabase.rpc('live_draft_sync', { p_league: m.leagueId, p_have: 0, p_undos: 0, p_here: false });
            if (!error) found.set(m.leagueId, draftNow(data as DraftView | null, m.id));
        })
    );
    return found;
}
