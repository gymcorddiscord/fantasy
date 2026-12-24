import { useEffect, useState } from 'react';
import type { Event } from './lineups';
import { EVENTS } from './lineups';
import { supabase } from './supabase';

/** One event from a freshman's last club season. */
export interface ClubEventStats {
    /**
     * Worked out like a college gymnast's NQS: her six best scores, minus the
     * top one, averaged. Club meets have no home or away, so that part of the
     * rule is left out. With three to five scores it averages all but the top
     * one; with fewer it's null.
     */
    nqs: number | null;
    average: number | null;
    last: number | null;
    meets: number;
}

/**
 * A freshman's last club season, from Meet Scorebook. For looking at only:
 * never use it for draft rankings, fantasy points or team totals.
 */
export interface ClubSeason {
    level: string;
    /** The year the season ended, so 2026 means 2025 to 2026. */
    season: number;
    events: Record<Event, ClubEventStats>;
    sourceUrl: string;
}

const COLUMNS =
    'gymnast_id, level, season, source_url, ' +
    EVENTS.map((e) => `${e}_nqs, ${e}_avg, ${e}_last, ${e}_meets`).join(', ');

const EMPTY: ReadonlyMap<number, ClubSeason> = new Map();
let cached: Promise<ReadonlyMap<number, ClubSeason>> | null = null;

function loadClubSeasons(): Promise<ReadonlyMap<number, ClubSeason>> {
    cached ??= (async () => {
        const { data, error } = await supabase
            .from('gymnast_club_seasons')
            .select(COLUMNS)
            .returns<Record<string, string | number | null>[]>();
        if (error) throw error;
        const n = (v: unknown) => (v == null ? null : Number(v));
        return new Map(
            (data ?? []).map((r) => [
                Number(r.gymnast_id),
                {
                    level: String(r.level),
                    season: Number(r.season),
                    events: Object.fromEntries(
                        EVENTS.map((e) => [
                            e,
                            { nqs: n(r[`${e}_nqs`]), average: n(r[`${e}_avg`]), last: n(r[`${e}_last`]), meets: Number(r[`${e}_meets`]) }
                        ])
                    ) as Record<Event, ClubEventStats>,
                    sourceUrl: String(r.source_url)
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

/** Last club seasons by gymnast id. Empty until loaded, and if they can't be loaded. */
export function useClubSeasons(enabled = true): ReadonlyMap<number, ClubSeason> {
    const [seasons, setSeasons] = useState(EMPTY);
    useEffect(() => {
        if (!enabled) return;
        let cancelled = false;
        loadClubSeasons().then(
            (s) => !cancelled && setSeasons(s),
            () => {}
        );
        return () => {
            cancelled = true;
        };
    }, [enabled]);
    return seasons;
}
