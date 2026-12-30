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

/** Latest time a league host can schedule an autodraft: noon ET the day before Week 1 locks (Jan 7, 12 PM ET in 2027). */
export function autodraftDeadline(season: number = seasonFor()): Date {
    return easternInstant(season, 0, firstFridayDay(season) - 1, 12);
}

export function isWeekLocked(season: number, week: number, at: Date = now()): boolean {
    return at.getTime() >= lockAt(season, week).getTime();
}

/** True from the Monday after a week's meets, 9 AM Eastern, when its weekend scores have loaded. */
export function weekScored(season: number, week: number, at: Date = now()): boolean {
    return at.getTime() >= easternInstant(season, 0, firstFridayDay(season) + (week - 1) * 7 + 3, 9).getTime();
}
/** True from 9 AM Eastern the morning after the week's last meet, and never before Monday's. */
export function weekFinished(season: number, week: number, lastMeetDate: string, at: Date = now()): boolean {
    const [y, m, d] = lastMeetDate.split('-').map(Number);
    return weekScored(season, week, at) && at.getTime() >= easternInstant(y, m - 1, d + 1, 9).getTime();
}
export const weekOneScored = (season: number, at: Date = now()) => weekScored(season, 1, at);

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

/** "EST": the viewer's time zone on that date. */
export function zoneName(d: Date): string {
    return new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value ?? '';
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

/** Like formatCountdown, but with seconds in the last hour: "24:12". */
export function formatCountdownClock(ms: number): string {
    if (ms >= 3600_000) return formatCountdown(ms);
    const secs = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
}

/** Time left in words: "in 10 minutes", "in 3 hours", "in 2 days". Empty once it has passed. */
export function formatIn(ms: number): string {
    if (ms <= 0) return '';
    const say = (n: number, unit: string) => `in ${n} ${unit}${n === 1 ? '' : 's'}`;
    const mins = Math.max(1, Math.round(ms / 60000));
    if (mins < 60) return say(mins, 'minute');
    const hours = Math.round(mins / 60);
    return hours < 24 ? say(hours, 'hour') : say(Math.round(hours / 24), 'day');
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

const DAY_INDEX: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

/** Waivers run at 11:59 PM Eastern on the league's day. Shown in the viewer's zone: "Thursday 4:59 AM GMT". */
export function waiverRunLocal(dayCode: string | null | undefined, season: number = seasonFor()): string {
    const want = DAY_INDEX[(dayCode ?? 'wed').slice(0, 3)] ?? 3;
    // Any January week of the season works; find the date whose weekday matches.
    let day = 10;
    while (new Date(Date.UTC(season, 0, day)).getUTCDay() !== want) day++;
    const at = new Date(easternInstant(season, 0, day, 23).getTime() + 59 * 60000);
    return new Intl.DateTimeFormat('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(at);
}

/** The first waiver run for a league whose waivers start in `startWeek`: the first one after the week before it locks. */
export function firstWaiverRun(dayCode: string | null | undefined, startWeek: number, season: number = seasonFor()): Date {
    const want = DAY_INDEX[(dayCode ?? 'wed').slice(0, 3)] ?? 3;
    const friday = firstFridayDay(season) + (startWeek - 2) * 7;
    return new Date(easternInstant(season, 0, friday + ((want - 5 + 7) % 7), 23).getTime() + 59 * 60000);
}

/** Short weekday of a meet in the viewer's zone ("Fri"). Uses the ET clock time when known, else the calendar date. */
export function meetDayLocal(date: string, time: string | null | undefined): string {
    const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)\s*ET$/i.exec((time ?? '').trim());
    if (!m) return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
    const [y, mo, d] = date.split('-').map(Number);
    let h = Number(m[1]) % 12;
    if (m[3].toUpperCase() === 'PM') h += 12;
    const at = new Date(easternInstant(y, mo - 1, d, h).getTime() + Number(m[2]) * 60000);
    return new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(at);
}

/** A meet's date and "7:00 PM ET" time, shown in the viewer's zone. Falls back to the date alone when the time isn't a clock time. */
export function meetWhenLocal(date: string, time: string | null | undefined): string {
    const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)\s*ET$/i.exec((time ?? '').trim());
    if (!m) return time ? `${formatShortDate(date)}, ${time}` : formatShortDate(date);
    const [y, mo, d] = date.split('-').map(Number);
    let h = Number(m[1]) % 12;
    if (m[3].toUpperCase() === 'PM') h += 12;
    const at = new Date(easternInstant(y, mo - 1, d, h).getTime() + Number(m[2]) * 60000);
    return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(at);
}
