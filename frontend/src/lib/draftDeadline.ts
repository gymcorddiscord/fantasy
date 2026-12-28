import { now } from './season';
import { markTipSeen, tipSeen } from './seenTips';

/**
 * The pop-up about finishing the draft in time for Week 1. Each person sees it once, until the time passes.
 * The time is written out, not read from autodraftDeadline(): that one can move, but this message is only about Week 1.
 */
export const WEEK_1_DRAFTS_BY = new Date('2027-01-07T17:00:00Z'); // noon Eastern, the day before Week 1 locks

const TIP = 'draft-deadline:2027';

export const deadlinePending = (): boolean => now() < WEEK_1_DRAFTS_BY && !tipSeen(TIP);

export const markDeadlineSeen = () => markTipSeen(TIP);

/** "Thursday, January 7 at 5:00 PM GMT", in the reader's own time zone. */
export function draftsBy(): string {
    const day = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(WEEK_1_DRAFTS_BY);
    const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(WEEK_1_DRAFTS_BY);
    return `${day} at ${time}`;
}
