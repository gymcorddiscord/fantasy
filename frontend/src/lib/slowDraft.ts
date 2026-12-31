import { autodraftDeadline } from './season';
import { missedTurn, type Wheel } from './wheel';

/**
 * Slow drafts: a live draft with turns that last hours. The time for each pick
 * is the time left divided by the picks left, unless the host sets it. Either way
 * the draft ends before the season: the site makes any picks that are left by then. The clock
 * runs day and night. The same sums run in the database (slow_draft_* in db/migrations/20270323_slow_drafts.sql),
 * which has the last word.
 */

/** What a slow draft is, the same words everywhere. The bot has its own copy in discord-league/message.ts. */
export const SLOW_DRAFT = 'Take longer per turn, with up to 12 hours per pick. The Discord bot mentions you when it’s your turn. If you miss it, the site picks from your draft list.';

export const slowDraft = (wheel?: Wheel | null, own?: number | null) => SLOW_DRAFT.replace(missedTurn(null), missedTurn(wheel)).replace(turnLength(LONGEST_TURN), turnLength(own ?? LONGEST_TURN));

/** The short one, for the create league form: two lines, also on phones. */
export const SLOW_DRAFT_SHORT = 'More time (up to 12 hours) per pick. Discord bot mentions you when it’s your turn.';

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

/** Minutes between the last spot being taken and the start, when a draft waited for that. The database has the same number. */
export const NOTICE = 30;

/** What a host can choose for each pick, in seconds. The database takes any whole minutes between SHORTEST_TURN and LONGEST_TURN. */
export const TURN_CHOICES = [600, 1800, 3600, 2 * 3600, 3 * 3600, 4 * 3600, 6 * 3600, 8 * 3600, 12 * 3600];

/** When the draft would end if every pick took its whole turn. */
export const latestEnd = (from: Date, seconds: number, picks: number) => new Date(from.getTime() + seconds * picks * 1000);

/** The start a slow draft gets unless the host picks one: within two hours, on a quarter hour, and never past the deadline. */
export function slowDraftStart(from: Date): Date {
    const at = new Date(from.getTime() + 2 * 3600_000);
    at.setMinutes(Math.floor(at.getMinutes() / 15) * 15, 0, 0);
    const latest = autodraftDeadline();
    return at > latest ? latest : at;
}

/** A slow draft that starts less than this long before it has to be over is called "Quickly Slow". */
const QUICKLY_MS = 14 * 24 * 3600_000;
export const isQuicklySlow = (start: Date, finish = slowDraftFinish()) => finish.getTime() - start.getTime() < QUICKLY_MS;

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

/** Time left in a long turn, down to the second: "1d 2h 05m 09s", "6h 01m 43s", "4m 59s", "9s". */
export function turnLeft(ms: number): string {
    const s = Math.max(0, Math.ceil(ms / 1000));
    const parts: [number, string][] = [[Math.floor(s / 86400), 'd'], [Math.floor(s / 3600) % 24, 'h'], [Math.floor(s / 60) % 60, 'm'], [s % 60, 's']];
    const first = parts.findIndex(([n]) => n > 0);
    // Two digits after the first part, so the clock doesn't jump around as it counts.
    return parts.slice(first < 0 ? 3 : first).map(([n, unit], i) => `${i > 0 && unit !== 'h' ? String(n).padStart(2, '0') : n}${unit}`).join(' ');
}
