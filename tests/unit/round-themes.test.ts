import { describe, expect, it } from 'vitest';
import { checkRounds, countTheme, fillRounds, guideWheel, joinTheme, KINDS, listless, NAME_MAX, openTo, planRounds, ROUNDS_RULE, savedRounds, themeAt, themeName, themeParts, themeTest, tradeFit, unspun, wheelAt, type Round, type ThemeFacts } from '../../frontend/src/lib/roundThemes';
import { pairings } from '../../frontend/src/lib/tradeList';
import { announcement, ROUNDS_RULE as BOT_ROUNDS_RULE, turnMessage, type LeagueState, type TurnState } from '../../supabase/functions/discord-league/message.ts';

const CLASSES = ['FR', 'SO', 'JR', 'SR'];
const CONFERENCES = ['SEC', 'Big Ten'];
/** Gymnast n: class by n % 4, SEC when odd, at school n % 10, and on as many events as her class year. */
const gym = (id: number, more: object = {}) =>
    ({ id, firstName: 'G', lastName: String(id), classYear: CLASSES[id % 4], injuryStatus: 'healthy', team: { id: id % 10, slug: `s${id % 10}`, shortName: `S${id % 10}`, name: `School ${id % 10}`, division: 'I', conference: CONFERENCES[(id + 1) % 2] }, eventAverages: { vault: 9.8, bars: id % 4 > 0 ? 9.8 : null, beam: id % 4 > 1 ? 9.8 : null, floor: id % 4 > 2 ? 9.8 : null }, ...more }) as any;
const POOL = Array.from({ length: 80 }, (_, i) => gym(i + 1));
const FACTS: ThemeFacts = { transfers: new Set([1, 2, 3]), abroad: new Set([4]), elite: new Set() };
const ids = (theme: string) => POOL.filter(themeTest(theme, FACTS)).map((g) => g.id);

describe('a theme', () => {
    it('is any of the schools, any of the classes, and everything else at once', () => {
        expect(ids('conference:SEC+class:SR')).toEqual(POOL.filter((g) => g.id % 4 === 3).map((g) => g.id));
        expect(ids('class:SR+class:JR')).toHaveLength(40);
        expect(ids('transfers+class:SR')).toEqual([3]);
        expect(ids('events:4')).toEqual(ids('class:SR'));
        expect(ids('only:5,9+conference:SEC')).toEqual([5, 9]);
        expect(themeTest('injured', FACTS)(gym(1, { injuryStatus: 'day_to_day' }))).toBe(true);
        expect(ids('injured')).toEqual([]);
    });
    it('gets a name people would say', () => {
        expect(themeName('conference:SEC+class:SR')).toBe('SEC seniors');
        expect(themeName('class:SR+transfers')).toBe('Senior transfers');
        expect(themeName('freshmen+injured')).toBe('Injured freshmen');
        expect(themeName('conference:Big Ten')).toBe('Big Ten');
        expect(themeName('conference:SEC+injured')).toBe('Injured SEC gymnasts');
        expect(themeName('only:1,2')).toBe('Host’s picks');
        expect(themeName('events:1')).toBe('1-eventers');
        expect(themeName('abroad+elite')).toBe('International former elites');
        expect(themeName(undefined)).toBe('Anyone');
        for (const k of KINDS) expect(themeName(k.value).length).toBeLessThanOrEqual(NAME_MAX);
        expect(themeName(Array.from({ length: 30 }, (_, i) => `school:A Long Name ${i}`).join('+')).length).toBeLessThanOrEqual(NAME_MAX);
    });
    it('comes back the same after taking it apart', () => {
        const t = 'conference:SEC+school:S1+freshmen+injured+only:1,2';
        expect(joinTheme(themeParts(t))).toBe(t);
        expect(joinTheme(themeParts(''))).toBeUndefined();
    });
});

describe('setting it up', () => {
    it('fills only the empty rounds, each with its own theme and enough gymnasts', () => {
        const rounds: Round[] = [{ t: 'class:SR', n: 'Seniors' }, {}, { w: 'gymnast' }, {}];
        const full = fillRounds(rounds, POOL, FACTS, 4);
        expect(full[0]).toEqual(rounds[0]);
        expect(full[2].w).toBe('gymnast');
        expect(new Set(full.map((r) => r.t)).size).toBe(4);
        for (const r of full) expect(countTheme(r.t, POOL, FACTS).gymnasts).toBeGreaterThanOrEqual(12);
    });
    it('says when nobody fits, or when rounds with the same theme use everyone up', () => {
        const [none, few, plenty, any] = checkRounds([{ t: 'elite' }, { t: 'transfers' }, { t: 'class:SR' }, {}], POOL, FACTS, 4);
        expect([none.nobody, few.few, plenty.few, any.nobody]).toEqual([true, true, false, false]);
        expect(checkRounds([{ t: 'transfers' }, { t: 'class:SR' }], POOL, null, 4).map((c) => c.waiting)).toEqual([true, false]);
    });
    it('saves a row for every round, and nothing when no round has a theme', () => {
        expect(savedRounds([{ t: 'class:SR', w: 'gymnast' }], 3, null)).toEqual([{ t: 'class:SR', n: 'Seniors' }, {}, {}]);
        expect(savedRounds([{ t: 'class:SR', w: 'gymnast' }], 2, 'school')).toEqual([{ t: 'class:SR', n: 'Seniors', w: 'gymnast' }, {}]);
        expect(savedRounds([{ w: 'gymnast' }], 3, 'school')).toBeNull();
    });
});

describe('during the draft', () => {
    const themes: Round[] = [{ t: 'class:SR', n: 'Seniors' }, { t: 'freshmen', n: 'Freshmen', w: 'gymnast' }, {}];
    const s = (extra: object = {}) => ({ teams: [{}, {}], themes, themesSpun: false, themeOrder: null, wheel: null, phase: 'live', ...extra }) as any;
    it('goes round by round, and each round can have its own wheel', () => {
        expect([0, 1, 2].map((r) => themeAt(s(), r)?.n)).toEqual(['Seniors', 'Freshmen', undefined]);
        expect([0, 1, 2, 3, 4].map((n) => wheelAt(s({ wheel: 'school' }), n))).toEqual(['school', 'school', 'gymnast', 'gymnast', 'school']);
        expect(wheelAt(s(), 2)).toBeNull();
    });
    it('waits for the spin when a wheel picks the theme', () => {
        const spun = s({ themesSpun: true, themeOrder: [1], wheel: 'school' });
        expect(themeAt(spun, 0)?.n).toBe('Freshmen');
        expect([0, 1, 2].map((n) => unspun(spun, n))).toEqual([false, false, true]);
        expect(wheelAt(spun, 2)).toBeNull();
    });
    it('needs no draft list only when every round spins for a gymnast', () => {
        expect(listless(s({ wheel: 'gymnast' }))).toBe(true);
        expect(listless(s({ wheel: 'school' }))).toBe(false);
        expect(guideWheel(s({ wheel: 'school' }))).toEqual({ wheel: 'school', mixed: true });
        expect(guideWheel(s({ wheel: 'gymnast' }))).toEqual({ wheel: 'gymnast', mixed: false });
        expect(guideWheel(s())).toEqual({ wheel: null, mixed: false });
    });
    it('opens up to anyone once nobody who fits is left, not counting anyone out for the season', () => {
        const fits = new Map([['x', new Set([1])]]);
        expect(openTo('x', fits, [gym(1), gym(2)])?.has(1)).toBe(true);
        expect(openTo('x', fits, [gym(2)])).toBeNull();
        expect(openTo('x', fits, [gym(1, { injuryStatus: 'long_term' }), gym(2)])).toBeNull();
        expect(openTo(undefined, fits, [gym(2)])).toBeNull();
    });
});

describe('after the draft', () => {
    const themes: Round[] = [{ t: 'class:SR', n: 'Seniors' }, { t: 'freshmen', n: 'Freshmen' }, {}];
    const team = [gym(3), gym(4), gym(5)];
    const info = { fits: new Map(['class:SR', 'freshmen'].map((t) => [t, new Set(ids(t))])), order: [], rounds: new Map([[3, 1], [4, 2], [5, 3]]) };
    const fit = tradeFit({ themes, spun: false, info, limit: null, free: POOL.filter((g) => g.id > 5) });
    it('a replacement fits the round of whoever she replaces', () => {
        expect(fit.spot(team[0])).toBe('Round 1: Seniors');
        expect(fit.spot(team[2])).toBe('Round 3: Anyone');
        expect(fit.fits([gym(7)], team, [team[0]])).toBe(true);
        expect(fit.fits([gym(8)], team, [team[0]])).toBe(false);
        expect(fit.fits([gym(8)], team, [team[2]])).toBe(true);
        expect(fit.takers(team, [team[0]])?.has(8)).toBe(false);
        expect(fit.takers(team, [team[2]])).toBeNull();
        expect(fit.takers(team, [])?.size).toBe(0);
    });
    it('someone the team replaced in the injury draft isn’t left for it', () => {
        const free = [gym(7), gym(8)];
        const only = (gone?: { has: number[]; ids: number[] }[]) => tradeFit({ themes, spun: false, info: { ...info, gone }, limit: null, free }).fits([gym(8)], team, [team[0]]);
        expect(only()).toBe(false);
        expect(only([{ has: [3, 4], ids: [7] }])).toBe(true);
        expect(only([{ has: [20], ids: [7] }])).toBe(false);
    });
    it('several at once are moved around until they fit', () => {
        // 7 could go in both rounds, 8 only in the last one, and the other way around.
        expect(fit.fits([gym(7), gym(8)], team, [team[0], team[2]])).toBe(true);
        expect(fit.fits([gym(8), gym(9)], team, [team[0], team[2]])).toBe(false);
        expect(planRounds([7, 8], [{ round: 3, who: null }, { round: 1, who: new Set([7]) }])).toEqual([1, 3]);
    });
    it('goes by the order the themes were spun in', () => {
        const spun = tradeFit({ themes, spun: true, info: { ...info, order: [2, 0] }, limit: null, free: POOL });
        expect(team.map(spun.spot)).toEqual(['Round 1: Anyone', 'Round 2: Seniors', 'Round 3: Anyone']);
    });
    it('a trade list leaves out trades that don’t fit', () => {
        const { pairs } = pairings([gym(7), gym(8)], [team[0], team[1]], null, team, new Set(), (add, drop) => fit.fits([add], team, drop ? [drop] : []));
        expect(pairs.map((p) => p.key)).toEqual(['7-3', '8-4']);
    });
});

describe('the bot', () => {
    it('explains theme rounds in the same words as the site', () => {
        for (const k of ['set', 'spun'] as const) expect(BOT_ROUNDS_RULE[k]).toBe(ROUNDS_RULE[k].replaceAll('’', "'"));
    });
    it('says the theme of the round, or that it still has to be spun', () => {
        const turn = { kind: 'turn', n: 9, total: 80, teams: 4, rounds: 20, seconds: 3600, ends_at: '2026-12-28T18:00:00Z', started: false, undone: false, channel_id: '1', test: false, up: { name: 'Ann', discord_id: '901' }, again: false, has_list: true, picks: [] } as unknown as TurnState;
        const say = (t: object) => turnMessage({ ...turn, ...t }, 'https://site.test/', Date.parse('2026-12-28T15:00:00Z')).content as string;
        expect(say({ theme: 'SEC seniors' })).toContain('The theme of round 3 is SEC seniors.');
        expect(say({ spin_theme: true })).toContain('Spin the wheel for the theme here');
        expect(turnMessage({ ...turn, theme: '@everyone' }, 'https://site.test/', 0).allowed_mentions).toEqual({ parse: [], users: ['901'] });
        expect(say({ theme: '**hi** <@1>' })).not.toMatch(/\*\*hi|<@1>/);
        expect(say({})).not.toContain('theme');
    });
    it('fits the post, with the longest names and every other rule on', () => {
        const state = {
            league: { id: 1, name: 'Test', pool_limit: `freshmen+${Array.from({ length: 84 }, (_, i) => `school:A Long School Name ${i}`).join('+')}+one_per_school+leftovers`, round_themes: Array.from({ length: 30 }, (_, i) => ({ t: 'class:SR', n: `${i} ${'x'.repeat(40)}`.slice(0, 40) })), themes_spun: true, draft_style: 'live', slow_draft: true, draft_wheel: 'school', draft_order: 'snake', random_draft_order: true, hard_mode: true, autodraft_start_at: '2027-01-01T17:00:00Z', roster_size: 30, up_count: 6, count_score: 5, trade_mode: 'waiver', format: 'solo', max_teams: 8 },
            slow: { finish_by: '2027-01-07T17:00:00Z', seconds: 5400 }, host_name: 'Host', host_discord_id: null, seconds: 60, teams: 2, people: [], draft_over: false,
            discord: { status: 'open', test: false, pitch: 'Hi', time_commitment: 'low', beginners: true }
        } as unknown as LeagueState;
        const fields = (announcement(state) as any).embeds[0].fields;
        expect(JSON.stringify(fields)).toContain('Theme rounds');
        for (const f of fields) expect(f.value.length).toBeLessThanOrEqual(1024);
    });
});
