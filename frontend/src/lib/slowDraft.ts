import { autodraftDeadline } from './season';

/**
 * Slow drafts: a live draft with turns that last hours. The time for each pick
 * is the time left divided by the picks left, so the draft always ends before
 * the season. The clock runs day and night. The same sums run in the database (slow_draft_* in
 * db/migrations/20270323_slow_drafts.sql), which has the last word.
 */

/** The longest a turn gets, and the shortest that still makes sense as a slow draft (seconds). */
export const LONGEST_TURN = 12 * 3600;
export const SHORTEST_TURN = 600;
/** A draft that starts a moment late shouldn't turn "2 hours" into "1 hour 59 minutes". */
const SLACK_MS = 120_000;

/** Seconds for each pick, in whole minutes. Under SHORTEST_TURN means the draft doesn't fit. */
export function slowSeconds(from: Date, to: Date, picks: number): number {
    return Math.min(LONGEST_TURN, Math.max(0, Math.floor(Math.floor((to.getTime() - from.getTime() + SLACK_MS) / 60_000) / Math.max(1, picks))) * 60);
}

/** When a slow draft for this season has to be over: noon Eastern the day before Week 1 locks. */
export const slowDraftFinish = autodraftDeadline;

/** "45 minutes", "1 hour", "1 hour 20 minutes". */
export function turnLength(seconds: number): string {
    const minutes = Math.round(seconds / 60);
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return [h && `${h} hour${h === 1 ? '' : 's'}`, (m || !h) && `${m} minute${m === 1 ? '' : 's'}`].filter(Boolean).join(' ');
}

/** The same where there's little room: "45m", "1h", "1h 20m". */
export const turnShort = (seconds: number) => {
    const minutes = Math.round(seconds / 60);
    return [minutes >= 60 && `${Math.floor(minutes / 60)}h`, minutes % 60 > 0 && `${minutes % 60}m`].filter(Boolean).join(' ');
};

/** When a long turn ends, in the viewer's own time zone: "3:40 PM", or "Tue 9:20 AM" if that isn't today. */
export function turnEnds(at: number, today = Date.now()): string {
    const d = new Date(at);
    const sameDay = d.toDateString() === new Date(today).toDateString();
    return new Intl.DateTimeFormat('en-US', { ...(!sameDay && { weekday: 'short' }), hour: 'numeric', minute: '2-digit' }).format(d);
}

/** Time left in a long turn, short enough for the clock: "1h 20m", "45m", then "4:59". */
export function turnLeft(ms: number): string {
    const s = Math.max(0, Math.ceil(ms / 1000));
    if (s < 600) return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    const minutes = Math.floor(s / 60);
    return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}
