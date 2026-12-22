import { describe, expect, it } from 'vitest';
import { bestAvailable, draftReducer, picksUntil, seatForPick, type DraftState } from '../../frontend/src/lib/liveDraft';
import { isPreDraft } from '../../frontend/src/lib/predraft';

const order = (teams: number, rounds: number, kind: 'snake' | 'rotating' | 'fixed') => Array.from({ length: teams * rounds }, (_, n) => seatForPick(n, teams, kind));

const fresh = (over: Partial<DraftState> = {}): DraftState => ({
    v: 1, phase: 'lobby', order: 'snake', rounds: 2, seconds: 60, picks: [], endsAt: null, pausedMs: null, list: [], autopick: false,
    teams: [1, 2, 3].map((id) => ({ id, name: `P${id}`, color1: null, color2: null })), ...over
});
const live = (over: Partial<DraftState> = {}) => draftReducer(fresh(over), { type: 'start', at: 1000 });
const pick = (s: DraftState, gymnastId: number, at = 2000) => draftReducer(s, { type: 'pick', n: s.picks.length, gymnastId, auto: false, at });

describe('turn order', () => {
    it('snake turns around each round', () => expect(order(3, 3, 'snake')).toEqual([0, 1, 2, 2, 1, 0, 0, 1, 2]));
    it('rotating starts one team later each round', () => expect(order(3, 3, 'rotating')).toEqual([0, 1, 2, 1, 2, 0, 2, 0, 1]));
    it('fixed repeats', () => expect(order(3, 2, 'fixed')).toEqual([0, 1, 2, 0, 1, 2]));
    it('gives every team one pick a round', () => {
        for (const kind of ['snake', 'rotating', 'fixed'] as const) {
            const all = order(7, 9, kind);
            for (let r = 0; r < 9; r++) expect(new Set(all.slice(r * 7, r * 7 + 7)).size).toBe(7);
        }
    });
});

describe('a live draft', () => {
    it('gives each pick to the team that’s up, and finishes when rosters are full', () => {
        let s = live();
        for (const id of [10, 11, 12, 13, 14, 15]) s = pick(s, id);
        expect(s.picks.map((p) => p.teamId)).toEqual([1, 2, 3, 3, 2, 1]);
        expect(s).toMatchObject({ phase: 'done', endsAt: null });
        expect(pick(s, 16).picks).toHaveLength(6);
    });

    it('refuses a gymnast who’s taken, and a second pick on one turn', () => {
        const s = pick(live(), 10);
        expect(pick(s, 10)).toBe(s);
        expect(draftReducer(s, { type: 'pick', n: 0, gymnastId: 11, auto: true, at: 2000 })).toBe(s);
    });

    it('takes a drafted gymnast off your list and restarts the clock', () => {
        const s = pick(live({ list: [10, 11] }), 10, 5000);
        expect(s.list).toEqual([11]);
        expect(s.endsAt).toBe(65000);
    });

    it('keeps the time left through a pause', () => {
        const paused = draftReducer(live(), { type: 'pause', at: 21000 });
        expect(paused).toMatchObject({ pausedMs: 40000, endsAt: null });
        expect(draftReducer(paused, { type: 'resume', at: 100000 })).toMatchObject({ pausedMs: null, endsAt: 140000 });
    });

    it('pauses with a full clock after taking back a pick', () => {
        expect(draftReducer(pick(live(), 10), { type: 'undo' })).toMatchObject({ picks: [], phase: 'live', pausedMs: 60000, endsAt: null });
    });

    it('can’t change its settings once it’s running', () => {
        const s = live();
        expect(draftReducer(s, { type: 'settings', patch: { seconds: 15 } })).toBe(s);
    });

    it('says how many picks until your turn', () => {
        const s = pick(live(), 10);
        expect(picksUntil(s, 2)).toBe(0);
        expect(picksUntil(s, 1)).toBe(4);
        expect(picksUntil({ ...s, rounds: 1 }, 1)).toBeNull();
    });
});

it('autopick takes your list in order, then the best left, then nobody', () => {
    expect(bestAvailable([5, 6], [1, 2], new Set([5]))).toBe(6);
    expect(bestAvailable([5], [1, 2], new Set([5, 1]))).toBe(2);
    expect(bestAvailable([], [1], new Set([1]))).toBeNull();
});

it('knows which leagues are still waiting for their draft', () => {
    expect(isPreDraft({ draftStyle: 'live', autodraftCompletedAt: null })).toBe(true);
    expect(isPreDraft({ draftStyle: 'autodraft', autodraftCompletedAt: '2026-12-22T00:00:00Z' })).toBe(false);
    expect(isPreDraft({ draftStyle: 'previously_drafted', autodraftCompletedAt: null })).toBe(false);
});
