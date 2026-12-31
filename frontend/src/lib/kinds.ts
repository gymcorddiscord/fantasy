import { useEffect, useState } from 'react';
import type { Gymnast } from './api';
import { supabase } from './supabase';

/** Types of gymnasts, for theme rounds and for a league's draft pool. */
export const KINDS: { value: string; name: string }[] = [
    { value: 'freshmen', name: 'Freshmen' },
    { value: 'class:SO', name: 'Sophomores' },
    { value: 'class:JR', name: 'Juniors' },
    { value: 'class:SR', name: 'Seniors' },
    { value: 'class:5TH', name: '5th years' },
    { value: 'events:4', name: 'All-arounders' },
    { value: 'events:3', name: '3-eventers' },
    { value: 'events:2', name: '2-eventers' },
    { value: 'events:1', name: '1-eventers' },
    { value: 'transfers', name: 'Transfers' },
    { value: 'abroad', name: 'International' },
    { value: 'elite', name: 'Former elites' },
    { value: 'injured', name: 'Injured' }
];
/** What the page can't tell from a gymnast: who has transferred, comes from abroad or was an elite. */
export type ThemeFacts = Record<'transfers' | 'abroad' | 'elite', ReadonlySet<number>>;

let loadedFacts: ThemeFacts | null = null;
let loading: Promise<boolean> | null = null;
/** Pages wait for these, so a connection that hangs counts as failed. */
const LONGEST = 8000;
/** Loads them once for the whole site. False when that didn't work, so the next one to ask tries again. */
const loadFacts = (): Promise<boolean> =>
    (loading ??= (async () => {
        const late = new Promise<{ data: null; error: true }>((done) => setTimeout(done, LONGEST, { data: null, error: true }));
        const { data, error } = await Promise.race([supabase.rpc('theme_gymnasts', { p_themes: ['transfers', 'abroad', 'elite'] }), late]);
        if (error || !data) return false;
        const v = data as Record<keyof ThemeFacts, number[]>;
        loadedFacts = { transfers: new Set(v.transfers), abroad: new Set(v.abroad), elite: new Set(v.elite) };
        return true;
    })()
        .catch(() => false)
        .finally(() => (loading = null)));

/** Null until loaded. Themes that need them count nobody until then. */
export function useThemeFacts(on: boolean): ThemeFacts | null {
    const [facts, setFacts] = useState(loadedFacts);
    const [failures, setFailures] = useState(0);
    useEffect(() => {
        if (!on || facts) return;
        let stopped = false;
        const id = window.setTimeout(async () => {
            const ok = loadedFacts !== null || (await loadFacts());
            if (stopped) return;
            if (ok) setFacts(loadedFacts);
            else setFailures((n) => n + 1);
        }, failures && 5000);
        return () => {
            stopped = true;
            window.clearTimeout(id);
        };
    }, [on, facts, failures]);
    return facts;
}

const usesFacts = (limit: string | null | undefined) => Boolean(limit?.split('+').some((x) => x.startsWith('any:') && needsFacts(x.slice(4).split(','))));
/** False while a draft pool like 'any:transfers' can't be worked out yet. */
export const factsReady = (limit: string | null) => loadedFacts !== null || !usesFacts(limit);
/** Waits for what these draft pools need, so a page that has its league can go by inPool() right away. Most leagues need nothing. It never fails: see inPool(). */
export async function factsFor(limits: (string | null | undefined)[]): Promise<void> {
    if (loadedFacts === null && limits.some(usesFacts)) await loadFacts();
}

/**
 * Types a league's whole draft pool can be made of. Injured isn't one: who's injured changes every week, and a pool has to stay the same.
 */
export const POOL_KINDS: { title: string; kinds: typeof KINDS }[] = [
    { title: 'Year', kinds: KINDS.filter((k) => k.value === 'freshmen' || k.value.startsWith('class:')) },
    { title: 'Events with a score last season', kinds: KINDS.filter((k) => k.value.startsWith('events:')) },
    { title: 'Background', kinds: KINDS.filter((k) => ['transfers', 'elite', 'abroad'].includes(k.value)) }
];
const IN_ORDER = POOL_KINDS.flatMap((g) => g.kinds);
export const kindsInOrder = (kinds: string[]) => IN_ORDER.map((k) => k.value).filter((k) => kinds.includes(k));
export const isPoolKind = (x: string) => IN_ORDER.some((k) => k.value === x);
export const kindName = (kind: string) => IN_ORDER.find((k) => k.value === kind)?.name ?? kind;
export const needsFacts = (kinds: string[]) => kinds.some((k) => k === 'transfers' || k === 'abroad' || k === 'elite');

/** Whether she's this one type. Nobody is a transfer, international or a former elite until those have loaded (factsReady). */
export function isKind(g: Gymnast, kind: string): boolean {
    // A redshirt counts with her class.
    if (kind === 'freshmen' || kind.startsWith('class:')) return (g.classYear ?? '').toUpperCase().replace(/^R-/, '') === (kind === 'freshmen' ? 'FR' : kind.slice(6));
    if (kind.startsWith('events:')) return Object.values(g.eventAverages).filter((x) => x !== null).length === Number(kind.slice(7));
    return loadedFacts?.[kind as keyof ThemeFacts]?.has(g.id) ?? false;
}
