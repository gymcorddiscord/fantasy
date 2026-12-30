import { Component, ComponentType, lazy, ReactNode } from 'react';
import { reportCrash } from './reportCrash';

/**
 * A page whose code downloads the first time it's needed, so opening the site
 * on a phone doesn't mean downloading every page up front.
 *
 * Each release renames the page files. A tab left open across a release asks
 * for a file that is gone, so the first failure reloads the site once to pick
 * up the new version. A second failure in a row (offline, say) is reported.
 */
export function lazyPage<K extends string, P = object>(load: () => Promise<Record<K, ComponentType<NoInfer<P>>>>, name: K) {
    const get = () => load().then((m) => ({ default: m[name] }));
    const Page = lazy(async () => {
        try {
            return await get();
        } catch (e) {
            // Noted on the history entry, which survives the reload.
            if (window.history.state?.reloadedForUpdate || !navigator.onLine) throw e;
            window.history.replaceState({ ...window.history.state, reloadedForUpdate: true }, '');
            window.location.reload();
            return new Promise<never>(() => {}); // keep the loader up until the reload
        }
    });
    return Object.assign(Page, { preload: () => void get().catch(() => {}) });
}

/** Runs once the browser is quiet, so it never competes with the page being opened. */
export function whenIdle(task: () => void): () => void {
    if (typeof window.requestIdleCallback === 'function') {
        const id = window.requestIdleCallback(task, { timeout: 5000 });
        return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(task, 1500); // Safari
    return () => window.clearTimeout(id);
}

/** Shown when a page's code can't be downloaded, instead of a blank screen. */
export class PageErrorBoundary extends Component<{ path: string; children: ReactNode }, { failed: boolean }> {
    state = { failed: false };

    static getDerivedStateFromError() {
        return { failed: true };
    }

    componentDidCatch(error: Error) {
        reportCrash(error);
    }

    // Going to another page clears the message.
    componentDidUpdate(prev: { path: string }) {
        if (this.state.failed && prev.path !== this.props.path) this.setState({ failed: false });
    }

    render() {
        if (!this.state.failed) return this.props.children;
        return (
            <main className="page">
                <p>This page didn't load. Check your connection and try again.</p>
                <button type="button" className="gds-button gds-button--secondary" onClick={() => window.location.reload()}>
                    Try again
                </button>
            </main>
        );
    }
}
