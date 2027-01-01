import { useCallback, useEffect, useRef } from 'react';

/** Pop-ups, tours, open menus, and picking a gymnast in a live draft: nothing is refreshed while one is open. */
export const BUSY = '[role="dialog"], dialog[open], .gds-dialog-backdrop, .tour, [role="menu"], .gds-dropdown__menu, .pf__panel, .ld-pickbar';

/**
 * Swipe down to refresh (components/PullToRefresh.tsx). Whatever is on screen
 * says here how to load its data again, and a swipe runs all of it. What's
 * already showing stays until the new data is in.
 */
const jobs = new Set<() => Promise<unknown>>();

/** Longer than this and the person is told it didn't work. */
const GIVE_UP_MS = 15_000;

/** Runs `job` on every swipe while the component is on screen. It should reject if it fails. */
export function useRefresh(job: () => Promise<unknown>) {
    const latest = useRef(job);
    latest.current = job;
    useEffect(() => {
        const run = () => latest.current();
        jobs.add(run);
        return () => void jobs.delete(run);
    }, []);
}

/** Resolves when everything on screen is up to date, and rejects if any of it couldn't load. */
export async function refreshAll(): Promise<void> {
    let timer = 0;
    const tooSlow = new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error('Refreshing took too long')), GIVE_UP_MS);
    });
    try {
        await Promise.race([Promise.all([...jobs].map((job) => job())), tooSlow]);
    } finally {
        window.clearTimeout(timer);
    }
}

export interface LoadRun {
    /** True once the page has closed or a newer load has started: don't show this one's data. */
    stale: boolean;
    /** Started by a swipe. Keep what's on screen, and let errors through so the swipe can report them. */
    refresh: boolean;
}

/** Loads a page's data when it opens and when `deps` change, like an effect, and again on a swipe. */
export function useLoad(load: (run: LoadRun) => Promise<void>, deps: unknown[]) {
    const latest = useRef(load);
    latest.current = load;
    const run = useRef<LoadRun | null>(null);
    const loading = useRef<Promise<void> | null>(null);
    const start = useCallback((refresh: boolean) => {
        if (run.current) run.current.stale = true;
        const mine: LoadRun = { stale: false, refresh };
        run.current = mine;
        const done = latest.current(mine).finally(() => {
            if (loading.current === done) loading.current = null;
        });
        loading.current = done;
        return done;
    }, []);
    useEffect(() => {
        void start(false);
        return () => {
            if (run.current) run.current.stale = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, deps);
    // Already loading? Then that's the refresh.
    useRefresh(() => loading.current ?? start(true));
}
