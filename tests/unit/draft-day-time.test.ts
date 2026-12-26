import { expect, test } from 'vitest';
import { draftDayTime } from '../../frontend/src/lib/predraft';

test('a draft shows its day and time, Today on the day, and says when no date is set', () => {
    const now = new Date(2027, 0, 5, 9);
    const at = (d: Date) => draftDayTime({ autodraftStartAt: d.toISOString() }, now);
    expect(at(new Date(2027, 0, 8, 20))).toEqual({ day: 'Jan 8', time: expect.stringMatching(/^8\sPM$/) });
    expect(at(new Date(2027, 0, 5, 20, 30))).toEqual({ day: 'Today', time: expect.stringMatching(/^8:30\sPM$/) });
    expect(draftDayTime({ autodraftStartAt: null }, now)).toEqual({ day: 'No date', time: 'yet' });
});
