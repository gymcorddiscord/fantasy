import { seatForPick } from './liveDraft';
import type { DraftView } from './useSharedDraft';

/** How long to wait between checks for new picks (ms). Every check counts toward the hosting limits. */
export const POLL = { lobby: 3000, near: 2000, far: 5000, hidden: 5000 };

/** Check quickly from this many picks before your turn. */
const NEAR_PICKS = 2;

type Turn = Pick<DraftView, 'phase' | 'teams' | 'order' | 'rounds' | 'n' | 'ends_at'>;

/** True if `teamId` is up now or within the next couple of picks. */
export function nearTurn(v: Turn, teamId: number): boolean {
    const last = Math.min(v.n + NEAR_PICKS, v.teams.length * v.rounds - 1);
    for (let n = v.n; n <= last; n++) {
        if (v.teams[seatForPick(n, v.teams.length, v.order)] === teamId) return true;
    }
    return false;
}

/** How long to wait before the next check. `now` is the database's time. */
export function pollWait(v: Turn | null, teamId: number, hidden: boolean, now: number): number {
    let wait = POLL.lobby;
    if (hidden) wait = POLL.hidden;
    else if (v?.phase === 'live') wait = nearTurn(v, teamId) ? POLL.near : POLL.far;
    // Check just after the clock runs out, so nobody waits longer than they have to.
    if (v?.ends_at != null) wait = Math.min(wait, Math.max(500, v.ends_at - now + 1050));
    return wait;
}
