import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Row as AliasRow } from './aliases';
import type { LeagueFormat } from './groups';
import { factsFor } from './kinds';
import type { DraftState } from './liveDraft';
import { useRefresh } from './refresh';
import { supabase } from './supabase';
import { mergeView, toSpin, type DraftView } from './useSharedDraft';
import { themeSpin } from './liveDraft';
import { fitRounds, type Round } from './roundThemes';
import type { Wheel } from './wheel';

/**
 * Watching a live draft with a spec link. The database's draft_watch() (db/migrations/20270402_draft_watch.sql)
 * only answers questions, so nothing here can change the draft. It also says how long to wait before asking again.
 */

export interface WatchedLeague {
    name: string;
    format: LeagueFormat;
    side_names: string[] | null;
    pool_limit: string | null;
    hard_mode: boolean;
    /** Every alias, in a league that has them. */
    aliases?: AliasRow[] | null;
    up_count: number;
    count_score: number;
    /** Theme rounds. Missing until the database step for them is applied. */
    round_themes?: Round[] | null;
    themes_spun?: boolean;
    themes_own?: boolean;
    draft_wheel?: Wheel | null;
}

export interface WatchView extends Pick<DraftView, 'now' | 'phase' | 'teams' | 'order' | 'rounds' | 'seconds' | 'n' | 'undos' | 'ends_at' | 'paused_ms' | 'from' | 'wheel' | 'wheel_ready' | 'spin' | 'theme_order' | 'theme_ago' | 'theme_spin'> {
    random: boolean;
    slow: boolean;
    start_at: number | null;
    picks: [number | null, number | null][];
    /** Null once there's nothing left to wait for. */
    next_ms: number | null;
    /** These three only come along when the picks start from the first one. */
    league?: WatchedLeague;
    /** Your own team in this league, if you have one. */
    mine?: number | null;
    people?: { id: number; name: string | null; color1: string | null; color2: string | null; group: number | null }[];
}

/** 'gone': the link doesn't work, or not any more. 'off': nobody can watch right now. 'failed': it hasn't loaded even once. */
export type WatchProblem = 'gone' | 'off' | 'failed';

export interface WatchedDraft {
    s: DraftState;
    league: WatchedLeague;
    mine: number | null;
    /** The planned start (ms), before the draft. */
    startAt: number | null;
    /** Several tries in a row have failed. */
    offline: boolean;
}

/** After an error, wait longer each time. */
const LONGEST_WAIT = 120_000;

/** How long until the next question (ms), or null to stop asking. `failures` is how many tries in a row didn't work, `now` the database's time and `random` from 0 to 1. */
export function watchWait(v: Pick<WatchView, 'next_ms' | 'ends_at'> | null, failures: number, now: number, random: number): number | null {
    if (v && v.next_ms === null) return null;
    let wait = v?.next_ms ?? 10_000;
    if (failures > 0) wait = Math.max(wait, Math.min(LONGEST_WAIT, 5000 * 2 ** failures));
    // The clock is about to run out: look just after, so it doesn't sit at 0:00.
    else if (v?.ends_at != null && v.ends_at > now) wait = Math.min(wait, Math.max(3000, v.ends_at - now + 2500));
    // Everyone who opened the link at the same moment shouldn't ask at the same moment too.
    return Math.round(wait * (1 + random * 0.2));
}

/** A phone that loses its connection can leave a question hanging. After 15 seconds it counts as failed, so the next one can go. */
const ask15 = <T,>(question: PromiseLike<T>): Promise<T> => {
    let timer = 0;
    const late = new Promise<never>((_, reject) => (timer = window.setTimeout(() => reject(new Error('No answer')), 15_000)));
    return Promise.race([Promise.resolve(question), late]).finally(() => window.clearTimeout(timer));
};

const isCode = (code: string) => /^[0-9a-f]{8,64}$/.test(code);

export function useWatchedDraft(code: string): { draft: WatchedDraft | null; problem: WatchProblem | null; retry: () => void } {
    const [view, setView] = useState<WatchView | null>(null);
    const [problem, setProblem] = useState<WatchProblem | null>(null);
    const [failures, setFailures] = useState(0);
    const [attempt, setAttempt] = useState(0);
    const latest = useRef<WatchView | null>(null);
    /** Database time minus this device's time, from the quickest reply so far. */
    const skew = useRef({ rtt: Infinity, ms: 0 });

    /** False when there's no point in asking again. */
    const ask = useCallback(async (): Promise<boolean> => {
        const have = latest.current;
        const sent = Date.now();
        const { data, error } = isCode(code) ? await ask15(supabase.rpc('draft_watch', { p_code: code, p_have: have?.n ?? null, p_undos: have?.undos ?? null })) : { data: null, error: null };
        if (error?.message.includes('turned off for now')) {
            setProblem('off');
            return false;
        }
        if (error) throw error;
        if (!data) {
            setProblem('gone');
            return false;
        }
        const v = data as WatchView;
        const rtt = Date.now() - sent;
        if (rtt < skew.current.rtt) skew.current = { rtt, ms: v.now - (sent + rtt / 2) };
        await factsFor([v.league?.pool_limit]);
        const merged = mergeView(have, v);
        if (merged) {
            latest.current = { ...merged, league: v.league ?? have?.league, people: v.people ?? have?.people, mine: v.mine === undefined ? have?.mine : v.mine };
            setView(latest.current);
        }
        setProblem(null);
        return true;
    }, [code]);

    useEffect(() => {
        let stopped = false;
        let running = false;
        let failed = 0;
        let timer = 0;
        latest.current = null;
        setView(null);
        setProblem(null);
        setFailures(0);
        async function look() {
            window.clearTimeout(timer);
            // Nobody is looking at a tab in the background, so it doesn't ask.
            if (stopped || running || document.hidden) return;
            running = true;
            let more = true;
            try {
                more = await ask();
                failed = 0;
            } catch {
                failed++;
            }
            running = false;
            if (stopped) return;
            setFailures(failed);
            if (!more) {
                stopped = true;
                return;
            }
            const wait = watchWait(latest.current, failed, Date.now() + skew.current.ms, Math.random());
            if (wait !== null) timer = window.setTimeout(look, wait);
        }
        const back = () => {
            if (latest.current?.next_ms !== null) look();
        };
        look();
        document.addEventListener('visibilitychange', back);
        window.addEventListener('online', back);
        return () => {
            stopped = true;
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', back);
            window.removeEventListener('online', back);
        };
    }, [ask, attempt]);
    useRefresh(async () => {
        await ask();
    });

    const draft = useMemo((): WatchedDraft | null => {
        if (!view?.league) return null;
        const byId = new Map((view.people ?? []).map((p) => [p.id, p]));
        const teams = view.teams.map((id) => {
            const p = byId.get(id);
            return { id, name: p?.name || 'Player', color1: p?.color1 ?? null, color2: p?.color2 ?? null, group: p?.group ?? null };
        });
        const themes = view.league.round_themes ? fitRounds(view.league.round_themes, view.rounds) : null;
        const order = view.theme_order ?? [];
        return {
            league: view.league,
            mine: view.mine ?? null,
            startAt: view.start_at,
            offline: failures >= 3,
            s: {
                v: 1,
                phase: view.phase,
                teams,
                order: view.order,
                random: view.random,
                rounds: view.rounds,
                seconds: view.seconds,
                slow: view.slow,
                wheel: (themes && view.phase === 'live' ? view.league.draft_wheel : view.wheel) ?? null,
                themes,
                themesSpun: view.league.themes_spun ?? false,
                themesOwn: view.league.themes_own ?? false,
                themeOrder: order,
                themeSpin: order.length > 0 && view.theme_ago != null ? themeSpin({ teams, order: view.order, themes, themesOwn: view.league.themes_own }, order.slice(0, -1), order[order.length - 1], view.now - view.theme_ago - skew.current.ms, view.theme_spin ?? undefined) : null,
                readyOnly: view.wheel_ready,
                spin: toSpin(view.spin, view.now, skew.current.ms),
                picks: view.picks.map(([teamId, gymnastId]) => ({ teamId: teamId ?? 0, gymnastId: gymnastId ?? 0, auto: false })),
                endsAt: view.ends_at === null ? null : view.ends_at - skew.current.ms,
                pausedMs: view.paused_ms,
                list: [],
                autopick: false
            }
        };
    }, [view, failures]);

    return { draft, problem: problem ?? (!draft && failures >= 2 ? 'failed' : null), retry: () => setAttempt((n) => n + 1) };
}
