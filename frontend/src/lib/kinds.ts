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
    { value: 'injured', name: 'Injured' },
    // These come from the database: where she's from, and two columns on ncaa_teams (db/migrations/20270514_more_themes.sql).
    { value: 'home:California', name: 'From California' },
    { value: 'home:Texas', name: 'From Texas' },
    { value: 'home:Florida', name: 'From Florida' },
    { value: 'home:Ohio', name: 'From Ohio' },
    { value: 'home:Pennsylvania', name: 'From Pennsylvania' },
    { value: 'home:Canada', name: 'From Canada' },
    { value: 'stayed_home', name: 'Stayed in-state for college' },
    { value: 'mascot:cat', name: 'Cat mascots' },
    { value: 'mascot:bird', name: 'Bird mascots' },
    { value: 'mascot:bear', name: 'Bear mascots' },
    { value: 'mascot:dog', name: 'Dog mascots' },
    { value: 'same_initials', name: 'Same first and last initial' }
];
const isExtra = (k: string) => /^(home:|mascot:|stayed_home$|same_initials$)/.test(k);
/** Types the page has to ask the database about. */
const ASKED = KINDS.map((k) => k.value).filter((k) => ['transfers', 'abroad', 'elite'].includes(k) || isExtra(k));
/** Who's in each of those: who has transferred, comes from abroad, is from Texas and so on. */
export type ThemeFacts = Record<'transfers' | 'abroad' | 'elite', ReadonlySet<number>> & Readonly<Record<string, ReadonlySet<number>>>;

let loadedFacts: ThemeFacts | null = null;
let loading: Promise<boolean> | null = null;
/** Pages wait for these, so a connection that hangs counts as failed. */
const LONGEST = 8000;
/** Loads them once for the whole site. False when that didn't work, so the next one to ask tries again. */
const loadFacts = (): Promise<boolean> =>
    (loading ??= (async () => {
        const late = new Promise<{ data: null; error: true }>((done) => setTimeout(done, LONGEST, { data: null, error: true }));
        const { data, error } = await Promise.race([supabase.rpc('theme_gymnasts', { p_themes: ASKED }), late]);
        if (error || !data) return false;
        const v = data as Record<string, number[]>;
        loadedFacts = Object.fromEntries(ASKED.map((k) => [k, new Set(v[k])])) as unknown as ThemeFacts;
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
 * Theme rounds show the same groups, with injured.
 */
export const POOL_KINDS: { title: string; kinds: typeof KINDS }[] = [
    { title: 'Year', kinds: KINDS.filter((k) => k.value === 'freshmen' || k.value.startsWith('class:')) },
    { title: 'Events with a score last season', kinds: KINDS.filter((k) => k.value.startsWith('events:')) },
    { title: 'Background', kinds: KINDS.filter((k) => ['transfers', 'elite', 'abroad', 'same_initials'].includes(k.value)) },
    { title: 'Where she’s from', kinds: KINDS.filter((k) => k.value.startsWith('home:') || k.value === 'stayed_home') },
    { title: 'School mascot', kinds: KINDS.filter((k) => k.value.startsWith('mascot:')) }
];
export const THEME_KINDS = POOL_KINDS.map((g) => (g.title === 'Background' ? { ...g, kinds: [...g.kinds, ...KINDS.filter((k) => k.value === 'injured')] } : g));
const IN_ORDER = POOL_KINDS.flatMap((g) => g.kinds);
export const kindsInOrder = (kinds: string[]) => IN_ORDER.map((k) => k.value).filter((k) => kinds.includes(k));
export const isPoolKind = (x: string) => IN_ORDER.some((k) => k.value === x);
export const kindName = (kind: string) => IN_ORDER.find((k) => k.value === kind)?.name ?? kind;
const either = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`);
const after = (kinds: string[], start: string) => kinds.filter((k) => k.startsWith(start)).map((k) => k.slice(start.length));
/** Each in the middle of a sentence: "freshmen", "gymnasts from Texas or Ohio". The bot says the same (typesWords in message.ts). */
export function kindsWords(kinds: string[]): string[] {
    const [homes, mascots] = [after(kinds, 'home:'), after(kinds, 'mascot:')];
    return [
        ...kinds.filter((k) => !isExtra(k)).map((k) => (k === 'abroad' ? 'international gymnasts' : kindName(k).toLowerCase())),
        homes.length > 0 && `gymnasts from ${either(homes)}`,
        kinds.includes('stayed_home') && 'gymnasts who stayed in-state for college',
        mascots.length > 0 && `gymnasts from schools with ${either(mascots)} mascots`,
        kinds.includes('same_initials') && 'gymnasts with the same first and last initial'
    ].filter((x): x is string => Boolean(x));
}
/** After "gymnasts": "who are freshmen or transfers", "who are international or from Texas, or compete for a school with a cat mascot". */
export function whoAre(kinds: string[]): string {
    const [homes, mascots] = [after(kinds, 'home:'), after(kinds, 'mascot:')];
    const are = [...kinds.filter((k) => !isExtra(k)).map((k) => kindName(k).toLowerCase()), homes.length > 0 && `from ${either(homes)}`].filter((x): x is string => Boolean(x));
    return `who ${[are.length > 0 && `are ${either(are)}`, kinds.includes('stayed_home') && 'stayed in-state for college', mascots.length > 0 && `compete for a school with a ${either(mascots)} mascot`, kinds.includes('same_initials') && 'have the same first and last initial'].filter(Boolean).join(', or ')}`;
}
/** Too long as a sentence to go on a button. */
export const hasExtras = (kinds: string[]) => kinds.some(isExtra);
export const needsFacts = (kinds: string[]) => kinds.some((k) => ASKED.includes(k));

/** Whether she's this one type. Nobody is a transfer, from Texas or a former elite until those have loaded (factsReady). */
export function isKind(g: Gymnast, kind: string): boolean {
    // A redshirt counts with her class.
    if (kind === 'freshmen' || kind.startsWith('class:')) return (g.classYear ?? '').toUpperCase().replace(/^R-/, '') === (kind === 'freshmen' ? 'FR' : kind.slice(6));
    if (kind.startsWith('events:')) return Object.values(g.eventAverages).filter((x) => x !== null).length === Number(kind.slice(7));
    return loadedFacts?.[kind]?.has(g.id) ?? false;
}
