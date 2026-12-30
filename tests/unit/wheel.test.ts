import { describe, expect, it } from 'vitest';
import { draftReducer, SPIN_EXTRA_MS, type DraftState } from '../../frontend/src/lib/liveDraft';
import { practiceSpin } from '../../frontend/src/lib/wheel';
import { announcement, draftReminder, type LeagueState } from '../../supabase/functions/discord-league/message.ts';

const team = (id: number) => ({ id, name: `Team ${id}`, color1: '#000', color2: '#fff' });
const state = (wheel: 'school' | 'gymnast'): DraftState =>
    ({ phase: 'live', teams: [team(1), team(2)], order: 'snake', random: false, rounds: 3, seconds: 60, wheel, spin: null, picks: [], endsAt: 100_000, pausedMs: null, list: [], autopick: false }) as unknown as DraftState;
const gym = (id: number, school: number) => ({ id, firstName: 'G', lastName: String(id), team: { id: school, shortName: `S${school}` } }) as any;
const spin = (n: number, gymnastId: number | null) => ({ type: 'spin' as const, spin: { n, teamId: 1, schoolId: 5, gymnastId, options: [5], at: 0 } as any, auto: false, at: 40_000 });

describe('a spin', () => {
    it('for a school leaves the pick to you, with a little more time', () => {
        const s = draftReducer(state('school'), spin(0, null));
        expect(s.picks).toEqual([]);
        expect(s.endsAt).toBe(100_000 + SPIN_EXTRA_MS);
    });
    it('for a gymnast is the pick, and the next player gets the extra time', () => {
        const s = draftReducer(state('gymnast'), spin(0, 9));
        expect(s.picks.map((p) => p.gymnastId)).toEqual([9]);
        expect(s.endsAt).toBe(40_000 + 60_000 + SPIN_EXTRA_MS);
    });
    it('happens once a turn, on that turn, and not while paused', () => {
        const once = draftReducer(state('school'), spin(0, null));
        expect(draftReducer(once, { ...spin(0, null), spin: { ...spin(0, null).spin, schoolId: 6 } })).toBe(once);
        expect(draftReducer(state('school'), spin(1, null)).spin).toBeNull();
        const paused = draftReducer(state('school'), { type: 'pause', at: 50_000 });
        expect(draftReducer(paused, spin(0, null))).toBe(paused);
    });
    it('in practice only lands on who is left', () => {
        for (let i = 0; i < 50; i++) {
            const s = practiceSpin('gymnast', 0, 1, [gym(1, 5), gym(2, 6)])!;
            expect([[1, 5], [2, 6]]).toContainEqual([s.gymnastId, s.schoolId]);
            expect(practiceSpin('school', 0, 1, [gym(1, 5)])).toMatchObject({ schoolId: 5, gymnastId: null });
        }
        expect(practiceSpin('school', 0, 1, [])).toBeNull();
    });
});

describe('the bot’s message before a wheelie draft', () => {
    const say = (r: object) => JSON.stringify(draftReminder({ league_id: 1, league_name: 'Spin Club', channel_id: '1', draft_at: '2026-12-29T18:00:00Z', people: [], sent_before: 0, ...r } as any, 'https://site.test/', null));
    it('explains the wheel, and asks for a draft list only when it helps', () => {
        expect(say({ draft_style: 'live', wheel: 'school' })).toContain('live wheelie draft is set for');
        expect(say({ draft_style: 'live', wheel: 'school' })).toContain('Go to your draft list');
        expect(say({ draft_style: 'slow', wheel: 'gymnast' })).toContain('slow wheelie draft starts');
        expect(say({ draft_style: 'slow', wheel: 'gymnast' })).not.toContain('draft list');
        expect(say({ draft_style: 'live' })).not.toContain('wheel');
    });
});

it('the Discord post of a wheelie draft fits with everything on and lots of schools', () => {
    const schools = Array.from({ length: 84 }, (_, i) => `school:A Long School Name ${i}`).join('+');
    for (const draft_wheel of ['school', 'gymnast'] as const) {
        const state = {
            league: { id: 1, name: 'Test', pool_limit: `freshmen+${schools}+one_per_school+leftovers`, draft_style: 'live', slow_draft: true, draft_wheel, draft_order: 'snake', random_draft_order: true, hard_mode: true, autodraft_start_at: '2027-01-01T17:00:00Z', roster_size: 20, up_count: 6, count_score: 5, trade_mode: 'waiver', format: 'solo', max_teams: 8 },
            slow: { finish_by: '2027-01-07T17:00:00Z', seconds: 5400 }, host_name: 'Host', host_discord_id: null, seconds: 60, teams: 2, people: [], draft_over: false,
            discord: { status: 'open', test: false, pitch: 'Hi', time_commitment: 'low', beginners: true }
        } as unknown as LeagueState;
        const fields = (announcement(state) as any).embeds[0].fields;
        expect(JSON.stringify(fields)).toContain('Slow wheelie draft');
        for (const f of fields) expect(f.value.length).toBeLessThanOrEqual(1024);
    }
});
