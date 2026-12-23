import type { LeagueMembership } from './api';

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

/** Tell the header to refetch the user's leagues. Pass a league just created or joined, and the switcher lists it without waiting. */
export function announceLeaguesChanged(added?: LeagueMembership | null) {
    window.dispatchEvent(new CustomEvent(LEAGUES_CHANGED, { detail: added }));
}

// Tips in the league list on phones: what the lineups symbol means, and what your place is. Each shows once.
export type LeagueListTip = 'lineups' | 'place';
const LEAGUE_LIST_TIP = 'gymcord-fre-league-list';

export function leagueListTipPending(tip: LeagueListTip, userId: string): boolean {
    try {
        return !localStorage.getItem(`${LEAGUE_LIST_TIP}-${tip}:${userId}`);
    } catch {
        return false; // private mode: it would come back every time
    }
}

export function finishLeagueListTip(tip: LeagueListTip, userId: string) {
    try {
        localStorage.setItem(`${LEAGUE_LIST_TIP}-${tip}:${userId}`, new Date().toISOString());
    } catch {
        /* ignore */
    }
}

// Guide to the draft list pop-up, shown the first time someone opens it.
const DRAFT_LIST_DONE = 'gymcord-fre-draft-list-done';

export function draftListGuidePending(userId: string): boolean {
    try {
        return !localStorage.getItem(`${DRAFT_LIST_DONE}:${userId}`);
    } catch {
        return false; // private mode: it would come back every time
    }
}

export function finishDraftListGuide(userId: string) {
    try {
        localStorage.setItem(`${DRAFT_LIST_DONE}:${userId}`, new Date().toISOString());
    } catch {
        /* ignore */
    }
}

// The two Lineups menus glow the first time someone opens their own lineup.
const LINEUP_MENUS_SEEN = 'gymcord-fre-lineup-menus-seen';

export function lineupMenusGlowPending(userId: string): boolean {
    try {
        return !localStorage.getItem(`${LINEUP_MENUS_SEEN}:${userId}`);
    } catch {
        return false; // private mode: it would come back every time
    }
}

export function markLineupMenusSeen(userId: string) {
    try {
        localStorage.setItem(`${LINEUP_MENUS_SEEN}:${userId}`, new Date().toISOString());
    } catch {
        /* ignore */
    }
}

// "Your team is drafted" on the Lineups page, shown the first time someone opens it after the draft.
const DRAFTED_SEEN = 'gymcord-drafted-seen';

export function draftedCardPending(memberId: number): boolean {
    try {
        return !localStorage.getItem(`${DRAFTED_SEEN}:${memberId}`);
    } catch {
        return false; // private mode: it would come back every time
    }
}

export function markDraftedCardSeen(memberId: number) {
    try {
        localStorage.setItem(`${DRAFTED_SEEN}:${memberId}`, new Date().toISOString());
    } catch {
        /* ignore */
    }
}

// Confetti on the finished live draft, the first time a player sees it.
const DRAFT_CONFETTI = 'gymcord-draft-confetti';

/** True once per team. */
export function firstLookAtFinishedDraft(memberId: number): boolean {
    try {
        if (localStorage.getItem(`${DRAFT_CONFETTI}:${memberId}`)) return false;
        localStorage.setItem(`${DRAFT_CONFETTI}:${memberId}`, new Date().toISOString());
        return true;
    } catch {
        return false; // private mode: it would come back every time
    }
}
