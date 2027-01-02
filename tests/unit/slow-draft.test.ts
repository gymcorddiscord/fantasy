import { describe, expect, it } from 'vitest';
import { POLL, pollWait } from '../../frontend/src/lib/draftPolling';
import { slowDraftFinish, slowDraftStart, slowSeconds, SHORTEST_TURN, turnEnds, turnLeft, turnLength } from '../../frontend/src/lib/slowDraft';
import { missedTurn, WHEEL_LEAVES_OUT, WHEEL_RULE } from '../../frontend/src/lib/wheel';
import { missedTurn as botMissedTurn, turnMessage, WHEEL_RULE as BOT_WHEEL_RULE, WHEEL_LEAVES_OUT as BOT_WHEEL_LEAVES_OUT, type TurnState } from '../../supabase/functions/discord-league/message.ts';

const at = (iso: string) => new Date(iso);

describe('time for each pick', () => {
    const start = at('2026-12-28T17:00:00Z');
    const finish = slowDraftFinish(2027);

    it('ends at noon Eastern the day before Week 1 locks', () => {
        expect(finish.toISOString()).toBe('2027-01-07T17:00:00.000Z');
    });

    it('is the time left shared between every pick', () => {
        expect(slowSeconds(start, finish, 8 * 20)).toBe(90 * 60);
        // Ten days, 20 teams of 20: 240 hours for 400 picks.
        expect(slowSeconds(start, finish, 400)).toBe(36 * 60);
    });

    it('is never more than 12 hours, and too many picks shows as too little time', () => {
        expect(slowSeconds(start, finish, 4)).toBe(12 * 3600);
        expect(slowSeconds(start, finish, 100 * 20)).toBeLessThan(SHORTEST_TURN);
        expect(slowSeconds(finish, start, 10)).toBeLessThan(SHORTEST_TURN);
    });

    it('is written out in words', () => {
        expect([60, 2700, 3600, 4800, 7260].map(turnLength)).toEqual(['1 minute', '45 minutes', '1 hour', '1 hour 20 minutes', '2 hours 1 minute']);
        expect([93_909_000, 86_400_000, 21_703_000, 2_700_000, 299_000, 9_000, -5].map(turnLeft)).toEqual(['1d 2h 05m 09s', '1d 0h 00m 00s', '6h 01m 43s', '45m 00s', '4m 59s', '9s', '0s']);
        const noon = new Date(2026, 11, 29, 12).getTime();
        expect(turnEnds(noon, noon - 3600_000)).toBe('12:00 PM');
        expect(turnEnds(noon, noon - 86400_000)).toBe('Tue 12:00 PM');
    });
});

describe('checking for new picks in a slow draft', () => {
    const view = { phase: 'live', teams: [1, 2], order: 'snake', rounds: 5, n: 0, ends_at: 5_000_000, slow: true } as Parameters<typeof pollWait>[0];
    it('is rare, but right on time when a turn ends', () => {
        expect(pollWait(view, 1, false, 0)).toBe(POLL.slow);
        expect(pollWait(view, 1, true, 0)).toBe(POLL.slowHidden);
        expect(pollWait(view, 1, false, 4_990_000)).toBe(11_050);
        expect(pollWait({ ...view!, slow: false }, 1, false, 0)).toBe(POLL.near);
    });
});

it('the bot and the site describe wheels and missed turns in the same words', () => {
    const plain = (text: string) => text.replaceAll('’', "'");
    expect(BOT_WHEEL_LEAVES_OUT).toBe(plain(WHEEL_LEAVES_OUT));
    for (const wheel of ['school', 'gymnast'] as const) expect(BOT_WHEEL_RULE[wheel]).toBe(plain(WHEEL_RULE[wheel]));
    for (const wheel of [null, 'school', 'gymnast'] as const) expect(botMissedTurn(wheel)).toBe(plain(missedTurn(wheel)));
});

describe('what the bot writes', () => {
    const person = (n: number) => ({ name: `Player ${n}`, discord_id: `90${n}` });
    const turn: TurnState = {
        kind: 'turn', n: 9, total: 80, teams: 4, rounds: 20, seconds: 3600, ends_at: '2026-12-28T18:00:00Z', started: false, undone: false, channel_id: '1', test: false,
        up: person(1), again: false, has_list: true, picks: [{ by: person(3), gymnast: 'Ada Archer', timed_out: false, auto: false, away: false, from_list: true }]
    };
    const say = (t: Partial<TurnState> = {}) => turnMessage({ ...turn, ...t }, 'https://site.test/', at('2026-12-28T15:00:00Z').getTime());

    it('says who went, who’s up, where to pick and until when', () => {
        const { content } = say();
        expect(content).toBe(
            "<@903> picked Ada Archer. <@901>, you're up next. Choose your gymnast here: [draft room](<https://site.test/>). You have until <t:1798480800:t>."
        );
    });

    it('says how quickly picks have to go, and mentions nobody', () => {
        const pace = { each: 4440, so_far: 9000, changed: false, own: true };
        const t = { kind: 'pace' as const, n: 11, total: 160, finish_by: '2027-01-07T17:00:00Z', pace };
        expect(say(t)).toEqual({
            content: "Draft check-in: 11 of 160 picks are in. To finish by <t:1799341200:F>, the last 149 picks can take about 1 hour 14 minutes each at most. So far, picks have taken about 2 hours 30 minutes each, so please pick as soon as you can.\nIf the draft isn't done by then, the site makes the rest of the picks from your draft lists.",
            allowed_mentions: { parse: [] }
        });
        expect(say({ ...t, pace: { ...pace, so_far: 600 } }).content).toContain("so you're on track.");
        expect(say({ ...t, seconds: 43200, pace: { ...pace, changed: true } }).content).toMatch(/^The league host changed the time limit to 12 hours per pick\. <@901> has until <t:/);
        expect(say({ ...t, n: 159, pace: { ...pace, so_far: null, each: 40 } }).content).toContain('the last pick can take less than a minute.');
        // The same in whole minutes is on track, and one pick isn't "each".
        expect(say({ ...t, n: 1, pace: { each: 10800, so_far: 10815, changed: false, own: true } }).content).toMatch(/1 of 160 picks is in\. .*The first pick took about 3 hours, so you're on track\./);
        expect(say({ ...t, wheel: 'gymnast' }).content).toMatch(/the site spins for the rest of the picks\.$/);
        expect(say({ ...t, seconds: 600, ends_at: '2026-12-28T18:00:00Z', pace: { ...pace, changed: true } }).content).toContain('The new limit starts with the next pick.');
    });

    it('at the deadline, counts the picks the site made instead of naming them', () => {
        const by = (i: number, auto: boolean) => ({ by: person(i % 4), gymnast: 'Name '.repeat(12), timed_out: auto, auto, away: auto, from_list: true });
        const { content } = say({ kind: 'done', over_deadline: true, picks: [by(1, false), ...Array.from({ length: 90 }, (_, i) => by(i, true))] });
        expect(content).toContain("Time's up, so the site made the last 90 picks, from your draft lists where it could.");
        expect(say({ kind: 'done', over_deadline: true, picks: [by(1, true)] }).content).toContain("so the site made the last pick. The draft is done!");
        expect(say({ kind: 'done', over_deadline: true, picks: [by(1, false)] }).content).toContain("That's the last pick, so the draft is done!");
        expect(content.length).toBeLessThan(600);
    });

    it('gives the date only when it isn’t today', () => {
        expect(say({ ends_at: '2026-12-29T18:00:00Z' }).content).toContain('until <t:1798567200:f>');
    });

    it('tags nobody but the person who’s up', () => {
        for (const kind of ['turn', 'reminder'] as const) expect(say({ kind }).allowed_mentions).toEqual({ parse: [], users: ['901'] });
        expect(say({ kind: 'done' }).allowed_mentions).toEqual({ parse: [] });
        expect(say({ up: { name: '@everyone', discord_id: null } }).allowed_mentions).toEqual({ parse: [], users: [] });
    });

    it('reminds gently, and says when the same person is up again', () => {
        expect(say({ kind: 'reminder' }).content).toBe(
            "Gentle nudge <@901>, it's still your turn. Choose your gymnast here: [draft room](<https://site.test/>). The site will pick from your draft list if you don't pick before <t:1798480800:t>"
        );
        expect(say({ up: person(3) }).content).toContain("<@903>, you're up again.");
    });

    it('says two picks in a row together', () => {
        const [first, second] = [turn.picks[0], { ...turn.picks[0], gymnast: 'Bea Bell' }];
        expect(say({ picks: [first, second] }).content).toBe(
            "<@903> picked Ada Archer and Bea Bell. <@901>, you're up next. Choose your gymnast here: [draft room](<https://site.test/>). You have until <t:1798480800:t>."
        );
        expect(say({ picks: [first, { ...second, timed_out: true }] }).content).toContain('<@903> picked Ada Archer.\n<@903> ran out of time, so we picked Bea Bell from their draft list.\n<@901>');
        expect(say({ picks: [first, { ...second, by: person(4) }] }).content).toContain('<@903> picked Ada Archer.\n<@904> picked Bea Bell.\n<@901>');
    });

    it('a pick made before the first message isn’t lost', () => {
        expect(say({ started: true, picks: [] }).content).toContain("The slow draft is starting on Gymcord Fantasy! <@901>, you're up first.");
        expect(say({ started: true }).content).toContain("The slow draft is starting on Gymcord Fantasy!\n<@903> picked Ada Archer. <@901>, you're up next.");
    });

    describe('in a wheelie draft', () => {
        const [first, second] = [{ ...turn.picks[0], spun: 'UCLA' }, { ...turn.picks[0], gymnast: 'Bea Bell', spun: 'LSU' }];
        const school = (...picks: TurnState['picks']) => say({ wheel: 'school', picks }).content;
        const gymnast = (...picks: TurnState['picks']) => say({ wheel: 'gymnast', picks }).content;

        it('puts the spin and the pick in one message', () => {
            expect(school(first)).toBe("<@903> spun UCLA and picked Ada Archer. <@901>, you're up next. Spin the wheel here: [draft room](<https://site.test/>). You have until <t:1798480800:t>.");
            expect(school(first, second)).toContain('<@903> spun UCLA and picked Ada Archer, then spun LSU and picked Bea Bell. <@901>');
            expect(gymnast(first)).toContain('<@903> spun the wheel and got Ada Archer. <@901>');
            expect(gymnast(first, second)).toContain('<@903> spun the wheel twice and got Ada Archer and Bea Bell. <@901>');
        });

        it('says when the site had to spin', () => {
            expect(school({ ...first, timed_out: true })).toContain('<@903> ran out of time. The wheel landed on UCLA, and the site picked Ada Archer from their draft list.');
            expect(school({ ...first, timed_out: true, from_list: false })).toContain('The wheel landed on UCLA, and the site picked Ada Archer for them.');
            expect(gymnast({ ...first, timed_out: true })).toContain('<@903> ran out of time. The site spun for them, and they got Ada Archer.');
            expect(gymnast({ ...first, timed_out: true, away: true })).toContain('The site spun for them, and they got Ada Archer. Autopick is on now');
            expect(school({ ...first, auto: true })).toContain('<@903> is on autopick. The wheel landed on UCLA, and the site picked Ada Archer.');
        });

        it('reminds people to spin', () => {
            expect(say({ kind: 'reminder', wheel: 'school' }).content).toContain("Take your turn here: [draft room](<https://site.test/>). The site will finish your turn for you if you don't pick before");
            expect(say({ kind: 'reminder', wheel: 'gymnast' }).content).toContain("The site will spin for you if you don't spin before");
        });
    });

    it('says each gymnast’s school, once', () => {
        const pick = { ...turn.picks[0], school: 'Utah' }, next = { ...pick, gymnast: 'Bea Bell', school: 'LSU' };
        const line = (t: Partial<TurnState>) => say(t).content.split(/ ?<@901>/)[0].trim();
        expect(line({ picks: [pick] })).toBe('<@903> picked Ada Archer (Utah).');
        expect(line({ picks: [pick, next] })).toBe('<@903> picked Ada Archer (Utah) and Bea Bell (LSU).');
        expect(line({ picks: [{ ...pick, timed_out: true }] })).toBe('<@903> ran out of time, so we picked Ada Archer (Utah) from their draft list.');
        expect(line({ wheel: 'gymnast', picks: [pick] })).toBe('<@903> spun the wheel and got Ada Archer (Utah).');
        expect(line({ wheel: 'gymnast', picks: [pick, next] })).toBe('<@903> spun the wheel twice and got Ada Archer (Utah) and Bea Bell (LSU).');
        expect(line({ wheel: 'gymnast', picks: [{ ...pick, timed_out: true }] })).toBe('<@903> ran out of time. The site spun for them, and they got Ada Archer (Utah).');
        expect(line({ own_themes: true, picks: [{ ...pick, theme: 'Seniors' }] })).toBe('<@903> spun Seniors and picked Ada Archer (Utah).');
        // The wheel's school is in the message already.
        expect(line({ own_themes: true, picks: [{ ...pick, theme: 'Utah' }] })).toBe('<@903> spun Utah and picked Ada Archer.');
        expect(line({ wheel: 'school', picks: [{ ...pick, spun: 'Utah' }] })).toBe('<@903> spun Utah and picked Ada Archer.');
        // An alias has none.
        expect(line({ picks: [{ ...pick, gymnast: 'Pikachu', school: null }] })).toBe('<@903> picked Pikachu.');
    });

    it('always fits in one Discord message, and counts the picks it leaves out', () => {
        const pick = { by: { name: 'P', discord_id: '9'.repeat(19) }, gymnast: 'Alexandria-Josephine Featherstonehaugh', school: 'Southern Connecticut State', theme: 'International Big Ten all-arounders', timed_out: true, auto: true, away: true, from_list: true, spun: 'Southern Connecticut State' };
        for (const kind of ['turn', 'done'] as const) for (const own_themes of [true, false]) for (const wheel of ['school', 'gymnast', null] as const) for (const count of [10, 14]) {
            const { content } = say({ kind, own_themes, wheel, n: 40, picks: Array.from({ length: count }, (_, i) => ({ ...pick, gymnast: `${pick.gymnast} ${i}` })) });
            expect(content.length).toBeLessThanOrEqual(2000);
            expect(content).toContain(`haugh ${count - 1}`);
            const said = content.match(/haugh/g)!.length;
            if (said < count) expect(content).toMatch(new RegExp(`^${count - said} more picks? w(as|ere) made before these`));
        }
        // An ordinary message still names all ten.
        expect(say({ picks: Array.from({ length: 10 }, (_, i) => ({ ...turn.picks[0], by: person(i), school: 'Utah' })) }).content.match(/Utah/g)).toHaveLength(10);
    });

    it('explains picks nobody made', () => {
        const pick = turn.picks[0];
        expect(say({ picks: [{ ...pick, timed_out: true }] }).content).toBe(
            "<@903> ran out of time, so we picked Ada Archer from their draft list. <@901>, you're up next. Choose your gymnast here: [draft room](<https://site.test/>). You have until <t:1798480800:t>."
        );
        expect(say({ picks: [{ ...pick, timed_out: true, from_list: false }] }).content).toContain('we picked Ada Archer for them.');
        expect(say({ kind: 'reminder', has_list: false }).content).toContain("The site will pick for you if you don't pick before <t:1798480800:t>");
        expect(say({ picks: [{ ...pick, timed_out: true, away: true }] }).content).toContain('has been away for a few turns');
        expect(say({ picks: [{ ...pick, auto: true }] }).content).toContain('on autopick');
        expect(say({ undone: true }).content).toContain('took back the last pick');
    });
});

describe('when a new slow draft starts', () => {
    it('is within two hours, on a quarter hour', () => {
        const from = new Date('2026-12-30T17:11:40Z');
        expect(slowDraftStart(from).toISOString()).toBe('2026-12-30T19:00:00.000Z');
        expect(slowDraftStart(new Date('2026-12-30T23:59:59Z')).toISOString()).toBe('2026-12-31T01:45:00.000Z');
    });
    it('is never past the deadline', () => {
        const last = slowDraftFinish();
        expect(slowDraftStart(new Date(last.getTime() - 60_000))).toEqual(last);
    });
});
