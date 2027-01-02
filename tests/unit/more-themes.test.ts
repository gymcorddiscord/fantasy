import { expect, it, vi } from 'vitest';
import type { Gymnast } from '../../frontend/src/lib/api';
import { announcement, type LeagueState } from '../../supabase/functions/discord-league/message';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../../frontend/src/lib/supabase', () => ({ supabase: { rpc } }));
import { categoriesLabel, inPool, joinParts, partsOf, poolLabel } from '../../frontend/src/lib/draftPool';
import { factsFor, KINDS, POOL_KINDS, THEME_KINDS, type ThemeFacts } from '../../frontend/src/lib/kinds';
import { nameIdeas } from '../../frontend/src/lib/leagueIdeas';
import { fillRounds, joinTheme, NAME_MAX, themeName, themeParts, themeTest } from '../../frontend/src/lib/roundThemes';

/** Where she's from, mascots and names (db/migrations/20270514_more_themes.sql). */
const g = (id: number, division = 'Div I') => ({ id, firstName: 'G', lastName: String(id), classYear: id % 2 ? 'SR' : 'JR', injuryStatus: 'healthy', eventAverages: {}, events: {}, team: { id: 1, shortName: 'Utah', conference: 'SEC', division } }) as unknown as Gymnast;
const ALL = Array.from({ length: 10 }, (_, i) => g(i + 1));
const SETS: Record<string, number[]> = { 'home:Texas': [1, 2, 3], 'home:Canada': [4], 'mascot:cat': [3, 4, 5], 'mascot:dog': [6], same_initials: [1, 3], stayed_home: [2] };
const FACTS = Object.fromEntries(KINDS.map((k) => [k.value, new Set(SETS[k.value] ?? [])])) as unknown as ThemeFacts;
const ids = (t: string) => ALL.filter(themeTest(t, FACTS)).map((x) => x.id);

it('a theme takes any of its states and any of its mascots, and both when it has both', () => {
    expect(ids('home:Texas+home:Canada')).toEqual([1, 2, 3, 4]);
    expect(ids('mascot:cat+mascot:dog')).toEqual([3, 4, 5, 6]);
    expect(ids('home:Texas+home:Canada+mascot:cat')).toEqual([3, 4]);
    expect(ids('class:SR+home:Texas+same_initials')).toEqual([1, 3]);
    expect(ALL.filter(themeTest('home:Texas', null))).toEqual([]);
});

it('a draft pool takes anyone who fits one of them', async () => {
    rpc.mockResolvedValue({ data: { transfers: [], abroad: [], elite: [], ...SETS }, error: null });
    const limit = 'any:home:Texas,mascot:cat';
    await factsFor([limit]);
    // Everything the site asks for is something the database knows, and it takes 30 at a time.
    expect(rpc.mock.calls[0][1].p_themes).toHaveLength(15);
    expect(ALL.filter((x) => inPool(x, limit)).map((x) => x.id)).toEqual([1, 2, 3, 4, 5]);
    expect(joinParts(partsOf(limit))).toBe(limit);
});

it('gets names people would say', () => {
    expect(['home:Texas', 'home:Texas+home:California', 'mascot:cat', 'mascot:cat+mascot:dog', 'class:SR+home:Texas', 'conference:SEC+mascot:cat', 'stayed_home', 'same_initials+home:Ohio'].map(themeName)).toEqual([
        'From Texas', 'From Texas or California', 'Cat mascots', 'Cat or dog mascots', 'Seniors from Texas', 'SEC, cat mascots', 'Stayed in-state for college', 'From Ohio, same first and last initial'
    ]);
    const all = KINDS.map((k) => k.value).join('+');
    expect(themeName(all).length).toBeLessThanOrEqual(NAME_MAX);
    expect(new Set(themeParts(joinTheme(themeParts(all))).kinds)).toEqual(new Set(KINDS.map((k) => k.value)));
    // Every type is in one group on the page.
    expect(THEME_KINDS.flatMap((x) => x.kinds)).toHaveLength(KINDS.length);
    expect(POOL_KINDS.flatMap((x) => x.kinds)).toHaveLength(KINDS.length - 1);
    expect(nameIdeas({ way: 'live', limit: 'any:home:Texas,home:California' })[0]).toBe('Texas + California Draft');
});

it('the site and the bot say a draft pool the same way', () => {
    const post = (pool_limit: string) =>
        /\*\*Draft pool:\*\* (.*?)(\\n|")/.exec(
            JSON.stringify(
                announcement({
                    league: { id: 1, name: 'Test', pool_limit, draft_style: 'live', draft_order: 'snake', random_draft_order: true, hard_mode: false, autodraft_start_at: '2027-01-01T17:00:00Z', roster_size: 20, up_count: 6, count_score: 5, trade_mode: 'waiver', format: 'solo', max_teams: 8 },
                    host_name: 'Host', host_discord_id: null, seconds: 60, teams: 2, people: [], draft_over: false,
                    discord: { status: 'open', test: false, pitch: 'Hi', time_commitment: 'low', beginners: true }
                } as unknown as LeagueState)
            )
        )?.[1];
    const say = {
        'any:home:California,home:Texas': 'Gymnasts from California or Texas only',
        'any:home:Texas+division:I+division:II': 'Division I and Division II gymnasts from Texas only',
        'any:freshmen,mascot:cat,mascot:dog': 'Freshmen and gymnasts from schools with cat or dog mascots only',
        'any:stayed_home,same_initials': 'Gymnasts who stayed in-state for college and gymnasts with the same first and last initial only',
        'any:abroad,home:Texas+conference:SEC': 'Only SEC gymnasts who are international or from Texas',
        'any:freshmen,mascot:cat,stayed_home+conference:SEC': 'Only SEC gymnasts who are freshmen, or stayed in-state for college, or compete for a school with a cat mascot'
    };
    for (const [limit, words] of Object.entries(say)) {
        expect(poolLabel(limit)).toBe(words);
        expect(post(limit)).toBe(`${words}.`);
    }
    expect(categoriesLabel([], ['home:Texas', 'mascot:cat'])).toBe('From Texas, Cat mascots');
});

it('fills empty rounds with the new themes too, and with Division II or III only when they’re in the pool', () => {
    const many = Array.from({ length: 200 }, (_, i) => g(i + 1, i < 120 ? 'Div I' : 'Div III'));
    const facts = { ...FACTS, 'home:Texas': new Set(many.slice(0, 40).map((x) => x.id)) } as ThemeFacts;
    const fill = (pool: Gymnast[]) => fillRounds(Array.from({ length: 20 }, () => ({})), pool, facts, 4).flatMap((r) => r.t ?? []);
    expect(fill(many)).toEqual(expect.arrayContaining(['home:Texas', 'division:III']));
    expect(fill(many)).not.toContain('division:I');
    expect(fill(many.slice(0, 120)).filter((t) => t.startsWith('division:'))).toEqual([]);
});
