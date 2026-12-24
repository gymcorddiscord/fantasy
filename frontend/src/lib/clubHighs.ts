import { useEffect, useState } from 'react';
import type { Event } from './lineups';
import { EVENTS, EVENT_SHORT } from './lineups';
import { supabase } from './supabase';

/**
 * A freshman's best club scores, from Meet Scorebook. These are highs, not
 * averages: never mix them into event averages or team totals. Lists put them after every
 * college average, highest first (compareClubHighs). When the site picks for someone with no
 * draft list, it uses them only in a freshmen league (run_autodraft_internal in the database).
 */
export interface ClubHighs {
    level: string;
    events: Record<Event, number | null>;
    aa: number | null;
    sourceUrl: string;
}

const EMPTY: ReadonlyMap<number, ClubHighs> = new Map();
let cached: Promise<ReadonlyMap<number, ClubHighs>> | null = null;

export function loadClubHighs(): Promise<ReadonlyMap<number, ClubHighs>> {
    cached ??= (async () => {
        const { data, error } = await supabase
            .from('gymnast_club_highs')
            .select('gymnast_id, level, vault, bars, beam, floor, aa, source_url');
        if (error) throw error;
        const n = (v: unknown) => (v == null ? null : Number(v));
        return new Map(
            (data ?? []).map((r) => [
                r.gymnast_id as number,
                {
                    level: r.level,
                    events: { vault: n(r.vault), bars: n(r.bars), beam: n(r.beam), floor: n(r.floor) },
                    aa: n(r.aa),
                    sourceUrl: r.source_url
                }
            ])
        );
    })();
    // A failed load must not be remembered.
    cached.catch(() => {
        cached = null;
    });
    return cached;
}

/** Club highs by gymnast id. Empty until loaded, and if they can't be loaded. */
export function useClubHighs(enabled = true): ReadonlyMap<number, ClubHighs> {
    const [highs, setHighs] = useState(EMPTY);
    useEffect(() => {
        if (!enabled) return;
        let cancelled = false;
        loadClubHighs().then(
            (h) => !cancelled && setHighs(h),
            () => {}
        );
        return () => {
            cancelled = true;
        };
    }, [enabled]);
    return highs;
}

/** "39.33 AA", or the best event if she never did all four at one meet. With an event picked, only that event. */
export function clubHighLabel(c: ClubHighs, event: 'all' | Event): string | null {
    const label = (v: number, name: string) => `${(Math.round(v * 100 + 1e-6) / 100).toFixed(2)} ${name}`;
    if (event !== 'all') {
        const v = c.events[event];
        return v == null ? null : label(v, EVENT_SHORT[event]);
    }
    if (c.aa != null) return label(c.aa, 'AA');
    const best = EVENTS.filter((e) => c.events[e] != null).sort((a, b) => c.events[b]! - c.events[a]!)[0];
    return best ? label(c.events[best]!, EVENT_SHORT[best]) : null;
}

/** Highest first: all-around scores, then those with only an event score, then none. With an event picked, only that event counts. */
export function compareClubHighs(a: ClubHighs | undefined, b: ClubHighs | undefined, event: 'all' | Event): number {
    const best = (c: ClubHighs | undefined) => Math.max(0, ...EVENTS.map((e) => c?.events[e] ?? 0));
    if (event !== 'all') return (b?.events[event] ?? 0) - (a?.events[event] ?? 0);
    return (b?.aa ?? 0) - (a?.aa ?? 0) || best(b) - best(a);
}
