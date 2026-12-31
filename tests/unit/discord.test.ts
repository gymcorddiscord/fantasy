import { expect, it } from 'vitest';
import { canAnnounce } from '../../frontend/src/lib/discord';

const now = new Date('2026-12-31T12:00:00Z');
const league = (more: object) => ({ draftStyle: 'live' as const, autodraftStartAt: null, autodraftCompletedAt: null, startWhenFull: false, ...more });

it('a league can look for players until its draft starts, and a slow draft also while it waits for them', () => {
    expect(canAnnounce(league({ autodraftStartAt: '2026-12-31T13:00:00Z' }), now)).toBe(true);
    expect(canAnnounce(league({ autodraftStartAt: '2026-12-31T11:00:00Z' }), now)).toBe(false);
    expect(canAnnounce(league({}), now)).toBe(false);
    expect(canAnnounce(league({ startWhenFull: true }), now)).toBe(true);
    expect(canAnnounce(league({ startWhenFull: true, autodraftCompletedAt: '2026-12-31T11:00:00Z' }), now)).toBe(false);
});
