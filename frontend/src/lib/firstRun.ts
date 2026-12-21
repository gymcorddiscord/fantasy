// First-run tour of the header switchers, shown once after someone creates
// their first league. State lives in localStorage, per user.

const PENDING = 'gymcord-fre-switchers-pending';
const DONE = 'gymcord-fre-switchers-done';

export const LEAGUES_CHANGED = 'gymcord:leagues-changed';

export function queueSwitcherTour(userId: string) {
    try {
        if (localStorage.getItem(`${DONE}:${userId}`)) return;
        localStorage.setItem(`${PENDING}:${userId}`, '1');
    } catch {
        /* private mode: skip the tour */
    }
}

export function switcherTourPending(userId: string): boolean {
    try {
        return localStorage.getItem(`${PENDING}:${userId}`) === '1' && !localStorage.getItem(`${DONE}:${userId}`);
    } catch {
        return false;
    }
}

export function finishSwitcherTour(userId: string) {
    try {
        localStorage.removeItem(`${PENDING}:${userId}`);
        localStorage.setItem(`${DONE}:${userId}`, new Date().toISOString());
    } catch {
        /* ignore */
    }
}

/** Tell the header to refetch the user's leagues (after create or join). */
export function announceLeaguesChanged() {
    window.dispatchEvent(new Event(LEAGUES_CHANGED));
}
