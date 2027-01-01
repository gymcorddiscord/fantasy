import { useEffect } from 'react';
import { getFreshPageHere, isFreshPage } from './freshPage';
import { BUSY, refreshAll } from './refresh';

/**
 * Coming back to a tab that was left open. If the site was updated since, the page loads again with the new
 * version. If not, the data on screen is loaded again. Neither happens over something half done.
 */
const NEW_VERSION_AFTER_MS = 5 * 60_000;
// Every refresh asks the database for a whole page of data, so only after a real break.
const NEW_DATA_AFTER_MS = 30 * 60_000;
const TICK_MS = 30_000;
// A slow answer comes when someone is already using the page again. Leave them be until the next time.
const TOO_LATE_MS = 4_000;
const RETRY_MS = 5_000;

const holds = new Set<symbol>();
const typed = new Set<HTMLInputElement | HTMLTextAreaElement>();

/** While `on`, the page is never loaded again by itself: a live draft, or changes that aren't saved yet. */
export function useHoldPage(on: boolean) {
    useEffect(() => {
        if (!on) return;
        const hold = Symbol();
        holds.add(hold);
        return () => void holds.delete(hold);
    }, [on]);
}

function halfDone(): boolean {
    for (const box of typed) if (!box.isConnected) typed.delete(box);
    return holds.size > 0 || [...typed].some((box) => box.value.trim() !== '') || document.querySelector(BUSY) !== null;
}

/** The site's own files a page asks for. Every release renames them. */
export const siteFiles = (html: string): string[] => [...html.matchAll(/(?:src|href)="([^"]*\/assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]);

async function newVersionOut(): Promise<boolean> {
    // An address nobody has asked for before can't be answered with an old copy. This asks GitHub, not the database.
    const res = await fetch(`${window.location.pathname}?fresh=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(TOO_LATE_MS) });
    if (!res.ok) return false;
    const here = new Set(Array.from(document.querySelectorAll('script[src], link[href]'), (el) => el.getAttribute('src') ?? el.getAttribute('href')));
    return siteFiles(await res.text()).some((file) => !here.has(file));
}

export function startBackToTab(): () => void {
    let seen = Date.now();
    let versionDue = false;
    let dataDue = false;
    let busy = false;
    let retry = 0;

    async function catchUp(again = true) {
        if (busy || halfDone()) return;
        busy = true;
        try {
            if (versionDue) {
                if (!isFreshPage() && (await newVersionOut())) {
                    if (!halfDone()) getFreshPageHere();
                    return; // stays due, for the next time they come back
                }
                versionDue = false;
            }
            if (dataDue && !halfDone()) {
                await refreshAll();
                dataDue = false;
            }
        } catch {
            // A phone that just woke up can take a moment to get its connection back.
            if (again) retry = window.setTimeout(() => !document.hidden && void catchUp(false), RETRY_MS);
        } finally {
            busy = false;
        }
    }

    function look() {
        const away = Date.now() - seen;
        seen = Date.now();
        if (away >= NEW_VERSION_AFTER_MS) versionDue = true;
        if (away >= NEW_DATA_AFTER_MS) dataDue = true;
    }
    function onVisibility() {
        look();
        if (!document.hidden && (versionDue || dataDue)) void catchUp();
    }
    // A computer that sleeps with the tab in front never hides it, so a long gap between ticks counts too.
    function onTick() {
        if (document.hidden) return;
        if (Date.now() - seen >= NEW_VERSION_AFTER_MS) onVisibility();
        else seen = Date.now();
    }
    function onInput(e: Event) {
        const box = e.target;
        // A search is quick to type again.
        if (box instanceof HTMLInputElement && (/^(search|checkbox|radio|range)$/.test(box.type) || box.closest('[role="searchbox"], .gds-searchbar'))) return;
        if (box instanceof HTMLTextAreaElement || box instanceof HTMLInputElement) typed.add(box);
    }
    const ticks = window.setInterval(onTick, TICK_MS);
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('input', onInput, true);
    return () => {
        window.clearInterval(ticks);
        window.clearTimeout(retry);
        document.removeEventListener('visibilitychange', onVisibility);
        document.removeEventListener('input', onInput, true);
    };
}
