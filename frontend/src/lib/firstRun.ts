import type { LeagueMembership } from './api';
import { markTipSeen, tipSeen } from './seenTips';

// First-run tour of the header switchers, shown once after someone creates
// their first league. This browser remembers that it's due.
const PENDING = 'gymcord-fre-switchers-pending';

export const LEAGUES_CHANGED = 'gymcord:leagues-changed';

export function queueSwitcherTour(userId: string) {
    if (tipSeen('switcher-tour')) return;
    try {
        localStorage.setItem(`${PENDING}:${userId}`, '1');
    } catch {
        /* private mode: skip the tour */
    }
}

export function switcherTourPending(userId: string): boolean {
    try {
        return localStorage.getItem(`${PENDING}:${userId}`) === '1' && !tipSeen('switcher-tour');
    } catch {
        return false;
    }
}

export function finishSwitcherTour(userId: string) {
    markTipSeen('switcher-tour');
    try {
        localStorage.removeItem(`${PENDING}:${userId}`);
    } catch {
        /* ignore */
    }
}

/** Tell the header to refetch the user's leagues. Pass a league just created or joined, and the switcher lists it without waiting. */
export function announceLeaguesChanged(added?: LeagueMembership | null) {
    window.dispatchEvent(new CustomEvent(LEAGUES_CHANGED, { detail: added }));
}
