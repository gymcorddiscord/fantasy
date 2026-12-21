/**
 * Waiver wire, commissioner roster moves and transaction history. Every rule
 * (who may file, roster size, one award per round, idempotent processing) is
 * enforced in the database; this file only shapes data for the Trades page.
 */
import { supabase } from './supabase';
import { Gymnast, GYMNAST_SELECT, toGymnast } from './api';

export type ClaimStatus = 'pending' | 'won' | 'lost' | 'invalid' | 'cancelled';

export interface WaiverClaim {
    id: number;
    rank: number;
    status: ClaimStatus;
    resultNote: string | null;
    add: Gymnast;
    drop: Gymnast | null;
    updatedAt: string;
}

const CLAIM_SELECT = `id, rank, status, result_note, updated_at,
    add:gymnasts!waiver_claims_add_gymnast_id_fkey ( ${GYMNAST_SELECT} ),
    drop:gymnasts!waiver_claims_drop_gymnast_id_fkey ( ${GYMNAST_SELECT} )`;

function toClaim(r: any): WaiverClaim {
    return {
        id: r.id,
        rank: r.rank,
        status: r.status,
        resultNote: r.result_note,
        add: toGymnast(r.add),
        drop: r.drop ? toGymnast(r.drop) : null,
        updatedAt: r.updated_at
    };
}

export async function fetchMyClaims(memberId: number): Promise<{ pending: WaiverClaim[]; recent: WaiverClaim[] }> {
    const [pending, recent] = await Promise.all([
        supabase.from('waiver_claims').select(CLAIM_SELECT).eq('league_member_id', memberId).eq('status', 'pending').order('rank').order('id'),
        supabase
            .from('waiver_claims')
            .select(CLAIM_SELECT)
            .eq('league_member_id', memberId)
            .in('status', ['won', 'lost', 'invalid'])
            .order('updated_at', { ascending: false })
            .limit(12)
    ]);
    if (pending.error) throw pending.error;
    if (recent.error) throw recent.error;
    return { pending: (pending.data ?? []).map(toClaim), recent: (recent.data ?? []).map(toClaim) };
}

export async function fileClaim(leagueId: number, memberId: number, addId: number, dropId: number | null, rank: number) {
    const { error } = await supabase
        .from('waiver_claims')
        .insert({ league_id: leagueId, league_member_id: memberId, add_gymnast_id: addId, drop_gymnast_id: dropId, rank });
    if (error) throw error;
}

export async function updateClaim(id: number, patch: { rank?: number; drop_gymnast_id?: number | null }) {
    const { error } = await supabase.from('waiver_claims').update(patch).eq('id', id);
    if (error) throw error;
}

export async function cancelClaim(id: number) {
    const { error, count } = await supabase.from('waiver_claims').delete({ count: 'exact' }).eq('id', id);
    if (error) throw error;
    if (count === 0) throw new Error('That claim was already processed.');
}

/** Rewrites ranks 1..n in the given order. */
export async function reorderClaims(ids: number[]) {
    await Promise.all(ids.map((id, i) => updateClaim(id, { rank: i + 1 })));
}

export async function nextWaiverRun(leagueId: number): Promise<Date | null> {
    const { data, error } = await supabase.rpc('next_waiver_run', { p_league: leagueId });
    if (error || !data) return null;
    return new Date(data as string);
}

/** Member ids in first-round waiver order (first = first pick). */
export async function waiverBaseOrder(leagueId: number): Promise<number[]> {
    const { data, error } = await supabase.rpc('waiver_base_order', { p_league: leagueId });
    if (error) throw error;
    return (data as number[]) ?? [];
}

export async function pendingCounts(leagueId: number): Promise<Record<number, number>> {
    const { data, error } = await supabase.rpc('waiver_pending_counts', { p_league: leagueId });
    if (error) throw error;
    const out: Record<number, number> = {};
    for (const r of (data as any[]) ?? []) out[r.league_member_id] = r.pending;
    return out;
}

export interface LastRun {
    finishedAt: string | null;
    awarded: number;
    failed: number;
    manual: boolean;
}

export async function lastWaiverRun(leagueId: number): Promise<LastRun | null> {
    const { data } = await supabase
        .from('waiver_runs')
        .select('finished_at, awarded, failed, scheduled_for')
        .eq('league_id', leagueId)
        .order('started_at', { ascending: false })
        .limit(1);
    const r = data?.[0];
    return r ? { finishedAt: r.finished_at, awarded: r.awarded, failed: r.failed, manual: r.scheduled_for === null } : null;
}

export async function processWaiversNow(leagueId: number, requestId: string): Promise<{ awarded: number; failed: number; repeat: boolean }> {
    const { data, error } = await supabase.rpc('process_waivers_now', { p_league: leagueId, p_request: requestId });
    if (error) throw error;
    return data as { awarded: number; failed: number; repeat: boolean };
}

export interface RosterMove {
    gymnastId: number;
    fromMemberId: number | null;
    toMemberId: number | null;
}

export async function commissionerMove(leagueId: number, moves: RosterMove[], note: string) {
    const { error } = await supabase.rpc('commissioner_roster_move', {
        p_league: leagueId,
        p_moves: moves.map((m) => ({ gymnast_id: m.gymnastId, from_member_id: m.fromMemberId, to_member_id: m.toMemberId })),
        p_note: note
    });
    if (error) throw error;
}

// ---- history ---------------------------------------------------------------

export type TxKind = 'add' | 'drop' | 'waiver' | 'trade' | 'commissioner' | 'autodraft';

export interface TxItem {
    memberId: number | null;
    teamName: string;
    action: 'add' | 'drop';
    gymnast: { id: number; name: string; school: string; logoUrl: string | null; color: string | null };
}

export interface Transaction {
    id: number;
    kind: TxKind;
    note: string | null;
    createdAt: string;
    items: TxItem[];
}

export async function fetchHistory(leagueId: number, limit = 80): Promise<Transaction[]> {
    const { data, error } = await supabase
        .from('league_transactions')
        .select(
            `id, kind, note, created_at,
             league_transaction_items ( league_member_id, team_name, action, gymnast_id,
                 gymnasts ( id, first_name, last_name, ncaa_teams ( short_name, logo_url, primary_color ) ) )`
        )
        .eq('league_id', leagueId)
        .order('created_at', { ascending: false })
        .limit(limit);
    if (error) throw error;
    return (data ?? [])
        .map((t: any) => ({
            id: t.id,
            kind: t.kind,
            note: t.note,
            createdAt: t.created_at,
            items: (t.league_transaction_items ?? []).map((i: any) => ({
                memberId: i.league_member_id,
                teamName: i.team_name,
                action: i.action,
                gymnast: {
                    id: i.gymnast_id,
                    name: i.gymnasts ? `${i.gymnasts.first_name} ${i.gymnasts.last_name}` : 'Gymnast',
                    school: i.gymnasts?.ncaa_teams?.short_name ?? '',
                    logoUrl: i.gymnasts?.ncaa_teams?.logo_url ?? null,
                    color: i.gymnasts?.ncaa_teams?.primary_color ?? null
                }
            }))
        }))
        .filter((t) => t.items.length > 0);
}

/** Friendly copy for database rule errors. */
export function tradeErrorMessage(err: unknown): string {
    const e = err as { code?: string; message?: string };
    if (e?.code === '23505') return 'You already have that exact claim pending.';
    if (e?.message && (e.code === '23514' || e.code === '42501' || e.code === 'P0001')) return e.message;
    if (e?.message && !/fetch|network/i.test(e.message)) return e.message;
    return "Couldn't save that. Check your connection and try again.";
}
