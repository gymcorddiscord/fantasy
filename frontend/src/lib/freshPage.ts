import { keepForReload, startKept } from './kept';

/**
 * Getting a new copy of the page. A plain reload can bring back the old one just after a release,
 * and then the files it asks for are gone. An address nobody has asked for before can't be an old copy.
 * index.html does the same if the site can't start at all.
 */
const FRESH = 'fresh';
// How long a new copy counts as new. After that a missing file means another release, so it's worth trying again.
const NEW_FOR_MS = 5 * 60 * 1000;

/** The same page in a new copy: the same spot, filters and tabs. */
export function getFreshPageHere() {
    const url = new URL(window.location.href);
    url.searchParams.set(FRESH, String(Date.now()));
    // A reload keeps this history entry, so what's on it reaches the new copy.
    window.history.replaceState({ ...window.history.state, place: window.scrollY, kept: keepForReload() }, '', url.href);
    window.location.reload();
}

export function getFreshPage() {
    const url = new URL(window.location.href);
    url.searchParams.set(FRESH, String(Date.now()));
    window.location.replace(url.href);
}

/** Call once at startup, before React mounts. Tidies the address, and notes that this page is already a new copy. */
export function tidyFreshPage() {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(FRESH)) return;
    url.searchParams.delete(FRESH);
    const { place = 0, kept, ...state } = window.history.state ?? {};
    window.history.replaceState({ ...state, freshAt: Date.now() }, '', url.href);
    startKept(kept);
    if (place > 0) scrollBackTo(place);
}

/** Goes to the same spot once enough of the page has loaded, unless someone is already moving around. */
function scrollBackTo(place: number) {
    const MOVES = ['touchstart', 'wheel', 'pointerdown', 'keydown'];
    const stop = () => {
        window.clearInterval(timer);
        MOVES.forEach((e) => window.removeEventListener(e, stop));
    };
    let tries = 50;
    const timer = window.setInterval(() => {
        const fits = document.documentElement.scrollHeight - window.innerHeight >= place;
        // Long lists add more rows as the bottom comes into view, so go as far as there is.
        window.scrollTo(0, place);
        if (fits || --tries === 0) stop();
    }, 100);
    MOVES.forEach((e) => window.addEventListener(e, stop, { passive: true }));
}

/**
 * Whether this page was already fetched anew a moment ago, so doing it again won't help.
 * The note stays with the tab, even when a phone closes it and opens its old copy hours later. That's why it's a time.
 */
export function isFreshPage() {
    const age = Date.now() - (window.history.state?.freshAt ?? 0);
    return age >= 0 && age < NEW_FOR_MS;
}
