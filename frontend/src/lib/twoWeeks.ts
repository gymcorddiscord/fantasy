/** The two weeks of days a date picker shows at a time. Weeks start on Sunday. */

/** `page` is how many times two weeks ahead of this week. */
export function twoWeeks(today: Date, page: number): Date[] {
    const sunday = today.getDate() - today.getDay() + page * 14;
    return Array.from({ length: 14 }, (_, i) => new Date(today.getFullYear(), today.getMonth(), sunday + i));
}

/** The page a day is on. Days before this week count as this week. */
export function weeksAhead(day: Date, today: Date): number {
    const [first] = twoWeeks(today, 0);
    // Counted in calendar days, so the hour that clocks skip in March doesn't matter.
    const days = (Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) - Date.UTC(first.getFullYear(), first.getMonth(), first.getDate())) / 86_400_000;
    return Math.max(0, Math.floor(days / 14));
}

export const isSameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

const short = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
/** "Dec 27 to Jan 9" */
export const rangeName = (days: Date[]) => `${short(days[0])} to ${short(days[days.length - 1])}`;
/** Only the 1st says its month. */
export const dayName = (d: Date) => (d.getDate() === 1 ? short(d) : String(d.getDate()));
