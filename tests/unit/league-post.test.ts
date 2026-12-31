import { describe, expect, it } from 'vitest';
import { liveDraftLength } from '../../frontend/src/lib/calendar';
import { lockAt, seasonFor } from '../../frontend/src/lib/season';
import { announcement, DRAFT_DONE, draftSeconds, firstLock, LINEUPS, plain, rulesMessage, type LeagueState } from '../../supabase/functions/discord-league/message';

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
        expect(where(rulesMessage(league(style), ''))).toEqual([style === 'previously_drafted' ? 'The draft is in Google Sheets. Lineups and scores are on Gymcord Fantasy. Chat is in this channel.' : 'Draft, lineups and scores are on Gymcord Fantasy. Chat is in this channel.']);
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
    [1, '1 of 8 joined. 7 spots still available!'],
    [7, '7 of 8 joined. 1 spot still available!'],
    [8, '8 of 8 joined. This league is full.']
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
        expect(where(rulesMessage(s, ''))[0]).toBe('Lineups and scores are on Gymcord Fantasy. Chat is in this channel.');
    });

    it('leaves out the time commitment only when the host never gave one', () => {
        const words = (answered: boolean) => {
            const s = league('live');
            Object.assign(s.discord, { pitch: '', answered });
            return JSON.stringify(announcement(s, '', null));
        };
        expect(words(true)).toContain('Time commitment:');
        expect(words(false)).not.toContain('Time commitment:');
        // People in the league have already joined.
        expect(JSON.stringify(rulesMessage(league('live'), ''))).not.toContain('Time commitment:');
    });
});

it('a league with aliases says so in its post and its rules, and its players rank aliases', () => {
    const s = league('autodraft');
    expect(JSON.stringify(announcement(s, '', null))).not.toContain('liases');
    s.league.alias_mode = 'site';
    for (const text of [JSON.stringify(announcement(s, '', null)), JSON.stringify(rulesMessage(s, ''))]) expect(text).toContain('You draft aliases, and find out which gymnast each one is when the draft ends.');
    expect(JSON.stringify(rulesMessage(s, ''))).toContain('Rank the aliases you want');
});

describe('what the pinned rules say that the post doesn’t', () => {
    const field = (m: ReturnType<typeof rulesMessage> | ReturnType<typeof announcement>, name: string) => m.embeds[0].fields.find((f) => f.name.includes(name))?.value ?? '';
    const pin = (more: Partial<LeagueState['league']> = {}, style: LeagueState['league']['draft_style'] = 'live') => {
        const s = league(style);
        Object.assign(s.league, { created_at: '2026-12-20T12:00:00Z' }, more);
        return rulesMessage(s, '');
    };

    it('when lineups lock, on the same day as the site', () => {
        expect(field(pin(), 'Lineups')).toBe('Lineups lock every Friday at 9 AM ET, starting January 8.\nA team with no lineup 3 weeks in a row is removed.');
        for (const made of ['2026-12-20T12:00:00Z', '2027-01-20T12:00:00Z', '2027-07-01T03:59:00Z', '2027-07-01T04:01:00Z', '2028-01-01T02:00:00Z', '2029-11-05T00:00:00Z']) {
            for (const week of [1, 4]) {
                const lock = lockAt(seasonFor(new Date(made)), week).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'long', day: 'numeric' });
                expect(firstLock(made, week)).toBe(lock);
            }
        }
    });

    it('nobody is removed in Versus and Duel, without trades, or when the host turned it off', () => {
        for (const more of [{ format: 'versus' }, { format: 'duel' }, { trade_mode: 'none' }, { remove_inactive: false }] as const) expect(JSON.stringify(pin(more))).not.toContain('is removed');
        expect(field(pin({ format: 'duel' }), 'Lineups')).toContain('the site puts up your top healthy gymnasts');
    });

    it('who hosts, without pinging them', () => {
        const s = league('live');
        s.host_discord_id = '77';
        expect(rulesMessage(s, '').embeds[0].description).toContain('**League host:** <@77>');
        expect(rulesMessage(s, '').allowed_mentions).toEqual({ parse: [] });
    });

    it('once the draft is over, the limits trades still follow instead of how to draft', () => {
        const done = { autodraft_completed_at: '2026-12-30T12:00:00Z' };
        expect(field(pin(done), 'Draft')).toBe(DRAFT_DONE);
        const limits = pin({ ...done, pool_limit: 'conference:SEC', every_team: ['class:SR'], hard_mode: true, draft_wheel: 'school' });
        expect(field(limits, 'Draft')).toBe(`${DRAFT_DONE} Any gymnast you add during the season has to be from the draft pool.\n**Draft pool:** SEC only.\n**Every team has:** a senior.`);
        expect(limits.embeds[0].fields.some((f) => f.name.includes('Wheel'))).toBe(false);
        expect(field(pin({ ...done, pool_limit: 'conference:SEC', trade_mode: 'none' }), 'Draft')).toBe(DRAFT_DONE);
    });

    it('partner swaps only in Duel leagues that have them', () => {
        expect(field(pin({ format: 'duel' }), 'Trades')).toContain('Partners can also swap');
        for (const more of [{ format: 'versus' }, { format: 'duel', partner_swaps: false }, { format: 'duel', trade_mode: 'none' }] as const) expect(field(pin(more), 'Trades')).not.toContain('Partners can also swap');
    });

    it('always has the part the bot looks for, so it never writes the same rules again and again', () => {
        const long = 'x'.repeat(600);
        for (const style of ['live', 'autodraft', 'previously_drafted'] as const) {
            for (const trade_mode of ['waiver', 'manual', 'none'] as const) {
                for (const autodraft_completed_at of [null, '2026-12-30T12:00:00Z']) {
                    const m = pin({ trade_mode, autodraft_completed_at, format: 'duel', draft_wheel: 'gymnast', trade_wheel: 'gymnast', every_team: ['class:SR'], alias_mode: 'site', manual_injury_trades: true, any_reason_swaps: true, waiver_start_week: 3, other_trade_rules: long, pool_limit: Array.from({ length: 80 }, (_, i) => `school:A rather long school name ${i}`).join('+') }, style);
                    expect(JSON.stringify(m)).toContain(LINEUPS);
                    if (autodraft_completed_at && style !== 'previously_drafted') expect(JSON.stringify(m)).toContain(DRAFT_DONE);
                    for (const f of m.embeds[0].fields) expect(f.value.length).toBeLessThanOrEqual(1024);
                    for (const f of m.embeds[0].fields) expect(f.value).not.toBe('');
                }
            }
        }
    });
});

it('the post gives a live draft as long as the site’s calendar does', () => {
    for (const [teams, rounds, seconds] of [[1, 5, 30], [8, 15, 60], [12, 20, 90], [40, 20, 120]]) expect(draftSeconds(teams, rounds, seconds) * 1000).toBe(liveDraftLength(teams, rounds, seconds));
    expect(announcement(league('live'), '', null).embeds[0].fields.find((f) => f.name.includes('Draft'))?.value).toContain('The draft usually takes less than 1 hour.');
});

it('cuts long host text between characters, never inside an emoji', () => {
    expect(plain(`${'a'.repeat(499)}😀`)).toBe('a'.repeat(499));
    expect(plain(`${'a'.repeat(499)}*b`)).toBe('a'.repeat(499));
    expect(plain(`${'a'.repeat(498)}*b`)).toBe(`${'a'.repeat(498)}\\*`);
});
