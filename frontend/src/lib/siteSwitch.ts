import { useSyncExternalStore } from 'react';

/**
 * The "under construction" switch (db/migrations/20270107_site_switch.sql).
 * Asks when the site loads, when someone comes back to the tab, and when the
 * database refuses a change. It only asks on a timer while the site is closed.
 */
export interface SiteSwitch {
    closed: boolean;
    message: string;
}

const BACK_TO_TAB_MS = 60_000;
const REFUSED_MS = 3_000;
const WHILE_CLOSED_MS = 30_000;

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

let state: SiteSwitch = { closed: false, message: '' };
let reopenings = 0;
let askedAt = 0;
let timer = 0;
let started = false;
const listeners = new Set<() => void>();

/** Also called with the answer when an admin flips the switch. */
export function setSiteSwitch(next: SiteSwitch) {
    window.clearTimeout(timer);
    if (next.closed) timer = window.setTimeout(checkWhenSeen, WHILE_CLOSED_MS);
    if (next.closed === state.closed && next.message === state.message) return;
    if (state.closed && !next.closed) reopenings += 1;
    state = { closed: next.closed, message: next.message };
    listeners.forEach((l) => l());
}

export async function checkSiteSwitch(): Promise<void> {
    askedAt = Date.now();
    try {
        const res = await fetch(`${url}/rest/v1/rpc/site_status`, { headers: { apikey: key }, cache: 'no-store' });
        if (res.ok) return setSiteSwitch(await res.json());
    } catch {
        // No answer: lib/outage.ts deals with that. Stay as we are.
    }
    setSiteSwitch(state);
}

/** The timer rests while the tab is in the background. */
function checkWhenSeen() {
    if (document.visibilityState === 'visible') void checkSiteSwitch();
}

/** The database refused a request. That could be because the site just closed. */
export function checkAfterRefusal() {
    if (started && Date.now() - askedAt > REFUSED_MS) void checkSiteSwitch();
}

export function startSiteSwitch() {
    if (started) return;
    started = true;
    void checkSiteSwitch();
    document.addEventListener('visibilitychange', () => {
        if (state.closed || Date.now() - askedAt > BACK_TO_TAB_MS) checkWhenSeen();
    });
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
}

export const useSiteSwitch = (): SiteSwitch => useSyncExternalStore(subscribe, () => state);
/** Goes up by one each time the site opens again. */
export const useReopenings = (): number => useSyncExternalStore(subscribe, () => reopenings);
