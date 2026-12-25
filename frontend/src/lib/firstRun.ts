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

/** What just changed, so the switcher shows it without waiting for its list to load again. Announce it once it's saved. */
export interface LeaguesChange {
    joined?: LeagueMembership;
    updated?: LeagueMembership;
    /** The league someone is no longer in. */
    leftLeagueId?: number;
}

const announce = (detail: LeaguesChange) => window.dispatchEvent(new CustomEvent<LeaguesChange>(LEAGUES_CHANGED, { detail }));

/** Tell the header to refetch the user's leagues. Pass a league just created or joined, and the switcher lists it right away. */
export const announceLeaguesChanged = (joined?: LeagueMembership | null) => announce({ joined: joined ?? undefined });

/** The user's team or its league has a new name, icon, colors or settings. */
export const announceLeagueUpdated = (updated: LeagueMembership) => announce({ updated });

/** The user left the league, or it was deleted. Leave its pages in the same step: the header can't name a league that's off its list. */
export const announceLeagueLeft = (leftLeagueId: number) => announce({ leftLeagueId });
