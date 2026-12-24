import { describe, expect, it } from 'vitest';
import { isEarly, POLL, pollWait } from '../../frontend/src/lib/draftPolling';
import { formatIn } from '../../frontend/src/lib/season';

const MIN = 60_000;
const START = Date.parse('2026-12-28T17:00:00Z');
const lobby = { phase: 'lobby', teams: [1, 2], order: 'snake', rounds: 2, n: 0, ends_at: null } as any;

describe('looking for the start of a live draft', () => {
    it('is slow until half an hour before, then quick', () => {
        expect(pollWait(lobby, 1, false, START - 31 * MIN, START)).toBe(POLL.early);
        expect(pollWait(lobby, 1, false, START - 29 * MIN, START)).toBe(POLL.lobby);
        expect(pollWait(lobby, 1, false, START + 60 * MIN, START)).toBe(POLL.lobby);
    });
    it('is slow again when nobody started it for hours, and without a time', () => {
        expect(isEarly(START, START + 181 * MIN)).toBe(true);
        expect(isEarly(null, START)).toBe(true);
    });
    it('barely asks from a background tab days ahead, but is back in time', () => {
        expect(pollWait(lobby, 1, true, START - 3 * 24 * 60 * MIN, START)).toBe(60 * MIN);
        expect(pollWait(lobby, 1, true, START - 40 * MIN, START)).toBe(10 * MIN);
        expect(pollWait(lobby, 1, true, START - 10 * MIN, START)).toBe(POLL.hidden);
    });
});

describe('time left in words', () => {
    it.each([[20_000, 'in 1 minute'], [10 * MIN + 20_000, 'in 10 minutes'], [60 * MIN, 'in 1 hour'], [5 * 60 * MIN, 'in 5 hours'], [24 * 60 * MIN, 'in 1 day'], [72 * 60 * MIN, 'in 3 days'], [0, ''], [-MIN, '']])('%i is "%s"', (ms, text) => expect(formatIn(ms)).toBe(text));
});
