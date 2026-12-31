import { expect, test } from 'vitest';
import type { LeagueMembership } from '../../frontend/src/lib/api';
import { draftNow, isDrafting } from '../../frontend/src/lib/draftNow';

const now = new Date(2027, 0, 5, 9);
const league = (l: object) => ({ id: 7, leagueId: 1, league: { draftStyle: 'live', slowDraft: true, autodraftStartAt: new Date(2027, 0, 5, 8).toISOString(), autodraftCompletedAt: null, ...l } }) as unknown as LeagueMembership;

test('a slow draft is on once its time has passed, an ordinary one once the host has started it', () => {
    const none = new Map();
    expect(isDrafting(league({}), now, none)).toBe(true);
    expect(isDrafting(league({ autodraftStartAt: null }), now, none)).toBe(false); // waits until the league is full
    expect(isDrafting(league({ autodraftStartAt: new Date(2027, 0, 5, 10).toISOString() }), now, none)).toBe(false);
    expect(isDrafting(league({ slowDraft: false }), now, none)).toBe(false);
    expect(isDrafting(league({ slowDraft: false }), now, new Map([[1, 'on']]))).toBe(true);
    expect(isDrafting(league({ slowDraft: false }), now, new Map([[1, 'paused']]))).toBe(true);
    expect(isDrafting(league({}), now, new Map([[1, 'off']]))).toBe(false);
    expect(isDrafting(league({ autodraftCompletedAt: now.toISOString() }), now, new Map([[1, 'on']]))).toBe(false);
});

test('says whose turn it is', () => {
    const view = { phase: 'live', autopick: false, paused_ms: null, teams: [7, 8], n: 0, order: 'snake' } as const;
    const at = (v: object, me = 7) => draftNow({ ...view, ...v } as any, me);
    expect(at({})).toBe('turn');
    expect(at({}, 8)).toBe('on');
    expect(at({ n: 3 })).toBe('turn'); // snake: 7, 8, 8, 7
    expect(at({ autopick: true })).toBe('on');
    expect(at({ paused_ms: 5 })).toBe('paused');
    expect(at({ phase: 'lobby' })).toBe('off');
    expect(draftNow(null, 7)).toBe('off');
});
