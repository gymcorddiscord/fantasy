import { beforeAll, expect, test, vi } from 'vitest';
import { calendarFile, draftEntry, googleCalendarUrl, liveDraftLength } from '../../frontend/src/lib/calendar';

const league = { id: 7, name: 'Beam, Queens; & Co', draftStyle: 'live' as const, slowDraft: false, maxTeams: 8, rosterSize: 20 };
const start = Date.UTC(2027, 0, 5, 1, 0);
const minutes = (e: { start: Date; end: Date }) => (e.end.getTime() - e.start.getTime()) / 60_000;

beforeAll(() => void vi.stubGlobal('window', { location: { origin: 'https://example.com' } }));

test('a live draft takes half the clock for every pick, in quarters of an hour', () => {
    expect(liveDraftLength(8, 20, 90)).toBe(120 * 60_000);
    expect(liveDraftLength(5, 25, 60)).toBe(75 * 60_000); // 62.5 minutes
    expect(liveDraftLength(2, 1, 30)).toBe(15 * 60_000);
});

test('teams that can still join count, and a league without a limit counts as a usual one', () => {
    expect(minutes(draftEntry(league, start, { live: { teams: 2, seconds: 60 } }))).toBe(90); // 80 minutes
    expect(minutes(draftEntry({ ...league, maxTeams: null }, start, { live: { teams: 2, seconds: 60 } }))).toBe(90);
    expect(minutes(draftEntry({ ...league, maxTeams: null }, start, { live: { teams: 12, seconds: 60 } }))).toBe(120);
});

test('an autodraft is a short entry', () => {
    const e = draftEntry({ ...league, draftStyle: 'autodraft' }, start);
    expect(minutes(e)).toBe(15);
    expect(e.title).toBe('Autodraft: Beam, Queens; & Co');
});

test('the calendar file is valid, in UTC, and links to the league without an invite', () => {
    const file = calendarFile(draftEntry(league, start, { live: { teams: 8, seconds: 90 } }), new Date(Date.UTC(2026, 11, 26)));
    expect(file.endsWith('END:VCALENDAR\r\n')).toBe(true);
    for (const line of file.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    const whole = file.replace(/\r\n /g, '');
    expect(whole).toContain('DTSTART:20270105T010000Z\r\nDTEND:20270105T030000Z');
    expect(whole).toContain('SUMMARY:Live draft: Beam\\, Queens\\; & Co\r\n');
    expect(whole).toContain('#/league/7');
    expect(whole).not.toContain('/join/');
});

test('names with emoji fold without breaking a character', () => {
    const name = '🤸'.repeat(40);
    const file = calendarFile(draftEntry({ ...league, name }, start, { live: { teams: 8, seconds: 90 } }), new Date());
    expect(file.replace(/\r\n /g, '')).toContain(name);
});

test('Google gets the same times, and Android phones open the app or fall back to the website', () => {
    const e = draftEntry(league, start, { live: { teams: 8, seconds: 90 } });
    const url = new URL(googleCalendarUrl(e, false));
    expect(url.searchParams.get('dates')).toBe('20270105T010000Z/20270105T030000Z');
    expect(url.searchParams.get('text')).toBe(e.title);
    const intent = googleCalendarUrl(e, true);
    expect(intent).toMatch(/^intent:\/\/calendar\.google\.com\/.*#Intent;scheme=https;/);
    expect(intent.match(/#/g)).toHaveLength(1);
    expect(decodeURIComponent(intent.match(/browser_fallback_url=([^;]*);end$/)![1])).toBe(googleCalendarUrl(e, false));
});

test('a slow draft only marks its start, because nobody has to be there', () => {
    const e = draftEntry({ ...league, slowDraft: true }, start, { live: { teams: 8, seconds: 5400 } });
    expect(minutes(e)).toBe(15);
    expect(e.title).toBe('Slow draft starts: Beam, Queens; & Co');
    expect(e.details).toContain('The Discord bot mentions you when it’s your turn.');
});
