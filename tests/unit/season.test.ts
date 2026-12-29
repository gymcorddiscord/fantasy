import { afterEach, describe, expect, it } from 'vitest';
import { autodraftDeadline, currentLineupWeek, effectiveWeek, formatCountdown, isWeekLocked, lockAt, meetWhenLocal, now, seasonFor, seasonState, setClockOffset, waiverRunLocal, weekFinished, weekOneScored, weekRangeShort, weekStatus } from '../../frontend/src/lib/season';

const at = (iso: string) => new Date(iso);

describe('season calendar', () => {
    it('locks Week 1 on the first Friday on or after Jan 2, 9 AM Eastern', () => {
        expect(lockAt(2027, 1).toISOString()).toBe('2027-01-08T14:00:00.000Z');
        expect(lockAt(2026, 1).toISOString()).toBe('2026-01-02T14:00:00.000Z'); // Jan 2 is itself a Friday
        expect(lockAt(2028, 1).toISOString()).toBe('2028-01-07T14:00:00.000Z');
    });

    it('keeps the lock at 9 AM Eastern after the clocks change', () => {
        expect(lockAt(2027, 10).toISOString()).toBe('2027-03-12T14:00:00.000Z');
        expect(lockAt(2027, 11).toISOString()).toBe('2027-03-19T13:00:00.000Z');
        expect(currentLineupWeek(2027, at('2027-03-19T12:59:59Z'))).toBe(11);
        expect(currentLineupWeek(2027, at('2027-03-19T14:00:00Z'))).toBe(12);
    });

    it('locks at the exact second, not before', () => {
        expect(isWeekLocked(2027, 1, at('2027-01-08T13:59:59Z'))).toBe(false);
        expect(isWeekLocked(2027, 1, at('2027-01-08T14:00:00Z'))).toBe(true);
    });

    it('counts Week 1 as scored from the Monday after it', () => {
        expect(weekOneScored(2027, at('2027-01-11T13:59:59Z'))).toBe(false);
        expect(weekOneScored(2027, at('2027-01-11T14:00:00Z'))).toBe(true);
    });

    it('opens the next week the moment one locks', () => {
        expect(currentLineupWeek(2027, at('2026-12-28T17:00:00Z'))).toBe(1);
        expect(currentLineupWeek(2027, at('2027-01-08T14:00:00Z'))).toBe(2);
        expect(currentLineupWeek(2027, at('2027-01-15T13:59:00Z'))).toBe(2);
    });

    it('treats July onward as next year’s season', () => {
        expect(seasonFor(at('2026-06-30T12:00:00Z'))).toBe(2026);
        expect(seasonFor(at('2026-07-02T12:00:00Z'))).toBe(2027);
        expect(seasonFor(at('2027-01-01T03:00:00Z'))).toBe(2027); // still Dec 31 in the East
    });

    it('moves through preseason, season and postseason', () => {
        expect(seasonState(12, at('2027-01-07T17:00:00Z'))).toMatchObject({ phase: 'preseason', week: 1 });
        expect(seasonState(12, at('2027-02-16T17:00:00Z'))).toMatchObject({ phase: 'season', week: 7 });
        expect(seasonState(12, at('2027-03-27T17:00:00Z'))).toMatchObject({ phase: 'postseason', week: 12 });
    });

    it('calls a locked week live until the next one locks', () => {
        expect(weekStatus(2027, 2, at('2027-01-12T17:00:00Z'))).toBe('open');
        expect(weekStatus(2027, 1, at('2027-01-12T17:00:00Z'))).toBe('live');
        expect(weekStatus(2027, 1, at('2027-01-15T17:00:00Z'))).toBe('final');
    });

    it('sets the last autodraft time to noon Eastern the day before Week 1 locks', () => {
        expect(autodraftDeadline(2027).toISOString()).toBe('2027-01-07T17:00:00.000Z');
    });

    it('counts a roster change from the next week to lock', () => {
        expect(effectiveWeek('2027-01-08T13:00:00Z')).toBe(1);
        expect(effectiveWeek('2027-01-08T15:00:00Z')).toBe(2);
    });
});

describe('test dates', () => {
    afterEach(() => setClockOffset(0));
    it('shift the whole calendar', () => {
        setClockOffset(at('2027-02-16T17:00:00Z').getTime() - Date.now());
        expect(Math.abs(now().getTime() - at('2027-02-16T17:00:00Z').getTime())).toBeLessThan(1000);
        expect(seasonState().week).toBe(7);
    });
});

describe('dates in words', () => {
    it('counts down', () => {
        expect(formatCountdown(0)).toBe('now');
        expect(formatCountdown(20_000)).toBe('1m');
        expect(formatCountdown(5 * 3600_000 + 12 * 60_000)).toBe('5h 12m');
        expect(formatCountdown(76 * 3600_000)).toBe('3d 4h');
    });
    it('shortens a week, also across two months', () => {
        expect(weekRangeShort(2027, 2)).toBe('Jan 15–21');
        expect(weekRangeShort(2027, 4)).toBe('Jan 29–Feb 4');
    });
    it('shows meet and waiver times in the viewer’s zone (tests run in Eastern)', () => {
        expect(meetWhenLocal('2027-01-09', '7:00 PM ET')).toMatch(/^Sat, Jan 9, 7:00\sPM EST$/);
        expect(meetWhenLocal('2027-01-09', 'TBA')).toBe('Sat, Jan 9, TBA');
        expect(waiverRunLocal('wed_2359', 2027)).toMatch(/^Wednesday\D+11:59\sPM EST$/);
    });
});

describe('when a week is finished', () => {
    it('Monday 9 AM Eastern after a normal weekend', () => {
        expect(weekFinished(2027, 1, '2027-01-10', at('2027-01-11T13:59:00Z'))).toBe(false);
        expect(weekFinished(2027, 1, '2027-01-10', at('2027-01-11T14:00:00Z'))).toBe(true);
        // Everyone competed on Friday: still Monday, when the scores have loaded.
        expect(weekFinished(2027, 1, '2027-01-08', at('2027-01-09T15:00:00Z'))).toBe(false);
    });
    it('the morning after a later meet', () => {
        expect(weekFinished(2027, 2, '2027-01-19', at('2027-01-19T23:00:00Z'))).toBe(false);
        expect(weekFinished(2027, 2, '2027-01-19', at('2027-01-20T14:00:00Z'))).toBe(true);
        // Over the end of a month.
        expect(weekFinished(2027, 4, '2027-01-31', at('2027-02-01T14:00:00Z'))).toBe(true);
    });
});
