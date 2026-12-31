/**
 * Tiny theme manager: stores preference in localStorage, applies a
 * `data-theme` attribute on <html>. CSS variables do the rest.
 */
const KEY = 'gymcord-theme';
export type Theme = 'dark' | 'light';

export function getInitialTheme(): Theme {
    if (typeof window === 'undefined') return 'dark';
    try {
        const stored = window.localStorage.getItem(KEY);
        if (stored === 'dark' || stored === 'light') return stored;
    } catch {
        // A browser that blocks storage still gets the site.
    }
    // Default to dark — matches the design.
    return 'dark';
}

export function applyTheme(theme: Theme) {
    if (typeof document === 'undefined') return;
    document.documentElement.setAttribute('data-theme', theme);
    // Colors the phone's status bar to match the header.
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#FFFFFF' : '#131320');
    try {
        window.localStorage.setItem(KEY, theme);
    } catch {
        // ignore (private mode etc.)
    }
}
