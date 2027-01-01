import { useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';

/**
 * Filters, sorting and tabs that stay when a tab loads the newest version by itself (backToTab.ts).
 * They travel in this tab's own history entry, only for that one reload. Nothing is saved in the browser.
 */
type Check = (value: any) => boolean;

const now = new Map<string, () => unknown>();
let kept: { page: string; values: Map<string, unknown> } | null = null;

const page = () => window.location.hash;

/** What to hand to the next copy of the page. */
export const keepForReload = () => ({ page: page(), values: new Map([...now].map(([key, get]) => [key, get()])) });

/** Call once at startup with what the last copy handed over. */
export function startKept(from: unknown) {
    const k = from as typeof kept;
    if (k?.values instanceof Map && k.page === page()) kept = k;
}

/** The next version may have changed what a value looks like. Then the page starts fresh instead of breaking. */
export function sameShape(value: unknown, start: unknown): boolean {
    if (typeof value !== typeof start || value === null || start === null) return value === start;
    if (typeof value !== 'object') return true;
    if (Array.isArray(value) || Array.isArray(start)) return Array.isArray(value) && Array.isArray(start);
    if (value instanceof Set || start instanceof Set) return value instanceof Set && start instanceof Set;
    const a = value as Record<string, unknown>;
    const b = start as Record<string, unknown>;
    return Object.keys(a).length === Object.keys(b).length && Object.keys(b).every((k) => k in a && sameShape(a[k], b[k]));
}

function keptValue<T>(key: string, start: T, ok: Check): { value: T; restored: boolean } {
    if (kept && kept.page !== page()) kept = null;
    const value = kept?.values.get(key);
    return value !== undefined && ok(value) ? { value: value as T, restored: true } : { value: start, restored: false };
}

function useRegister(key: string, get: () => unknown) {
    const latest = useRef(get);
    latest.current = get;
    useEffect(() => {
        const mine = () => latest.current();
        now.set(key, mine);
        return () => {
            if (now.get(key) === mine) now.delete(key);
            // Leaving the page and coming back starts over, as always.
            kept?.values.delete(key);
        };
    }, [key]);
}

/** One of these. Say so for anything with a fixed set of choices. */
export const oneOf = (...choices: unknown[]): Check => (value) => choices.includes(value);

/** useState for a filter, a sort or a tab. `key` is unique on the page. The third answer is whether it came from before a reload. */
export function useKept<T>(key: string, start: T, ok: Check = (v) => sameShape(v, start)): [T, Dispatch<SetStateAction<T>>, boolean] {
    const [first] = useState(() => keptValue(key, start, ok));
    const [value, set] = useState<T>(() => first.value);
    useRegister(key, () => value);
    return [value, set, first.restored];
}

/** The same for a ref. */
export function useKeptRef<T>(key: string, start: T, ok: Check = (v) => sameShape(v, start)): MutableRefObject<T> {
    const [first] = useState(() => keptValue(key, start, ok).value);
    const ref = useRef(first);
    useRegister(key, () => ref.current);
    return ref;
}
