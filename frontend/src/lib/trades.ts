import { firstWaiverRun, formatWhen, isWeekLocked, lockAt, seasonFor, waiverRunLocal } from './season';
/**
 * Waiver wire, commissioner roster moves and transaction history. Every rule
 * (who may file, roster size, one award per round, idempotent processing) is
 * enforced in the database; this file only shapes data for the Trades page.
 */
import { supabase } from './supabase';
import { LIST_LIMIT } from './tradeList';
import { PoolLimit, poolWords } from './draftPool';
import { turnLength } from './slowDraft';
import { oneOfEach } from './everyTeam';
import { formatName, LeagueFormat, PlacedBy } from './groups';
import { aliasGymnasts, type AliasPool } from './aliases';
import { AVERAGES_SEASON, Gymnast, GYMNAST_SELECT, League, toGymnast, TradeMode, WaiverFirst } from './api';

export type ClaimStatus = 'pending' | 'won' | 'lost' | 'invalid' | 'cancelled';

export interface WaiverClaim {
    id: number;
    rank: number;
    status: ClaimStatus;
    /** The alias it was for, while nobody knew who that was. */
    aliasId?: number;
    resultNote: string | null;
    add: Gymnast;
    drop: Gymnast | null;
    updatedAt: string;
    /** The waiver run that settled it. */
    runId: number | null;
}

const CLAIM_SELECT = 'id, rank, status, result_note, updated_at, run_id, add_gymnast_id, add_alias_id, drop_gymnast_id';

const byAlias = (pool: AliasPool | null) => new Map((pool ? aliasGymnasts(pool) : []).map((g) => [-g.id, g]));

/** With aliases, a trade is for the alias until it goes through. Then it's for the gymnast. */
export async function fetchMyClaims(memberId: number, pool: AliasPool | null = null): Promise<{ pending: WaiverClaim[]; recent: WaiverClaim[] }> {
    const mine = () => supabase.from('waiver_claims').select(CLAIM_SELECT).eq('league_member_id', memberId);
    const [pending, recent] = await Promise.all([
        mine().eq('status', 'pending').order('rank').order('id'),
        mine()
            .in('status', ['won', 'lost', 'invalid'])
            .order('updated_at', { ascending: false })
            .order('id', { ascending: false })
            // Three lists as long as they can be: the page shows one line per gymnast, not one per trade.
            .limit(3 * LIST_LIMIT)
    ]);
    if (pending.error) throw pending.error;
    if (recent.error) throw recent.error;
    // A long list has the same few gymnasts over and over, so each one is loaded once.
    const ids = [...new Set([...pending.data, ...recent.data].flatMap((r) => [r.add_gymnast_id, r.drop_gymnast_id]).filter((id): id is number => id !== null))];
    const people = new Map<number, Gymnast>();
    if (ids.length) {
        const { data, error } = await supabase.from('gymnasts').select(GYMNAST_SELECT).in('id', ids);
        if (error) throw error;
        for (const r of data) people.set((r as any).id, toGymnast(r as any));
    }
    const aliases = byAlias(pool);
    const toClaim = (r: any): WaiverClaim[] => {
        const add = r.add_gymnast_id === null ? aliases.get(r.add_alias_id) : people.get(r.add_gymnast_id);
        const drop = r.drop_gymnast_id === null ? null : people.get(r.drop_gymnast_id);
        return add && drop !== undefined ? [{ id: r.id, rank: r.rank, status: r.status, aliasId: r.add_alias_id ?? undefined, resultNote: r.result_note, add, drop, updatedAt: r.updated_at, runId: r.run_id }] : [];
    };
    return { pending: pending.data.flatMap(toClaim), recent: recent.data.flatMap(toClaim) };
}

/** Adds trades to the end of a team's list, in this order. One insert, so either all of them are saved or none. */
export async function fileClaims(leagueId: number, memberId: number, trades: { addId: number; dropId: number | null }[], firstRank: number) {
    const { error } = await supabase
        .from('waiver_claims')
        .insert(trades.map((t, i) => ({ league_id: leagueId, league_member_id: memberId, ...(t.addId < 0 ? { add_alias_id: -t.addId } : { add_gymnast_id: t.addId }), drop_gymnast_id: t.dropId, rank: firstRank + i })));
    if (error) throw error;
}

export async function updateClaim(id: number, patch: { drop_gymnast_id: number | null }) {
    const { error } = await supabase.from('waiver_claims').update(patch).eq('id', id);
    if (error) throw error;
}

export async function cancelClaim(id: number) {
    const { error, count } = await supabase.from('waiver_claims').delete({ count: 'exact' }).eq('id', id);
    if (error) throw error;
    if (count === 0) throw new Error('Waivers already ran for that trade.');
}

/** Puts a team's whole list in this order. */
export async function reorderClaims(memberId: number, ids: number[]) {
    const { error } = await supabase.rpc('order_trade_list', { p_member: memberId, p_ids: ids });
    if (error) throw error;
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

export type TxKind = 'add' | 'drop' | 'waiver' | 'trade' | 'commissioner' | 'autodraft' | 'rules' | 'left' | 'draft_canceled';

export interface TxItem {
    memberId: number | null;
    teamName: string;
    action: 'add' | 'drop';
    gymnast: { id: number; name: string; school: string; logoUrl: string | null; color: string | null };
}

/** One thing the league host changed, or a team that quit. The database writes these (log_league_rules, set_draft_order, log_member_left). */
export interface LeagueChange {
    what: string;
    from?: unknown;
    to?: unknown;
    team?: string;
    gymnasts?: number;
    /** The league host removed the team; the player didn't quit. */
    by_host?: boolean;
    /** For a canceled draft: how many picks were thrown out. */
    picks?: number;
    /** For an injury draft: how many gymnasts can be dropped, or what changed. */
    count?: number;
    added?: string[];
    removed?: string[];
    order?: boolean;
    /** For a new league host: the user id of the one before. */
    was?: string;
}

export interface Transaction {
    id: number;
    kind: TxKind;
    actorId: string | null;
    changes: LeagueChange[];
    note: string | null;
    createdAt: string;
    items: TxItem[];
}

export async function fetchHistory(leagueId: number, limit = 80): Promise<Transaction[]> {
    const { data, error } = await supabase
        .from('league_transactions')
        .select(
            `id, kind, actor_id, changes, note, created_at,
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
            actorId: t.actor_id,
            changes: t.changes ?? [],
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
        .filter((t) => t.items.length > 0 || t.changes.length > 0);
}

const DRAFT_ORDER_LABEL: Record<string, string> = { snake: 'Snake', rotating: 'Rotating', fixed: 'Fixed' };
const WAIVER_ORDER_LABEL: Record<string, string> = { reverse_snake: 'Snake', reverse_rotating: 'Rotating', reverse_fixed: 'Fixed' };

/** Who goes first in waivers each week. `how` always says which order it starts in. */
export const WAIVER_FIRST_OPTIONS: { value: WaiverFirst; name: string; label: string; how: string }[] = [
    {
        value: 'snake',
        name: 'Snake',
        label: 'Snake: flips every week',
        how: 'The first week goes in reverse draft order, so whoever picked last in round 1 of the draft goes first. The next week goes in draft order, and it flips every week after that.'
    },
    {
        value: 'rotating',
        name: 'Rotating',
        label: 'Rotating: a new team goes first each week',
        how: 'The first week goes in reverse draft order, so whoever picked last in round 1 of the draft goes first. Each week after that, the team that went first moves to the back.'
    },
    {
        value: 'standings',
        name: 'Reverse rank',
        label: 'Reverse rank: last place goes first',
        how: 'The team with the lowest season total goes first, and first place goes last. Until teams have season totals, waivers go in reverse draft order.'
    }
];
export const waiverFirst = (v: WaiverFirst) => WAIVER_FIRST_OPTIONS.find((o) => o.value === v)!;

/** One change in plain words, to follow "The league host ". */
const PLACED_BY_LABEL: Record<PlacedBy, string> = { players: 'the players', random: 'the site, at random', host: 'the league host' };

/** "Ada Archer, Bea Byrd and Cat Cole" */
const names = (list: string[]) => new Intl.ListFormat('en-US').format(list);

function changeText({ what, from, to, picks, count, added, removed, order }: LeagueChange): string {
    const fromTo = (show: (v: any) => string = String) => (from == null ? `to ${show(to)}` : `from ${show(from)} to ${show(to)}`);
    switch (what) {
        case 'name':
            return `renamed the league ${fromTo((v) => `“${v}”`)}`;
        case 'roster_size':
            return `changed the roster size ${fromTo()}`;
        case 'placeholders':
            return to ? 'filled open spots with placeholders and locked rosters' : 'took out the placeholders and unlocked rosters until Week 1 locks';
        case 'max_teams':
            return `changed how many teams can join ${fromTo((v) => String(v ?? 50))}`;
        case 'up_count':
            return `changed Up ${fromTo()}`;
        case 'count_score':
            return `changed Count ${fromTo()}`;
        case 'practice_and_drop':
            return to === false
                ? 'made every week count: no practice week, and no dropped week'
                : 'made the first week practice and turned on dropping each team’s lowest week';
        case 'trade_mode':
            return `changed trades ${fromTo((v) => TRADE_CHOICE_LABEL[v as TradeMode] ?? v)}`;
        case 'waiver_process_day':
            return `changed when waivers run ${fromTo(waiverDayLabel)}`;
        case 'waiver_priority':
            return `changed the order of waiver rounds ${fromTo((v) => WAIVER_ORDER_LABEL[v] ?? v)}`;
        case 'waiver_first':
            return `changed who goes first in waivers ${fromTo((v) => WAIVER_FIRST_OPTIONS.find((o) => o.value === v)?.name ?? v)}`;
        case 'waiver_start_week':
            return `changed the first waiver week ${fromTo((v) => `Week ${v}`)}`;
        case 'late_roster_adds':
            return `turned ${to ? 'on' : 'off'} filling open roster spots after Week 1 locks`;
        case 'manual_injury_trades':
            return `turned ${to ? 'on' : 'off'} injury trades`;
        case 'any_reason_swaps':
            return `turned ${to ? 'on' : 'off'} host-approved trades beside waivers`;
        case 'partner_swaps':
            return `turned ${to ? 'on' : 'off'} swaps between partners`;
        case 'team_name':
            return `renamed a team to “${to}”`;
        case 'host':
            return `made ${to} the league host`;
        case 'remove_inactive':
            return `turned ${to === false ? 'off' : 'on'} removing inactive teams`;
        case 'other_trade_rules':
            return 'changed the house rules';
        case 'autodraft_start_at':
            return to == null ? 'took off the draft time' : from == null ? `set the draft time to ${formatWhen(to as string)}` : `changed the draft time ${fromTo(formatWhen)}`;
        case 'draft_order':
            return `changed how the draft order works ${fromTo((v) => DRAFT_ORDER_LABEL[v] ?? v)}`;
        case 'slow_draft':
            return to ? 'made it a slow draft, with turns that last longer' : 'made it an ordinary live draft';
        case 'start_when_full':
            return to ? 'made the slow draft wait until the league is full' : 'gave the slow draft a start time';
        case 'slow_seconds':
            return to == null ? 'let the site work out the time for each pick again' : `changed the time for each pick to ${turnLength(to as number)}`;
        case 'draft_wheel':
            return to === 'school' ? 'added a wheel to the draft that picks a school for each turn' : to === 'gymnast' ? 'added a wheel to the draft that picks the gymnasts' : 'took the wheel out of the draft';
        case 'round_themes':
            return 'changed the themes of the draft rounds';
        case 'themes_spun':
            return to ? 'put the themes of the draft rounds on a wheel' : 'took the themes of the draft rounds off the wheel';
        case 'themes_own':
            return to ? 'changed the draft so everyone spins for their own theme on every turn' : 'changed the draft so players no longer spin for their own themes';
        case 'wheel_ready_only':
            return to === false ? `stopped leaving out injured gymnasts and anyone who sat out ${AVERAGES_SEASON}` : to ? `left out injured gymnasts and anyone who sat out ${AVERAGES_SEASON}` : 'changed who the wheel leaves out';
        case 'trade_wheel':
            return to === 'school' ? 'made new gymnasts come from the same school as the ones they replace' : to === 'gymnast' ? 'made teams spin for the gymnasts they add' : 'let teams add anyone in the draft pool, without a wheel';
        case 'pool_limit':
            return `changed who can be drafted from ${poolWords(from as PoolLimit)} to ${poolWords(to as PoolLimit)}`;
        case 'injury_draft':
            return `opened the injury draft with ${count === 1 ? '1 gymnast' : `${count} gymnasts`} on the injury list. It runs ${formatWhen(to as string)}`;
        case 'injury_draft_changed':
            return `changed the injury draft. ${[
                to && `It now runs ${formatWhen(to as string)}`,
                added && `Added to the injury list: ${names(added)}`,
                removed && `Taken off the injury list: ${names(removed)}`,
                order && 'The pick order is new'
            ]
                .filter(Boolean)
                .join('. ')}`;
        case 'injury_draft_canceled':
            return 'canceled the injury draft, so nobody was replaced';
        case 'every_team':
            return Array.isArray(to) && to.length ? `changed the one of each list to ${oneOfEach(to as string[])}` : 'turned off one of each';
        case 'draft_canceled':
            return `canceled the live draft${picks ? ` and threw out ${picks === 1 ? 'its 1 pick' : `its ${picks} picks`}` : ' before anyone picked'}`;
        case 'hard_mode':
            return `turned ${to ? 'on' : 'off'} hard mode for the draft`;
        case 'post_picks':
            return `turned ${to ? 'on' : 'off'} posting the draft’s picks in the Discord channel`;
        case 'alias_mode':
            return to ? (from ? 'changed who matches the aliases to gymnasts' : 'turned on aliases') : 'turned off aliases';
        case 'format':
            return `changed the format ${fromTo((v) => formatName(v as LeagueFormat))}`;
        case 'side_names':
            return Array.isArray(to) ? `named the sides ${to[0]} and ${to[1]}` : 'removed the side names';
        case 'placed_by':
            return `changed who picks sides or partners ${fromTo((v) => PLACED_BY_LABEL[v as PlacedBy])}`;
        case 'sides':
            return `moved ${to === 1 ? '1 team' : `${to} teams`} between sides`;
        case 'partners':
            return 'changed who is partners';
        case 'random_draft_order':
            return 'changed the draft order to random';
        case 'team_order':
            return `changed the draft order. It’s now ${(to as string[]).join(', ')}`;
        default:
            return 'changed a league setting';
    }
}

/** Who hosted the league when each entry was made. `history` is newest first. */
export function hostAtEach(history: Transaction[], hostNow: string): Map<number, string> {
    let host = hostNow;
    return new Map(
        history.map((t) => {
            host = t.changes.find((c) => c.what === 'host')?.was ?? host;
            return [t.id, host];
        })
    );
}

/** What a rules or quitting entry says: a sentence, and a list when one save changed several things. */
export function changeSummary(t: Transaction, hostId: string): { text: string; list: string[] } {
    const [first] = t.changes;
    if (first.what === 'left') {
        const back = first.gymnasts ? ` ${first.gymnasts} gymnast${first.gymnasts === 1 ? '' : 's'} went back to the draft pool.` : '';
        return { text: `${first.by_host ? `The league host removed ${first.team}` : `${first.team} left the league`}.${back}`, list: [] };
    }
    if (first.what === 'injury_draft_missed') return { text: 'The injury draft couldn’t run before Week 1 locked, so no team changed.', list: [] };
    // Site admins can change settings too.
    const who = t.actorId && t.actorId !== hostId ? 'A site admin' : 'The league host';
    // Host-approved trades beside waivers are saved as two settings, which only mean something in a waiver league.
    const changed = new Map(t.changes.map((c) => [c.what, c]));
    const leftWaivers = changed.has('trade_mode') && changed.get('trade_mode')!.to !== 'waiver';
    const parts = t.changes
        .filter((c) => !(c.what === 'any_reason_swaps' && leftWaivers))
        .filter((c) => !(c.what === 'manual_injury_trades' && (leftWaivers || changed.get('any_reason_swaps')?.to === true)))
        .map(changeText);
    if (parts.length === 1) return { text: `${who} ${parts[0]}.`, list: [] };
    return { text: `${who} made ${parts.length} changes:`, list: parts.map((p) => p[0].toUpperCase() + p.slice(1)) };
}

/** Friendly copy for database rule errors. */
/** The database still says "commissioner" and "claim". The site says "league host" and "trade". */
const SITE_WORDS: [RegExp, string][] = [
    [/Commissioner/g, 'League host'],
    [/commissioner/g, 'league host'],
    [/^This claim was already processed$/, 'Waivers already ran for that trade.'],
    [/^You can only file claims for your own team$/, 'You can only add trades for your own team.'],
    [/^Waiver claims open when/, 'Waivers open when'],
    // From a swap between Duel partners.
    [/in a waiver claim\. Change that claim first\.$/, 'in a trade on your list. Change that trade first.']
];
const siteWords = (message?: string) => message && SITE_WORDS.reduce((m, [from, to]) => m.replace(from, to), message);

export function tradeErrorMessage(err: unknown): string {
    const raw = err as { code?: string; message?: string };
    const e = { ...raw, message: siteWords(raw?.message) };
    if (e?.code === '23505') return 'That trade is already on your list.';
    if (e?.message && (e.code === '23514' || e.code === '42501' || e.code === 'P0001')) return e.message;
    if (e?.message && !/fetch|network/i.test(e.message)) return e.message;
    return "Couldn't save that. Check your connection and try again.";
}

// ---- trade requests (player -> commissioner, draft pool only) -------------

export type RequestStatus = 'pending' | 'approved' | 'declined' | 'cancelled' | 'failed';

export interface TradeRequest {
    id: number;
    memberId: number;
    drop: Gymnast[];
    add: Gymnast[];
    reason: string;
    status: RequestStatus;
    resultNote: string | null;
    createdAt: string;
    updatedAt: string;
}

/** Requests are open in host-approved leagues and in waiver leagues that allow injury trades. */
export function tradeRequestsOpen(league: { tradeMode: string; manualInjuryTrades: boolean }) {
    return league.tradeMode === 'no_trades' || (league.tradeMode === 'waiver' && league.manualInjuryTrades);
}

/**
 * Leagues that drafted here can ask to replace an injured gymnast as soon as the draft is done, before anything else opens at the Week 1 lock.
 * Leagues that drafted somewhere else change their own rosters until then. In a gymnast wheel league, they spin for whoever joins. The database checks it too (20270509_injury_requests.sql and 20270511_keep_who_you_spin.sql).
 */
export const injuryRequestsEarly = (l: League) =>
    tradeRequestsOpen(l) && !isWeekLocked(seasonFor(), 1) && (l.draftStyle === 'previously_drafted' ? l.placeholders : l.autodraftCompletedAt !== null);

/** Who can be replaced that early. */
export const hurt = (l: League, g: Gymnast) => Boolean(g.leftSchool) || g.injuryStatus === 'long_term' || (g.injuryStatus === 'short_term' && !(l.tradeMode === 'waiver' && !l.anyReasonSwaps && l.seasonEndingOnly));

async function hydrateRequests(rows: any[], pool: AliasPool | null): Promise<TradeRequest[]> {
    const aliases = byAlias(pool);
    /** An approved trade says who the alias was. */
    const met = new Map((pool?.aliases ?? []).flatMap((a) => (a.gymnastId ? [[a.id, a.gymnastId] as const] : [])));
    const who = (r: any, id: number) => (id < 0 && r.status === 'approved' ? met.get(-id) ?? id : id);
    const ids = Array.from(new Set(rows.flatMap((r) => [...(r.drop_ids ?? []), ...(r.add_ids ?? []).map((id: number) => who(r, id))]))).filter((id) => id > 0);
    const byId = new Map<number, Gymnast>();
    if (ids.length) {
        const { data, error } = await supabase.from('gymnasts').select(GYMNAST_SELECT).in('id', ids);
        if (error) throw error;
        for (const g of data ?? []) {
            const gy = toGymnast(g);
            byId.set(gy.id, gy);
        }
    }
    const pick = (list: number[]) => (list ?? []).map((id) => (id < 0 ? aliases.get(-id) : byId.get(id))).filter(Boolean) as Gymnast[];
    return rows.map((r) => ({
        id: r.id,
        memberId: r.league_member_id,
        drop: pick(r.drop_ids),
        add: pick((r.add_ids ?? []).map((id: number) => who(r, id))),
        reason: r.reason,
        status: r.status,
        resultNote: r.result_note,
        createdAt: r.created_at,
        updatedAt: r.updated_at
    }));
}

const REQUEST_COLS = 'id, league_member_id, drop_ids, add_ids, reason, status, result_note, created_at, updated_at';

export async function fetchMyRequests(memberId: number, pool: AliasPool | null = null): Promise<TradeRequest[]> {
    const { data, error } = await supabase
        .from('trade_requests')
        .select(REQUEST_COLS)
        .eq('league_member_id', memberId)
        .order('created_at', { ascending: false })
        .limit(20);
    if (error) throw error;
    return hydrateRequests(data ?? [], pool);
}

/** Commissioner queue (RLS lets only the commissioner see other teams' requests). */
export async function fetchPendingRequests(leagueId: number, pool: AliasPool | null = null): Promise<TradeRequest[]> {
    const { data, error } = await supabase
        .from('trade_requests')
        .select(REQUEST_COLS)
        .eq('league_id', leagueId)
        .eq('status', 'pending')
        .order('created_at');
    if (error) throw error;
    return hydrateRequests(data ?? [], pool);
}

export async function requestTrade(leagueId: number, dropIds: number[], addIds: number[], reason: string) {
    const { error } = await supabase.rpc('request_trade', { p_league: leagueId, p_drop: dropIds, p_add: addIds, p_reason: reason });
    if (error) throw error;
}

export async function reviewTradeRequest(id: number, approve: boolean, note: string): Promise<RequestStatus> {
    const { data, error } = await supabase.rpc('review_trade_request', { p_id: id, p_approve: approve, p_note: note });
    if (error) throw error;
    return data as RequestStatus;
}

export async function cancelTradeRequest(id: number): Promise<RequestStatus> {
    const { data, error } = await supabase.rpc('cancel_trade_request', { p_id: id });
    if (error) throw error;
    return data as RequestStatus;
}

export async function pendingRequestCount(leagueId: number): Promise<number> {
    const { data, error } = await supabase.rpc('pending_trade_requests', { p_league: leagueId });
    if (error) return 0;
    return (data as number) ?? 0;
}

/** Points each gymnast has scored for this team this season (counted scores only). */
export async function fetchContributions(memberId: number, season: number): Promise<Map<number, number>> {
    const { data, error } = await supabase
        .from('team_week_event_results')
        .select('gymnast_id, score')
        .eq('league_member_id', memberId)
        .eq('season_year', season)
        .eq('counted', true);
    if (error) throw error;
    const out = new Map<number, number>();
    for (const r of data ?? []) out.set(r.gymnast_id, (out.get(r.gymnast_id) ?? 0) + Number(r.score ?? 0));
    return out;
}

/** Drop order: fewest points for this team first, then lowest season average. */
export function sortForDrop<T extends { id: number; seasonAverage?: number | null }>(roster: T[], contrib: Map<number, number>): T[] {
    return [...roster].sort(
        (a, b) => (contrib.get(a.id) ?? 0) - (contrib.get(b.id) ?? 0) || (a.seasonAverage ?? 0) - (b.seasonAverage ?? 0)
    );
}


/** 'wed_2359' -> when waivers run, in the viewer's own time zone (they run at 11:59 PM Eastern). */
export function waiverDayLabel(v: string | null | undefined): string {
    return waiverRunLocal(v);
}

/** What a host picks. 'both' is saved as a waiver league that also takes swap requests for any reason. */
export type TradeChoice = TradeMode | 'both';

export const TRADE_CHOICE_LABEL: Record<TradeChoice, string> = {
    waiver: 'Waiver wire',
    no_trades: 'Host-approved trades',
    both: 'Waivers and host-approved trades',
    none: 'No trades'
};

export function tradeChoice(league: Pick<League, 'tradeMode' | 'manualInjuryTrades' | 'anyReasonSwaps'>): TradeChoice {
    return league.tradeMode === 'waiver' && league.manualInjuryTrades && league.anyReasonSwaps ? 'both' : league.tradeMode;
}

export const hasWaivers = (c: TradeChoice) => c === 'waiver' || c === 'both';
export const hasHostTrades = (c: TradeChoice) => c === 'no_trades' || c === 'both';

/** Ticks or unticks one kind of trade. With neither ticked, the league has no trades. */
export function toggleTrades(c: TradeChoice, kind: 'waiver' | 'no_trades'): TradeChoice {
    const waivers = kind === 'waiver' ? !hasWaivers(c) : hasWaivers(c);
    const host = kind === 'no_trades' ? !hasHostTrades(c) : hasHostTrades(c);
    return waivers && host ? 'both' : waivers ? 'waiver' : host ? 'no_trades' : 'none';
}

/** Injury trades always come with host-approved trades. Beside the waiver wire alone, the host decides (`own`). With no trades, there are none. */
export const hasInjuryTrades = (c: TradeChoice, own: boolean) => hasHostTrades(c) || (c === 'waiver' && own);
export const INJURY_TRADES = 'Injury trades';
export const INJURY_INCLUDED = 'Included with host-approved trades.';
export const INJURY_NEEDS_WAIVERS = 'Turn on the waiver wire to allow these.';

/** When a waiver league opens: the week before its start week locks. */
export function waiversOpenAt(league: Pick<League, 'waiverStartWeek'>, season: number): Date {
    return lockAt(season, league.waiverStartWeek - 1);
}

/** Start weeks to pick from, each with its first run in the viewer's time zone. */
export function waiverStartOptions(dayCode: string, from: number, lastWeek: number, season: number) {
    const day = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
    const weeks = [];
    for (let w = from; w <= lastWeek; w++) weeks.push({ value: String(w), label: `Week ${w}, first run ${day.format(firstWaiverRun(dayCode, w, season))}` });
    return weeks;
}

/** In a no-trades league, rosters lock after a draft on this site, or when Week 1 locks if players add their own teams. */
export function noTradesLocked(league: Pick<League, 'tradeMode' | 'draftStyle' | 'autodraftCompletedAt' | 'placeholders'>, weekOneLocked: boolean) {
    return league.tradeMode === 'none' && (weekOneLocked || league.placeholders || (league.draftStyle !== 'previously_drafted' && Boolean(league.autodraftCompletedAt)));
}

/** "Rosters lock after the draft", for no-trades leagues. */
export function noTradesLockText(draftStyle: League['draftStyle'], placeholders = false) {
    if (placeholders) return 'Rosters are locked';
    return draftStyle === 'previously_drafted' ? 'Rosters lock when Week 1 locks' : 'Rosters lock after the draft';
}

/** Under the Injury trades box: what they are, or why the box can't be changed, and when teams can start asking. See injuryRequestsEarly. */
export function injuryTradesNote(c: TradeChoice, league: Pick<League, 'draftStyle' | 'seasonEndingOnly'>, placeholders: boolean, beforeWeekOne: boolean) {
    if (c === 'none') return INJURY_NEEDS_WAIVERS;
    const draftedHere = league.draftStyle !== 'previously_drafted';
    if (hasHostTrades(c)) {
        if (!beforeWeekOne) return INJURY_INCLUDED;
        if (placeholders) return `${INJURY_INCLUDED} Other swaps open when Week\u00a01 locks.`;
        if (!draftedHere) return `${INJURY_INCLUDED} All swaps open when Week\u00a01 locks.`;
        return `${INJURY_INCLUDED} They open right after the draft, and other swaps open when Week\u00a01 locks.`;
    }
    const when = !beforeWeekOne || placeholders ? 'without waiting for waivers' : draftedHere ? 'as soon as the draft is done' : 'once Week\u00a01 locks';
    return `Teams can ask you to replace ${league.seasonEndingOnly ? 'a gymnast who’s out for the season' : 'an injured gymnast'} ${when}. You approve each one.`;
}

/** How many of a team's spots are placeholders. Always 0 unless the host turned them on. */
export function placeholderCount(league: Pick<League, 'placeholders' | 'rosterSize'>, gymnasts: number) {
    return league.placeholders ? Math.max(0, league.rosterSize - gymnasts) : 0;
}

/** One line on how roster changes work in this league, from its current settings. */
export function tradeRulesSummary(league: {
    draftStyle: League['draftStyle'];
    placeholders?: boolean;
    tradeMode: string;
    manualInjuryTrades: boolean;
    seasonEndingOnly?: boolean;
    anyReasonSwaps?: boolean;
    waiverStartWeek?: number;
    lateRosterAdds?: boolean;
    waiverProcessDay?: string | null;
    tradeWheel?: League['tradeWheel'];
    draftWheel?: League['draftWheel'];
    aliasMode?: League['aliasMode'];
    roundThemes?: League['roundThemes'];
}): string {
    const parts: string[] = [];
    const wheel = league.roundThemes ? null : league.draftStyle === 'previously_drafted' ? league.tradeWheel : league.draftWheel;
    if (league.tradeMode === 'none') return `No trades. ${noTradesLockText(league.draftStyle, league.placeholders)}.`;
    if (league.tradeMode === 'waiver') {
        parts.push(`Waivers run ${waiverDayLabel(league.waiverProcessDay)}${(league.waiverStartWeek ?? 2) > 2 ? `, starting in Week ${league.waiverStartWeek}` : ''}`);
        if (league.manualInjuryTrades && league.anyReasonSwaps) parts.push('Other swaps with the draft pool need the league host’s OK');
        else if (league.manualInjuryTrades) parts.push(league.seasonEndingOnly ? 'Swaps for season-ending injuries need the league host’s OK' : 'Injury swaps need the league host’s OK');
    } else {
        parts.push('Swaps with the draft pool need the league host’s OK');
        if (league.lateRosterAdds && !league.placeholders && wheel !== 'gymnast' && !league.aliasMode) parts.push('Open roster spots can be filled any time');
    }
    if (wheel) parts.push(wheel === 'school' ? 'A new gymnast comes from the same school as the one she replaces' : 'Teams spin a wheel for new gymnasts');
    return parts.join(' · ');
}
