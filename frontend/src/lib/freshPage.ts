/**
 * Getting a new copy of the page. A plain reload can bring back the old one just after a release,
 * and then the files it asks for are gone. An address nobody has asked for before can't be an old copy.
 * index.html does the same if the site can't start at all.
 */
const FRESH = 'fresh';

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
    window.history.replaceState({ ...window.history.state, reloadedForUpdate: true }, '', url.href);
}
