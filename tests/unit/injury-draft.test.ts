import { describe, expect, it } from 'vitest';
import { canStillRun, firstRunAt, injuryDraftTime, needBackup, tooSoon } from '../../frontend/src/lib/injuryDraft';
import { results } from '../../frontend/src/lib/tradeList';
import { changeSummary } from '../../frontend/src/lib/trades';

const LATEST = new Date('2027-01-08T13:00:00Z');
const drafted: any = { draftStyle: 'live', autodraftCompletedAt: '2026-12-20T00:00:00Z' };
const g = (id: number, name = `G${id}`) => ({ id, firstName: name, lastName: 'X' }) as any;
const trade = (add: number, drop: number, more = {}) => ({ id: add * 100 + drop, rank: 1, status: 'pending', add: g(add), drop: g(drop), resultNote: null, updatedAt: '', runId: 1, ...more }) as any;

describe('when it can be', () => {
    it('is from December 15, Eastern time, until Week 1 locks, once the league has drafted', () => {
        for (const [at, yes] of [
            ['2026-12-15T04:59:00Z', false],
            ['2026-12-15T05:00:00Z', true],
            ['2027-01-08T13:59:00Z', true],
            ['2027-01-08T14:00:00Z', false],
            ['2027-10-01T00:00:00Z', false]
        ] as const)
            expect([at, injuryDraftTime(drafted, new Date(at))]).toEqual([at, yes]);
        const at = new Date('2026-12-28T17:00:00Z');
        expect(injuryDraftTime({ ...drafted, autodraftCompletedAt: null }, at)).toBe(false);
        expect(injuryDraftTime({ draftStyle: 'previously_drafted', autodraftCompletedAt: null } as any, at)).toBe(true);
    });
    it('starts with a time that works, however late the host is', () => {
        for (const at of ['2026-12-15T05:00:00Z', '2026-12-28T17:20:00Z', '2027-01-05T17:20:00Z', '2027-01-07T17:20:00Z', '2027-01-08T11:59:00Z']) {
            const now = new Date(at);
            const first = firstRunAt(LATEST, now);
            expect(first.getTime()).toBeLessThanOrEqual(LATEST.getTime());
            expect([at, tooSoon(first, now)]).toEqual([at, false]);
        }
        expect(canStillRun(LATEST, new Date('2027-01-08T12:01:00Z'))).toBe(false);
    });
});

it('asks for a backup when only one gymnast could replace someone', () => {
    expect(needBackup([trade(50, 1), trade(51, 1), trade(50, 2)])).toEqual({ alone: [{ drop: g(2), add: g(50) }], shared: null });
    // The same two for both: one lost pick already means someone stays.
    expect(needBackup([trade(50, 1), trade(51, 1), trade(50, 2), trade(51, 2)])).toEqual({ alone: [], shared: { picks: 2, drops: 2 } });
    expect(needBackup([trade(50, 1), trade(51, 1), trade(52, 2), trade(51, 2)]).shared).toBeNull();
    expect(needBackup([])).toEqual({ alone: [], shared: null });
});

it('says in History who opened it and what changed', () => {
    const say = (change: object) => changeSummary({ actorId: 'host', changes: [change] } as any, 'host').text;
    expect(say({ what: 'injury_draft', to: '2027-01-05T01:00:00Z', count: 1 })).toMatch(/^The league host opened the injury draft with 1 gymnast on the injury list\. It runs Jan \d/);
    expect(say({ what: 'injury_draft_changed', added: ['Ada Archer'], removed: ['Bea Byrd', 'Cat Cole'], order: true })).toBe(
        'The league host changed the injury draft. Added to the injury list: Ada Archer. Taken off the injury list: Bea Byrd and Cat Cole. The pick order is new.'
    );
    expect(say({ what: 'injury_draft_canceled' })).toBe('The league host canceled the injury draft, so nobody was replaced.');
    expect(say({ what: 'injury_draft_missed' })).toBe('The injury draft couldn’t run before Week 1 locked, so no team changed.');
});

it('puts the results in the site’s words', () => {
    expect(results([trade(51, 1, { status: 'invalid', resultNote: 'The gymnast you meant to drop already left your roster' })]).map((r) => r.note)).toEqual(['She already left your roster']);
});
