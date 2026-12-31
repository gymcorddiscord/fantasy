import { describe, expect, it } from 'vitest';
import { SAME_SCHOOL_RULE, sameSchool, schoolFit, type SchoolSpot } from '../../frontend/src/lib/sameSchool';
import { spinsForTrades } from '../../frontend/src/lib/tradeSpin';
import { rulesMessage, type LeagueState } from '../../supabase/functions/discord-league/message.ts';

/** Gymnast 31 is from school 3. */
const gym = (id: number, injuryStatus = 'healthy') => ({ id, firstName: 'G', lastName: String(id), injuryStatus, team: { id: Math.floor(id / 10), shortName: `S${Math.floor(id / 10)}` } }) as any;
const TEAM = [gym(10), gym(11), gym(20)];
const fit = (free: any[], { spots = [] as SchoolSpot[], size = 3 } = {}) => schoolFit({ spots, size, free, limit: null, teamOf: (id) => (TEAM.some((g) => g.id === id) ? 1 : undefined) });
const FREE = [gym(12), gym(21), gym(22), gym(30), gym(31)];

describe('someone from the same school', () => {
    it('is who can take each place', () => {
        const f = fit(FREE);
        expect([...f.takers(TEAM, [TEAM[0]])!]).toEqual([12]);
        expect([...f.takers(TEAM, TEAM)!]).toEqual([12, 21, 22]);
        expect(f.fits([gym(12)], TEAM, [TEAM[0]])).toBe(true);
        expect(f.fits([gym(21)], TEAM, [TEAM[0]])).toBe(false);
        expect(f.fits([gym(21), gym(12)], TEAM, [TEAM[0], TEAM[2]])).toBe(true);
        expect(f.fits([gym(21), gym(22)], TEAM, [TEAM[0], TEAM[2]])).toBe(false);
    });
    it('can be anyone once nobody from there is left, not counting anyone out for the season', () => {
        const f = fit([gym(12, 'long_term'), gym(21), gym(30)]);
        expect(f.takers(TEAM, [TEAM[0]])).toBeNull();
        expect(f.fits([gym(30)], TEAM, [TEAM[0]])).toBe(true);
        expect(f.fits([gym(30)], TEAM, [TEAM[2]])).toBe(false);
        // The last one from a school, together with someone else.
        expect(fit(FREE).fits([gym(12), gym(30)], TEAM, [TEAM[0], TEAM[1]])).toBe(true);
    });
    it('counts for an open spot someone left, but not for one that never had anyone', () => {
        const left = fit(FREE, { size: 4, spots: [{ team: 1, school: 3, gymnast: 32 }, { team: 2, school: 1, gymnast: 13 }] });
        expect([...left.takers(TEAM, [])!]).toEqual([30, 31]);
        expect(left.fits([gym(30)], TEAM, [])).toBe(true);
        expect(left.fits([gym(21)], TEAM, [])).toBe(false);
        expect(left.fits([gym(30)], TEAM, [TEAM[0]])).toBe(false);
        expect(left.fits([gym(30), gym(12)], TEAM, [TEAM[0]])).toBe(true);
        // Whoever left it doesn't count as left.
        expect(fit([gym(32)], { size: 4, spots: [{ team: 1, school: 3, gymnast: 32 }] }).takers(TEAM, [])).toBeNull();
        expect(fit(FREE, { size: 4 }).takers(TEAM, [])).toBeNull();
        expect(fit(FREE, { size: 4 }).fits([gym(30)], TEAM, [])).toBe(true);
        expect(fit(FREE, { size: 4 }).fits([gym(30)], TEAM, [TEAM[0]])).toBe(false);
    });
});

it('is for school wheels, and only gymnast wheels spin', () => {
    const l = { tradeMode: 'waiver', draftStyle: 'live', draftWheel: 'school', tradeWheel: null, roundThemes: null, aliasMode: null } as any;
    const both = (x: object) => [sameSchool({ ...l, ...x }), spinsForTrades({ ...l, ...x })];
    expect(both({})).toEqual([true, false]);
    expect(both({ draftWheel: 'gymnast' })).toEqual([false, true]);
    expect(both({ draftStyle: 'previously_drafted', draftWheel: null, tradeWheel: 'school' })).toEqual([true, false]);
    for (const x of [{ draftWheel: null }, { roundThemes: [] }, { tradeMode: 'none' }]) expect(both(x)).toEqual([false, false]);
});

it('the bot’s rules say it in the site’s words', () => {
    const league = { id: 1, name: 'Chalk Club', join_code: 'A', draft_style: 'live', draft_wheel: 'school', draft_order: 'snake', roster_size: 15, up_count: 5, count_score: 4, trade_mode: 'waiver', max_teams: 8 };
    const text = JSON.stringify(rulesMessage({ league, host_name: 'Host', seconds: 60, teams: 1, people: [], discord: { pitch: 'Hi', time_commitment: 'Normal', beginners: true, draft_at: null } } as unknown as LeagueState, ''));
    expect(text).toContain(SAME_SCHOOL_RULE);
    expect(text).not.toContain('To add someone, spin');
});
