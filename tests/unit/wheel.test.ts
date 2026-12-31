import { describe, expect, it } from 'vitest';
import { draftReducer, SPIN_EXTRA_MS, type DraftState } from '../../frontend/src/lib/liveDraft';
import { checkPool, forWheel, inPool, poolWords } from '../../frontend/src/lib/draftPool';
import { practiceSpin, sitsOut } from '../../frontend/src/lib/wheel';
import { announcement, draftReminder, type LeagueState } from '../../supabase/functions/discord-league/message.ts';

const team = (id: number) => ({ id, name: `Team ${id}`, color1: '#000', color2: '#fff' });
const state = (wheel: 'school' | 'gymnast'): DraftState =>
    ({ phase: 'live', teams: [team(1), team(2)], order: 'snake', random: false, rounds: 3, seconds: 60, wheel, spin: null, picks: [], endsAt: 100_000, pausedMs: null, list: [], autopick: false }) as unknown as DraftState;
const NO_SCORES = { vault: null, bars: null, beam: null, floor: null };
const gym = (id: number, school: number, more = {}) => ({ id, firstName: 'G', lastName: String(id), classYear: 'JR', injuryStatus: 'healthy', eventAverages: { ...NO_SCORES, beam: 9.8 }, events: {}, team: { id: school, shortName: `S${school}` }, ...more }) as any;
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
            const s = practiceSpin('gymnast', 0, 1, [gym(1, 5), gym(2, 6)], true)!;
            expect([[1, 5], [2, 6]]).toContainEqual([s.gymnastId, s.schoolId]);
            expect(practiceSpin('school', 0, 1, [gym(1, 5)], true)).toMatchObject({ schoolId: 5, gymnastId: null });
        }
        expect(practiceSpin('school', 0, 1, [], true)).toBeNull();
    });
});

describe('who sits out', () => {
    const hurt = gym(1, 5, { injuryStatus: 'short_term' });
    const idle = gym(2, 5, { eventAverages: NO_SCORES });
    it('is anyone injured, and anyone but a freshman without a score from last season', () => {
        expect([hurt, gym(1, 5, { injuryStatus: 'long_term' }), idle, gym(3, 5, { classYear: 'R-SO', eventAverages: NO_SCORES }), gym(4, 5, { classYear: 'FR', injuryStatus: 'short_term' })].map(sitsOut)).toEqual([true, true, true, true, true]);
        expect([gym(1, 5), gym(1, 5, { injuryStatus: null }), gym(5, 5, { classYear: 'FR', eventAverages: NO_SCORES }), gym(6, 5, { classYear: 'R-FR', eventAverages: NO_SCORES })].map(sitsOut)).toEqual([false, false, false, false]);
    });
    it('never comes up in practice while someone else is left', () => {
        for (let i = 0; i < 30; i++) {
            expect(practiceSpin('gymnast', 0, 1, [hurt, idle, gym(9, 6)], true)!.gymnastId).toBe(9);
            expect(practiceSpin('school', 0, 1, [hurt, idle, gym(9, 6)], true)!.options).toEqual([6]);
        }
        expect(practiceSpin('gymnast', 0, 1, [hurt], true)!.gymnastId).toBe(1);
        // The host lets them in: only anyone out for the season stays off.
        expect(practiceSpin('gymnast', 0, 1, [hurt, idle, gym(1, 5, { injuryStatus: 'long_term' })], false)!.choices).toBe(2);
    });
    it('isn’t in the pool of a league with a wheel, which says so', () => {
        expect(forWheel('freshmen', false)).toBe('freshmen');
        expect(forWheel(null, false)).toBeNull();
        expect(forWheel(forWheel(null, true), 'school')).toBe('ready');
        expect([hurt, idle, gym(9, 6)].map((g) => inPool(g, forWheel(null, true)))).toEqual([false, false, true]);
        expect(poolWords(forWheel(null, true))).toBe('everyone except injured gymnasts and anyone who sat out 2026');
        expect(poolWords(forWheel('conference:SEC', true))).toBe('SEC only, minus injured gymnasts and anyone who sat out 2026');
        expect(poolWords(forWheel('freshmen', true))).toBe('freshmen only, minus injured gymnasts');
    });
    it('makes a small pool smaller', () => {
        const pool = [hurt, idle, ...Array.from({ length: 9 }, (_, i) => gym(10 + i, 5))];
        const league = { rosterSize: 5, countScore: 1, teams: 2 };
        expect(checkPool('school:S5', pool, league).ok).toBe(true);
        expect(checkPool(forWheel('school:S5', true), pool, league)).toMatchObject({ ok: false, text: 'There are only 9 S5 gymnasts left without injured gymnasts and anyone who sat out 2026, and 2 teams of 5 need 10.' });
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
        expect(JSON.stringify(fields)).toContain('Teams take turns on Gymcord Fantasy over several days');
        for (const f of fields) expect(f.value.length).toBeLessThanOrEqual(1024);
    }
});
