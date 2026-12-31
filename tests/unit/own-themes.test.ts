import { describe, expect, it } from 'vitest';
import { draftReducer, totalPicks, type DraftState } from '../../frontend/src/lib/liveDraft';
import { ROUNDS_RULE, rowsLeft, unspun } from '../../frontend/src/lib/roundThemes';
import { draftReminder, ROUNDS_RULE as BOT_RULE, turnMessage, type TurnState } from '../../supabase/functions/discord-league/message.ts';

/** Every player spins for their own theme on every turn. */
const start = (order: 'snake' | 'fixed' | 'rotating'): DraftState => ({
    v: 1, phase: 'lobby', teams: [1, 2, 3].map((id) => ({ id, name: `T${id}`, color1: null, color2: null })), order, rounds: 4, seconds: 60,
    themes: [{ t: 'class:SR', n: 'Seniors' }, { t: 'class:JR', n: 'Juniors' }, {}, { t: 'freshmen', n: 'Freshmen' }], themesOwn: true, themeOrder: [], picks: [], endsAt: null, pausedMs: null, list: [], autopick: false
});

describe('a practice draft', () => {
    it.each(['snake', 'fixed', 'rotating'] as const)('gives every team each theme once in a %s draft, and nobody spins for the last one', (order) => {
        let s = draftReducer(start(order), { type: 'start', at: 0 });
        let spins = 0;
        for (let n = 0; n < totalPicks(s); n++) {
            if (unspun(s, n)) {
                const left = rowsLeft(s, n);
                expect(left.length).toBeGreaterThan(1);
                // A row this team has had already isn't on its wheel.
                const had = [0, 1, 2, 3].find((r) => !left.includes(r));
                if (had !== undefined) expect(draftReducer(s, { type: 'theme', row: had, at: 0 })).toBe(s);
                s = draftReducer(s, { type: 'theme', row: left[n % left.length], at: 0 });
                expect(s.themeSpin).toMatchObject({ n, options: left });
                spins++;
            }
            s = draftReducer(s, { type: 'pick', n, gymnastId: n + 1, auto: false, at: 0 });
        }
        expect(s.phase).toBe('done');
        expect(spins).toBe(9);
        for (const t of [1, 2, 3]) expect(s.picks.flatMap((p, i) => (p.teamId === t ? s.themeOrder![i] : [])).sort()).toEqual([0, 1, 2, 3]);
    });
    it('keeps the theme when a pick is undone', () => {
        let s = draftReducer(start('snake'), { type: 'start', at: 0 });
        s = draftReducer(draftReducer(s, { type: 'theme', row: 3, at: 0 }), { type: 'pick', n: 0, gymnastId: 1, auto: false, at: 0 });
        s = draftReducer(s, { type: 'undo' });
        expect(unspun(s, 0)).toBe(false);
        expect(s.themeOrder).toEqual([3]);
    });
});

describe('the bot', () => {
    const [ana, bo] = [{ name: 'Ana', discord_id: '1' }, { name: 'Bo', discord_id: '2' }];
    const pick = (x: object) => ({ n: 0, by: ana, gymnast: 'Ada Archer', timed_out: false, auto: false, away: false, from_list: true, theme: 'Seniors', wheel: null, spun: null, ...x });
    const turn: TurnState = { kind: 'turn', own_themes: true, spin_theme: true, theme: null, n: 1, total: 8, teams: 2, rounds: 4, seconds: 3600, ends_at: '2026-12-28T16:00:00Z', started: false, undone: false, channel_id: '9', test: true, up: bo, again: false, has_list: true, picks: [pick({})] };
    const say = (x: Partial<TurnState>) => turnMessage({ ...turn, ...x }, 'https://site.test/', Date.parse('2026-12-28T15:00:00Z')).content;
    it('says who spun what with every pick', () => {
        expect(say({})).toMatch(/^<@1> spun Seniors and picked Ada Archer\. <@2>, you're up next\. Spin the wheel here: .* You have until/);
        expect(say({ picks: [pick({ timed_out: true })] })).toContain('ran out of time. The wheel landed on Seniors, and the site picked Ada Archer from their draft list.');
        expect(say({ n: 2, picks: [pick({}), pick({ gymnast: 'Bea Bell', theme: 'Anyone' })] })).toContain('<@1> spun Seniors and picked Ada Archer.\n<@1> spun Anyone and picked Bea Bell.');
    });
    it('says it when there’s nothing left to spin, or they have already', () => {
        expect(say({ n: 7, spin_theme: false, theme: 'Juniors', picks: [pick({ n: 6 })] })).toMatch(/had Seniors left and picked Ada Archer.*Choose your gymnast here: .* Your last theme is Juniors\./);
        expect(say({ undone: true, spin_theme: false, theme: 'Juniors', picks: [] })).toMatch(/Choose your gymnast here: .* You spun Juniors\./);
    });
    it('explains it like the site does', () => {
        expect(BOT_RULE.own).toBe(ROUNDS_RULE.own);
        const r = draftReminder({ league_id: 1, league_name: 'X', draft_style: 'slow', wheel: null, themes_own: true, test: true, channel_id: '1', guild_id: '1', draft_at: '2026-12-28T16:00:00Z', old_message_id: null, sent_before: 0, people: [] }, 'https://site.test/', null);
        expect(r.content).toContain(`slow wheelie draft starts`);
        expect(r.content).toContain(ROUNDS_RULE.own);
    });
});
