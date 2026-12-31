/**
 * Getting a new copy of the page. A plain reload can bring back the old one just after a release,
 * and then the files it asks for are gone. An address nobody has asked for before can't be an old copy.
 * index.html does the same if the site can't start at all.
 */
const FRESH = 'fresh';
// How long a new copy counts as new. After that a missing file means another release, so it's worth trying again.
const NEW_FOR_MS = 5 * 60 * 1000;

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
    window.history.replaceState({ ...window.history.state, freshAt: Date.now() }, '', url.href);
}

/**
 * Whether this page was already fetched anew a moment ago, so doing it again won't help.
 * The note stays with the tab, even when a phone closes it and opens its old copy hours later. That's why it's a time.
 */
export function isFreshPage() {
    const age = Date.now() - (window.history.state?.freshAt ?? 0);
    return age >= 0 && age < NEW_FOR_MS;
}
