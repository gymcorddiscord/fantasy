import { describe, expect, it } from 'vitest';
import { announcement, rulesMessage, type LeagueState } from '../../supabase/functions/discord-league/message';

const league = (draft_style: LeagueState['league']['draft_style']) =>
    ({
        league: { id: 1, name: 'Chalk Club', join_code: 'A', draft_style, draft_order: 'snake', roster_size: 15, up_count: 5, count_score: 4, trade_mode: 'waiver', max_teams: 8 },
        host_name: 'Host',
        seconds: 60,
        teams: 1,
        people: [],
        discord: { pitch: 'Hi', time_commitment: 'Normal', beginners: true, draft_at: null }
    }) as unknown as LeagueState;

const where = (m: ReturnType<typeof announcement> | ReturnType<typeof rulesMessage>) => m.embeds[0].fields[0].value.split('\n');
const LEAGUE = '**League:** Gymcord Fantasy, for lineups, scores and standings';

describe('where a league’s Discord post and pinned rules say everything happens', () => {
    it.each([
        ['live', 'Gymcord Fantasy'],
        ['autodraft', 'Gymcord Fantasy'],
        ['previously_drafted', 'Google Sheets, not Gymcord Fantasy']
    ] as const)('%s: the draft is on %s', (style, draft) => {
        expect(where(announcement(league(style), '', null))).toEqual([`**Draft:** ${draft}`, '**Chat:** Discord. The host will tell you where when you join.', LEAGUE]);
        expect(where(rulesMessage(league(style), ''))).toEqual([`**Draft:** ${draft}`, '**Chat:** Discord, in this channel', LEAGUE]);
    });

    it('names the private channel when there is one', () => {
        const s = league('live');
        s.discord.channel_id = '1';
        expect(where(announcement(s, '', null))[1]).toBe("**Chat:** Discord, in the league's private channel");
    });
});

it.each([
    ['autodraft', false, 'Autodraft'],
    ['live', false, 'Live draft'],
    ['live', true, 'Slow draft'],
    ['previously_drafted', false, 'Google Sheet draft']
] as const)('the title of a post starts with how the league drafts: %s, slow %s', (style, slow_draft, tag) => {
    const s = league(style);
    s.league.slow_draft = slow_draft;
    expect(announcement(s, '', null).embeds[0].title).toBe(`[${tag}] Chalk Club`);
    // Only in the post: the league and its private channel keep their own name.
    const rules = rulesMessage(s, '');
    expect(rules.embeds[0].title).toBe('Chalk Club');
    expect(rules.content).not.toContain('[');
});

it.each([
    [1, '7 spots still available! (8 spots total)'],
    [7, '1 spot still available! (8 spots total)'],
    [8, 'This league is full. (8 spots total)']
])('with %i of 8 teams, a league’s Discord post says “%s”', (teams, words) => {
    expect(announcement({ ...league('live'), teams }, '', null).embeds[0].fields.at(-1)?.value).toBe(words);
});

describe('what the host said when they created the league', () => {
    const open = (m: ReturnType<typeof rulesMessage>) => m.components[0].components.map((b) => b.label);
    it('puts the Google Sheet in the pinned rules, never in the post', () => {
        const s = league('previously_drafted');
        s.discord.draft_link = 'https://docs.google.com/spreadsheets/d/abc';
        expect(open(rulesMessage(s, 'x'))).toEqual(['Open your league', 'Open the Google Sheet']);
        expect(JSON.stringify(announcement(s, '', null))).not.toContain('docs.google.com');
        expect(open(rulesMessage(league('live'), 'x'))).toEqual(['Open your league']);
    });

    it('says a draft is already done', () => {
        const s = league('previously_drafted');
        s.discord.already_drafted = true;
        expect(where(rulesMessage(s, ''))[0]).toBe('**Draft:** Already done');
    });

    it('leaves out the time commitment only when the host never gave one', () => {
        const words = (answered: boolean) => {
            const s = league('live');
            Object.assign(s.discord, { pitch: '', answered });
            return JSON.stringify(rulesMessage(s, ''));
        };
        expect(words(true)).toContain('Time commitment:');
        expect(words(false)).not.toContain('Time commitment:');
    });
});

it('a league with aliases says so in its post and its rules, and its players rank aliases', () => {
    const s = league('autodraft');
    expect(JSON.stringify(announcement(s, '', null))).not.toContain('liases');
    s.league.alias_mode = 'site';
    for (const text of [JSON.stringify(announcement(s, '', null)), JSON.stringify(rulesMessage(s, ''))]) expect(text).toContain('You draft aliases, and find out which gymnast each one is when the draft ends.');
    expect(JSON.stringify(rulesMessage(s, ''))).toContain('Rank the aliases you want');
});
