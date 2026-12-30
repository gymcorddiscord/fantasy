import { Component, ErrorInfo, ReactNode } from 'react';
import { reportCrash } from '../lib/reportCrash';

/** Without this, one bug on a page leaves the whole screen blank. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
    state = { failed: false };

    static getDerivedStateFromError() {
        return { failed: true };
    }

    componentDidCatch(error: Error, info: ErrorInfo) {
        console.error(error, info.componentStack);
        reportCrash(error);
    }

    render() {
        if (!this.state.failed) return this.props.children;
        return (
            <main className="page error-page" role="alert">
                <h1>This page didn't load</h1>
                <p>Refresh to try again. Anything you already saved is safe.</p>
                <button type="button" className="gds-button gds-button--primary" onClick={() => window.location.reload()}>
                    Refresh
                </button>
                <a href={import.meta.env.BASE_URL}>Go to the start page</a>
            </main>
        );
    }
}
