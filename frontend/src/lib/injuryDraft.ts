/** The preseason injury draft: one run of trades for injured gymnasts, between the draft and Week 1. The rules are in the database (20270403_injury_draft.sql). */
import { Gymnast, GYMNAST_SELECT, League, toGymnast } from './api';
import { isPreDraft } from './predraft';
import { lockAt, now, seasonFor } from './season';
import { supabase } from './supabase';
import type { WaiverClaim } from './trades';

/** What the database writes on the History entry. */
export const INJURY_DRAFT = 'Injury draft';

export interface ListedGymnast {
    id: number;
    memberId: number;
    /** Her team can drop her. */
    onList: boolean;
    /** The site had her as injured. When this isn't the same as onList, the host decided. */
    marked: boolean;
    /** Her team replaced her. */
    swapped: boolean;
}

export interface InjuryDraft {
    status: 'open' | 'done' | 'cancelled';
    runAt: Date;
    /** Teams in the order of the first round. */
    order: number[];
    gymnasts: ListedGymnast[];
}

export interface InjuryDraftState {
    /** This league can have one this season. */
    on: boolean;
    /** The last time it can run. */
    latest: Date;
    /** A team in the league has someone out long term. */
    longTerm: boolean;
    draft: InjuryDraft | null;
}

/** Whether there can be one now, so the site doesn't ask all year: from December 15 until Week 1 locks, once the league has drafted. */
export function injuryDraftTime(league: Parameters<typeof isPreDraft>[0], at: Date = now()): boolean {
    const season = seasonFor(at);
    // Midnight Eastern, as in the database.
    return at.getTime() >= Date.UTC(season - 1, 11, 15, 5) && at.getTime() < lockAt(season, 1).getTime() && !isPreDraft(league);
}

export async function fetchInjuryDraft(league: Pick<League, 'id'> & Parameters<typeof isPreDraft>[0]): Promise<InjuryDraftState | null> {
    if (!injuryDraftTime(league)) return null;
    const { data, error } = await supabase.rpc('injury_draft', { p_league: league.id });
    if (error) throw error;
    const d = data?.draft;
    return data && {
        on: data.on,
        latest: new Date(data.latest),
        longTerm: data.long_term,
        draft: d && {
            status: d.status,
            runAt: new Date(d.run_at),
            order: d.order,
            gymnasts: d.gymnasts.map((g: any) => ({ id: g.id, memberId: g.team, onList: g.on_list, marked: g.marked, swapped: g.swapped }))
        }
    };
}

/** Opens it, or changes the one that's open. Without an order, the site keeps the one it has or makes it. */
export async function saveInjuryDraft(leagueId: number, runAt: Date, gymnasts: number[], order: number[] | null) {
    const { error } = await supabase.rpc('save_injury_draft', { p_league: leagueId, p_run_at: runAt.toISOString(), p_gymnasts: gymnasts, p_order: order });
    if (error) throw error;
}

export async function cancelInjuryDraft(leagueId: number) {
    const { error } = await supabase.rpc('cancel_injury_draft', { p_league: leagueId });
    if (error) throw error;
}

const HOUR = 3600_000;

/** The run needs an hour's notice, and there has to be time for it before the last moment. */
export const tooSoon = (runAt: Date, at: Date) => runAt.getTime() < at.getTime() + HOUR;
export const canStillRun = (latest: Date, at: Date) => !tooSoon(latest, at);

/** What the setup starts with: 8 PM three days before Week 1 locks, or as soon after a day from now as that leaves. */
export function firstRunAt(latest: Date, at: Date): Date {
    const evening = new Date(latest);
    evening.setDate(evening.getDate() - 3);
    evening.setHours(20, 0, 0, 0);
    if (evening.getTime() >= at.getTime() + 24 * HOUR) return evening;
    const tomorrow = new Date(at.getTime() + 24 * HOUR);
    tomorrow.setMinutes(0, 0, 0);
    tomorrow.setHours(tomorrow.getHours() + 1);
    return tomorrow < latest ? tomorrow : latest;
}

export interface BackupNeed {
    /** Injured gymnasts with one pick each on this list. They stay if another team gets there first. */
    alone: { drop: Gymnast; add: Gymnast }[];
    /** Everyone has two picks or more, but the same few, so one lost pick already means someone stays. */
    shared: { picks: number; drops: number } | null;
}

export function needBackup(pending: WaiverClaim[]): BackupNeed {
    const picks = new Map<number, { drop: Gymnast; adds: Map<number, Gymnast> }>();
    for (const c of pending) {
        if (!c.drop) continue;
        const p = picks.get(c.drop.id) ?? { drop: c.drop, adds: new Map() };
        p.adds.set(c.add.id, c.add);
        picks.set(c.drop.id, p);
    }
    const alone = [...picks.values()].filter((p) => p.adds.size === 1).map((p) => ({ drop: p.drop, add: [...p.adds.values()][0] }));
    const all = new Set([...picks.values()].flatMap((p) => [...p.adds.keys()])).size;
    return { alone, shared: alone.length === 0 && picks.size > 1 && all <= picks.size ? { picks: all, drops: picks.size } : null };
}

/** Everyone on the injury list, also after she's left her team. */
export async function fetchListed(ids: number[]): Promise<Map<number, Gymnast>> {
    const { data, error } = await supabase.from('gymnasts').select(GYMNAST_SELECT).in('id', ids);
    if (error) throw error;
    return new Map(data.map((g: any) => [g.id, toGymnast(g)]));
}
