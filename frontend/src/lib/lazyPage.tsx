import { Component, ComponentType, createElement, lazy, ReactNode } from 'react';
import { getFreshPage, isFreshPage } from './freshPage';
import { reportCrash } from './reportCrash';

// React keeps a failed download as failed for good. These start each failed page over.
const startOver = new Set<() => void>();

/**
 * A page whose code downloads the first time it's needed, so opening the site
 * on a phone doesn't mean downloading every page up front.
 *
 * Each release renames the page files. A tab left open across a release asks
 * for a file that is gone, so the first failure gets a fresh page once to pick
 * up the new version. A second failure within minutes (offline, say) is reported.
 */
export function lazyPage<K extends string, P = object>(load: () => Promise<Record<K, ComponentType<NoInfer<P>>>>, name: K) {
    const get = () => load().then((m) => ({ default: m[name] }));
    const make = () =>
        lazy(async () => {
            try {
                return await get();
            } catch (e) {
                if (isFreshPage() || !navigator.onLine) {
                    startOver.add(() => (Current = make()));
                    throw e;
                }
                getFreshPage();
                return new Promise<never>(() => {}); // keep the loader up until the reload
            }
        });
    let Current = make();
    const Page = (props: P) => createElement(Current as ComponentType<any>, props as object);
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

    // Going to another page clears the message, and lets the failed one try again.
    componentDidUpdate(prev: { path: string }) {
        if (!this.state.failed || prev.path === this.props.path) return;
        startOver.forEach((again) => again());
        startOver.clear();
        this.setState({ failed: false });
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
