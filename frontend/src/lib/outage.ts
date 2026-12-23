import { useSyncExternalStore } from 'react';
import { checkAfterRefusal } from './siteSwitch';

/**
 * Notices when the database stops answering, so the site can say so instead of
 * loading forever. Any request that fails or hangs prompts one small test
 * request, and only that one failing too counts as trouble: a single broken
 * query never raises the message.
 */
export type Outage = 'none' | 'service' | 'offline';

const SLOW_MS = 12_000;
const TEST_TIMEOUT_MS = 10_000;
const RETRY_MS = 15_000;

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

let state: Outage = 'none';
let recoveries = 0;
let testing: Promise<Outage> | null = null;
let retryTimer = 0;
const listeners = new Set<() => void>();

function setState(next: Outage) {
    if (next === state) return;
    if (next === 'none') recoveries += 1;
    state = next;
    listeners.forEach((l) => l());
}

/** The answers that mean the service is in trouble: down, paused, or over its limits. */
const isTrouble = (status: number) => status >= 500 || status === 402;

async function reaches(input: string, init: RequestInit = {}): Promise<number | null> {
    const stop = new AbortController();
    const timer = window.setTimeout(() => stop.abort(), TEST_TIMEOUT_MS);
    try {
        return (await fetch(input, { ...init, cache: 'no-store', signal: stop.signal })).status;
    } catch {
        return null;
    } finally {
        window.clearTimeout(timer);
    }
}

async function runTest(): Promise<Outage> {
    const status = await reaches(`${url}/rest/v1/ncaa_teams?select=id&limit=1`, { headers: { apikey: key } });
    if (status !== null && !isTrouble(status)) return 'none';
    // Is it us, or this person's own connection? This site is hosted apart from the database.
    const site = navigator.onLine ? await reaches(`${import.meta.env.BASE_URL}favicon.png?check=${Date.now()}`, { method: 'HEAD' }) : null;
    return site === null ? 'offline' : 'service';
}

/** Tests the connection now. Calls made at the same time share one answer. */
export function checkService(): Promise<Outage> {
    window.clearTimeout(retryTimer);
    testing ??= runTest().then((result) => {
        testing = null;
        setState(result);
        if (result !== 'none') retryTimer = window.setTimeout(checkService, RETRY_MS);
        return result;
    });
    return testing;
}

/** Resolves once the database answers. */
export async function whenServiceIsBack(): Promise<void> {
    if ((await checkService()) === 'none') return;
    await new Promise<void>((resolve) => {
        const done = () => {
            if (state !== 'none') return;
            listeners.delete(done);
            resolve();
        };
        listeners.add(done);
    });
}

/** `fetch` for the Supabase client. It changes nothing about the request; it only watches how it goes. */
export const watchedFetch: typeof fetch = async (input, init) => {
    const slow = window.setTimeout(checkService, SLOW_MS);
    try {
        const res = await fetch(input, init);
        if (isTrouble(res.status)) void checkService();
        else if (state !== 'none') void checkService();
        if (res.status === 400) checkAfterRefusal();
        return res;
    } catch (e) {
        if (!init?.signal?.aborted) void checkService();
        throw e;
    } finally {
        window.clearTimeout(slow);
    }
};

window.addEventListener('online', () => {
    if (state !== 'none') void checkService();
});

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
}

export const useOutage = (): Outage => useSyncExternalStore(subscribe, () => state);
/** Goes up by one each time the database comes back. */
export const useRecoveries = (): number => useSyncExternalStore(subscribe, () => recoveries);
