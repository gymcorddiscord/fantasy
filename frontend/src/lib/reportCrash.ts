import { CURRENT_VERSION } from './changelog';
import { supabase } from './supabase';

/** File, line and column of the first of the site's own files in the error, to find the bug with. */
export function placeOf(error: Error): string {
    const own = (error.stack ?? '').match(/\/assets\/([\w.-]+\.js):(\d+):(\d+)/);
    return own ? `${own[1]}:${own[2]}:${own[3]}` : '';
}

/**
 * Tells the database that a page showed "This page didn't load": which page, what the error says
 * and the version. Not who it happened to. Only signed-in people's browsers can send one.
 */
export function reportCrash(error: unknown) {
    const page = window.location.hash.replace(/^#/, '').split('?')[0] || '/';
    // Offline is their connection, not a bug. And someone tapping Refresh is still one report:
    // it's noted on the history entry, which survives the reload.
    if (!navigator.onLine || window.history.state?.crashReported === page) return;
    window.history.replaceState({ ...window.history.state, crashReported: page }, '');
    const e = error instanceof Error ? error : new Error(String(error));
    // Best effort: a report that fails must never cause trouble of its own.
    void (async () => {
        const { data } = await supabase.auth.getSession();
        if (!data.session) return;
        await supabase.rpc('report_page_crash', {
            p_page: page,
            p_message: `${e.name}: ${e.message}`.slice(0, 1000),
            p_version: CURRENT_VERSION,
            p_place: placeOf(e)
        });
    })().catch(() => {});
}
