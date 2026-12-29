import { seatForPick } from './liveDraft';
import type { DraftView } from './useSharedDraft';

/** How long to wait between checks for new picks (ms). Every check counts toward the hosting limits. */
export const POLL = { early: 10_000, lobby: 3000, near: 2000, far: 5000, hidden: 5000, slow: 30_000, slowHidden: 600_000 };

/** Check quickly from this many picks before your turn. */
const NEAR_PICKS = 2;

type Turn = Pick<DraftView, 'phase' | 'teams' | 'order' | 'rounds' | 'n' | 'ends_at' | 'canceled' | 'slow'>;

/** True if `teamId` is up now or within the next couple of picks. */
export function nearTurn(v: Turn, teamId: number): boolean {
    const last = Math.min(v.n + NEAR_PICKS, v.teams.length * v.rounds - 1);
    for (let n = v.n; n <= last; n++) {
        if (v.teams[seatForPick(n, v.teams.length, v.order)] === teamId) return true;
    }
    return false;
}

/** The Draft tab looks in less often until this long before the draft, and again once it's this late. */
const SOON = 30 * 60_000;
const LATE = 3 * 3600_000;

/** After a canceled draft the host may start again any minute. */
const AGAIN = 3600_000;

/** Before the draft, when nobody is expected yet. `startAt` is the planned time, or null if there isn't one. */
export function isEarly(startAt: number | null, now: number): boolean {
    return startAt == null || now < startAt - SOON || now > startAt + LATE;
}

/** How long to wait before the next check. `now` is the database's time. */
export function pollWait(v: Turn | null, teamId: number, hidden: boolean, now: number, startAt: number | null = now): number {
    const again = v?.canceled != null && now < v.canceled.at + AGAIN;
    if (v?.phase === 'lobby' && !again && isEarly(startAt, now)) {
        // A tab in the background days ahead has nothing to ask for until the draft is near.
        if (hidden) return startAt != null && startAt > now ? Math.min(startAt - SOON - now, 3600_000) : 600_000;
        return POLL.early;
    }
    let wait = POLL.lobby;
    // Turns last hours, and coming back to the page checks right away.
    if (v?.slow) {
        if (hidden) return POLL.slowHidden;
        wait = POLL.slow;
    } else if (hidden) wait = POLL.hidden;
    else if (v?.phase === 'live') wait = nearTurn(v, teamId) ? POLL.near : POLL.far;
    // Check just after the clock runs out, so nobody waits longer than they have to.
    if (v?.ends_at != null) wait = Math.min(wait, Math.max(500, v.ends_at - now + 1050));
    return wait;
}
