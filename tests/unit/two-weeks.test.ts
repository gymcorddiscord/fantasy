import { expect, test } from 'vitest';
import { dayName, rangeName, twoWeeks, weeksAhead } from '../../frontend/src/lib/twoWeeks';

const wed = new Date(2026, 11, 30, 21, 0);

test('two weeks start on this Sunday and go over the new year', () => {
    const days = twoWeeks(wed, 0);
    expect(days).toHaveLength(14);
    expect(rangeName(days)).toBe('Dec 27 to Jan 9');
    expect(days.map(dayName).slice(3, 7)).toEqual(['30', '31', 'Jan 1', '2']);
    expect(rangeName(twoWeeks(wed, 1))).toBe('Jan 10 to Jan 23');
});

test('it opens where the picked day is', () => {
    expect(weeksAhead(new Date(2027, 0, 9, 23, 55), wed)).toBe(0);
    expect(weeksAhead(new Date(2027, 0, 10, 0, 0), wed)).toBe(1);
    expect(weeksAhead(new Date(2027, 0, 31), wed)).toBe(2);
    expect(weeksAhead(new Date(2026, 10, 1), wed)).toBe(0);
    // Clocks change on March 14, 2027.
    expect(weeksAhead(new Date(2027, 2, 21), new Date(2027, 2, 7))).toBe(1);
    expect(weeksAhead(new Date(2027, 2, 20, 23), new Date(2027, 2, 7))).toBe(0);
});
