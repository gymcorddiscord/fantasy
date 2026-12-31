import { expect, it } from 'vitest';
import { poolLabel } from '../../frontend/src/lib/draftPool';
import { announcement, type LeagueState } from '../../supabase/functions/discord-league/message';

const post = (pool_limit: string | null) =>
    JSON.stringify(
        announcement({
            league: { id: 1, name: 'Test', pool_limit, draft_style: 'live', draft_order: 'snake', random_draft_order: true, hard_mode: false, autodraft_start_at: '2027-01-01T17:00:00Z', roster_size: 20, up_count: 6, count_score: 5, trade_mode: 'waiver', format: 'solo', max_teams: 8 },
            host_name: 'Host',
            host_discord_id: null,
            seconds: 60,
            teams: 2,
            people: [],
            draft_over: false,
            discord: { status: 'open', test: false, pitch: 'Hi', time_commitment: 'low', beginners: true }
        } as unknown as LeagueState)
    );
const line = (limit: string | null) => /\*\*Draft pool:\*\* (.*?)(\\n|")/.exec(post(limit))?.[1] ?? null;

it('the Discord post says every kind of draft limit', () => {
    expect([null, 'freshmen', 'conference:SEC', 'one_per_school', 'freshmen+division:I+conference:Big Ten+one_per_school', 'only:12,34,56+one_per_school', 'conference:SEC+leftovers'].map(line)).toEqual([
        null,
        'Freshmen only.',
        'SEC only.',
        'One gymnast per school on each team.',
        'Division I and Big Ten freshmen only. One gymnast per school on each team.',
        "The host's own list of 3 gymnasts. One gymnast per school on each team.",
        "SEC only. Leftover league: players can only draft from gymnasts they don't already have in other Gymcord Fantasy teams."
    ]);
});

it('says every type of gymnast in the pool, like the site does', () => {
    const limits = ['any:class:5TH,transfers', 'any:events:4,elite,abroad', 'any:transfers+conference:SEC', 'any:freshmen,abroad+conference:SEC+school:Utah+leftovers', 'any:freshmen,transfers+division:I+conference:ACC+school:Utah+school:LSU+one_per_school'];
    expect(limits.map(line)).toEqual([
        '5th years and transfers only.',
        'All-arounders, former elites and international gymnasts only.',
        'SEC transfers only.',
        "Only SEC or Utah gymnasts who are freshmen or international. Leftover league: players can only draft from gymnasts they don't already have in other Gymcord Fantasy teams.",
        'Only gymnasts from Division I, ACC, Utah and LSU who are freshmen or transfers. One gymnast per school on each team.'
    ]);
    for (const limit of limits.slice(0, 3)) expect(line(limit)).toBe(`${poolLabel(limit)}.`);
    expect(line('any:freshmen,transfers+conference:SEC')).toBe(`${poolLabel('any:freshmen,transfers+conference:SEC')}.`);
});

it('names the schools a host picked, and stays under what Discord allows', () => {
    expect(line('freshmen+conference:SEC+school:Utah')).toBe('SEC and Utah freshmen only.');
    const all = Array.from({ length: 84 }, (_, i) => `school:A Long School Name ${i}`).join('+');
    expect(line(all)).toMatch(/A Long School Name 19 and 64 other schools only\.$/);
    for (const f of JSON.parse(post(`${all}+one_per_school`)).embeds[0].fields) expect(f.value.length).toBeLessThanOrEqual(1024);
    // Even with names nobody could shorten.
    const long = Array.from({ length: 30 }, (_, i) => `conference:A Very Long Conference Name ${i}`).join('+');
    for (const f of JSON.parse(post(long)).embeds[0].fields) expect(f.value.length).toBeLessThanOrEqual(1024);
});
