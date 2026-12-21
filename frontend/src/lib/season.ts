/**
 * The season calendar — the single source of truth on the client for "what
 * week is it" and "is this week locked". Mirrors the SQL functions
 * season_first_friday / lineup_lock_at / current_lineup_week (see
 * db/migrations), which the database uses to actually enforce the lock.
 *
 * Fixed system-wide rules (PRD 12.3, decided Dec 2026):
 *  - The season starts Jan 2.
 *  - Lineups lock every Friday at 9:00 AM Eastern. Week 1 locks on the first
 *    Friday on or after Jan 2 (Jan 8 in 2027). Meets before that are "Week 0"
 *    and never count.
 *  - A meet belongs to the week whose Friday lock it falls after, so
 *    Thursday-night meets count toward the previous week.
 *
 * Admins and QA accounts can "time travel" (see TimeTravel) so the whole
 * in-season experience can be rehearsed in December. The offset is stored
 * server-side, so the database's lock rules move with it — for that user only.
 */

export const IS_TEST_SITE = import.meta.env.VITE_SITE_ENV === 'test' || import.meta.env.DEV;

// Clock offset for QA time travel. Lives in the database (qa_time_travel,
// settable only by admins and QA accounts) so the server's lock checks and
// the screens agree. Loaded once per sign-in by AuthContext.
let offsetMs = 0;

export function setClockOffset(ms: number) {
    offsetMs = ms;
}

export function clockOffsetMs(): number {
    return offsetMs;
}

/** "Now", honoring QA time travel. Use this instead of `new Date()` for anything season-related. */
export function now(): Date {
    return new Date(Date.now() + offsetMs);
}

const ET = 'America/New_York';

/** Offset of America/New_York from UTC, in minutes, at the given instant (negative: -300 or -240). */
function etOffsetMinutes(at: Date): number {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: ET,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    }).formatToParts(at);
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
    return Math.round((asUtc - at.getTime()) / 60000);
}

/** The instant that is `hour:00` Eastern on the given calendar day. */
function easternInstant(year: number, monthIndex: number, day: number, hour: number): Date {
    const guess = new Date(Date.UTC(year, monthIndex, day, hour, 0, 0));
    const offset = etOffsetMinutes(guess);
    return new Date(guess.getTime() - offset * 60000);
}

function easternParts(at: Date): { year: number; month: number } {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: ET, year: 'numeric', month: 'numeric' }).formatToParts(at);
    return {
        year: Number(parts.find((p) => p.type === 'year')?.value),
        month: Number(parts.find((p) => p.type === 'month')?.value)
    };
}

/** July onward is preseason for the following year's season. */
export function seasonFor(at: Date = now()): number {
    const { year, month } = easternParts(at);
    return month >= 7 ? year + 1 : year;
}

/** Day-of-month in January of the first Friday on/after Jan 2. */
function firstFridayDay(season: number): number {
    const jan2Dow = new Date(Date.UTC(season, 0, 2)).getUTCDay();
    return 2 + ((5 - jan2Dow + 7) % 7);
}

/** When week `week`'s lineups lock: Friday 9:00 AM Eastern. */
export function lockAt(season: number, week: number): Date {
    return easternInstant(season, 0, firstFridayDay(season) + (Math.max(week, 1) - 1) * 7, 9);
}

export function isWeekLocked(season: number, week: number, at: Date = now()): boolean {
    return at.getTime() >= lockAt(season, week).getTime();
}

/** The week whose lineups are open right now (the first week not yet locked). */
export function currentLineupWeek(season: number = seasonFor(), at: Date = now()): number {
    const first = lockAt(season, 1).getTime();
    if (at.getTime() < first) return 1;
    return Math.floor((at.getTime() - first) / (7 * 86400000)) + 2;
}

/** Regular season + conference championships. Used when the meets table can't tell us. */
export const DEFAULT_SEASON_WEEKS = 12;

export type SeasonPhase = 'preseason' | 'season' | 'postseason';

export interface SeasonState {
    season: number;
    /** The week whose lineups are open. */
    week: number;
    phase: SeasonPhase;
    lastWeek: number;
    /** When `week` locks. */
    lockAt: Date;
    now: Date;
}

export function seasonState(lastWeek: number = DEFAULT_SEASON_WEEKS, at: Date = now()): SeasonState {
    const season = seasonFor(at);
    const week = currentLineupWeek(season, at);
    let phase: SeasonPhase = 'season';
    if (at.getTime() < lockAt(season, 1).getTime()) phase = 'preseason';
    else if (week > lastWeek) phase = 'postseason';
    return { season, week: Math.min(week, lastWeek), phase, lastWeek, lockAt: lockAt(season, Math.min(week, lastWeek)), now: at };
}

/** Status of any week relative to now. `live` = locked and meets are happening; `final` = the next week has locked too. */
export type WeekStatus = 'open' | 'live' | 'final';

export function weekStatus(season: number, week: number, at: Date = now()): WeekStatus {
    if (!isWeekLocked(season, week, at)) return 'open';
    return isWeekLocked(season, week + 1, at) ? 'final' : 'live';
}

// ---- formatting -----------------------------------------------------------

/** A moment in the viewer's own time zone, e.g. "Fri, Jan 15, 2:00 PM GMT". */
export function formatLock(d: Date): string {
    return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(d);
}

/** "Jan 15, 2:00 PM GMT" in the viewer's time zone (timestamps in lists). */
export function formatWhen(d: Date | string): string {
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(d));
}

/** Weekday and time of a lock in the viewer's zone: { day: "Friday", time: "2:00 PM GMT" }. */
export function lockDayTime(d: Date): { day: string; time: string } {
    return {
        day: new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(d),
        time: new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(d)
    };
}

export function formatShortDate(isoDate: string): string {
    // isoDate is a plain YYYY-MM-DD meet date — format it without a time zone shift.
    const [y, m, d] = isoDate.split('-').map(Number);
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** "3d 4h", "5h 12m", "14m", for a countdown. */
export function formatCountdown(ms: number): string {
    if (ms <= 0) return 'now';
    const mins = Math.floor(ms / 60000);
    const d = Math.floor(mins / 1440);
    const h = Math.floor((mins % 1440) / 60);
    const m = mins % 60;
    if (d > 0) return `${d}d ${h}h`;
    if (h > 0) return `${h}h ${m}m`;
    return `${Math.max(m, 1)}m`;
}

/** Week window as dates, for "Jan 8 – Jan 14". */
export function weekRangeLabel(season: number, week: number): string {
    const start = lockAt(season, week);
    const end = new Date(lockAt(season, week + 1).getTime() - 86400000);
    const f = new Intl.DateTimeFormat('en-US', { timeZone: ET, month: 'short', day: 'numeric' });
    return `${f.format(start)} – ${f.format(end)}`;
}

/** Compact week window for tight spots: "Jan 15–21", or "Jan 29–Feb 4" across months. */
export function weekRangeShort(season: number, week: number): string {
    const start = lockAt(season, week);
    const end = new Date(lockAt(season, week + 1).getTime() - 86400000);
    const md = new Intl.DateTimeFormat('en-US', { timeZone: ET, month: 'short', day: 'numeric' });
    const d = new Intl.DateTimeFormat('en-US', { timeZone: ET, day: 'numeric' });
    const m = new Intl.DateTimeFormat('en-US', { timeZone: ET, month: 'short' });
    return m.format(start) === m.format(end) ? `${md.format(start)}–${d.format(end)}` : `${md.format(start)}–${md.format(end)}`;
}

/** The first week a roster change made at `iso` counts for (the next week to lock). */
export function effectiveWeek(iso: string | Date): number {
    const at = typeof iso === 'string' ? new Date(iso) : iso;
    return currentLineupWeek(seasonFor(at), at);
}
