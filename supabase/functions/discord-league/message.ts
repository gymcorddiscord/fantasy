// What the bot writes. Everything a host typed goes through plain() first.

type Wheel = 'school' | 'gymnast';

export interface LeagueState {
    league: {
        id: number;
        name: string;
        join_code: string;
        theme_text: string | null;
        draft_style: 'autodraft' | 'live' | 'previously_drafted';
        draft_order: string | null;
        random_draft_order?: boolean | null;
        autodraft_start_at: string | null;
        roster_size: number;
        up_count: number;
        count_score: number;
        trade_mode: 'waiver' | 'no_trades' | 'none';
        waiver_process_day: string | null;
        manual_injury_trades: boolean | null;
        season_ending_only: boolean | null;
        any_reason_swaps?: boolean | null;
        waiver_start_week?: number | null;
        waiver_first?: 'snake' | 'rotating' | 'standings';
        practice_and_drop?: boolean | null;
        first_week?: number | null;
        remove_inactive?: boolean | null;
        other_trade_rules: string | null;
        /** Who can be drafted: null is everyone, 'freshmen', 'any:class:5TH,transfers', 'conference:SEC', 'school:Utah', or 'only:12,34' for a list of gymnasts. */
        pool_limit?: string | null;
        /** What every team must have one of, like ['class:SR', 'transfers']. */
        every_team?: string[] | null;
        /** Stats are hidden on the site until the draft ends. */
        hard_mode?: boolean | null;
        /** Players draft aliases, and find out who they are when the draft ends. */
        alias_mode?: string | null;
        /** 'solo' is every team for itself, 'versus' two sides, 'duel' teams of two. */
        format?: string | null;
        side_names?: string[] | null;
        placed_by?: string | null;
        max_teams: number;
        /** A live draft with turns that last hours. The bot mentions whoever is up. */
        slow_draft?: boolean;
        /** A slow draft without a time: it starts 30 minutes after the last spot is taken. */
        start_when_full?: boolean;
        /** The host's own time for each pick in a slow draft. Null: worked out from the time left. */
        slow_seconds?: number | null;
        /** A wheelie draft: a wheel gives you a school to pick from, or a gymnast. */
        draft_wheel?: Wheel | null;
        /** The host can leave injured gymnasts and anyone who sat out last season off a gymnast wheel. */
        wheel_ready_only?: boolean | null;
        /** Theme rounds: one row for each round, with its name. A wheel can pick which one goes when. */
        round_themes?: { t?: string; n?: string }[] | null;
        themes_spun?: boolean;
        /** The league drafted somewhere else, and teams spin for new gymnasts. */
        trade_wheel?: Wheel | null;
        /** Everyone spins for their own theme on every turn. Never with a wheel or the one above. */
        themes_own?: boolean;
        /** Partners in a Duel league can swap gymnasts. Null means yes. */
        partner_swaps?: boolean | null;
        created_at?: string | null;
        /** Set once a draft on the site is done. */
        autodraft_completed_at?: string | null;
    };
    /** For a slow draft: when it ends, and the time each pick gets if every spot fills. */
    slow?: { finish_by: string; seconds: number } | null;
    host_name: string | null;
    host_discord_id: string | null;
    seconds: number;
    teams: number;
    people: string[];
    draft_over: boolean;
    /** Where the live site posts, and the role it pings, if any. */
    live_channel_id: string | null;
    live_role_id: string | null;
    discord: {
        status: string;
        test: boolean;
        pitch: string;
        time_commitment: string;
        beginners: boolean;
        post_channel_id: string | null;
        post_message_id: string | null;
        channel_id: string | null;
        given_access: string[];
        /** Who the league's channel has been told about. Null on leagues from before this was kept. */
        announced?: string[] | null;
        /** The pinned rules in the league's channel, and what they said when they were last saved there. */
        rules_message_id?: string | null;
        rules_text?: string | null;
        /** For a draft outside the site, if the host gave a time. */
        draft_at: string | null;
        /** The "spots left" message shortly before the draft: the draft time it's for (null: there should be none), and the message while it's up. */
        spots_for?: string | null;
        spots_message_id?: string | null;
        /** The host has said how much time it takes and whether it's good for beginners. */
        answered?: boolean;
        /** The league's Google Sheet. Only for its private channel. */
        draft_link?: string | null;
        /** The draft was over before the league was created. */
        already_drafted?: boolean;
    };
}

/** The start of a text, never ending in half an emoji or half of an escaped character. */
const cut = (s: string, max: number) => (s.length <= max ? s : s.slice(0, max).replace(/[\ud800-\udbff]$/, '').replace(/(^|[^\\])((?:\\\\)*)\\$/, '$1$2'));

/** Host text as plain words: no links, no pings, no Discord formatting. */
export function plain(s: string | null | undefined, max = 500): string {
    const text = (s ?? '')
        // Hidden characters can flip text around or break up a link so the next line misses it.
        .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u00ad\u200b\u200c\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '')
        .replace(/([a-z][a-z0-9+.-]*:\/\/|www\.|discord\.gg\/|discord(app)?\.com\/)\S*/gi, '')
        .replace(/([\\*_~`|>#[\]()<@])/g, '\\$1')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    return cut(text, max);
}

/** How the turns go, for someone who has never drafted. */
const ORDER: Record<string, string> = { snake: 'the order flips every round (snake)', rotating: 'the first team moves to the back every round (rotating)', fixed: 'the order is the same every round' };
// Who gets a gymnast that several teams want (WAIVER_FIRST_OPTIONS in frontend/src/lib/trades.ts).
const GOES_FIRST: Record<string, string> = {
    snake: 'When teams want the same gymnast, whoever is first in line gets her. The first week, whoever picked last in round 1 of the draft is first in line, and the order flips every week.',
    rotating: 'When teams want the same gymnast, whoever is first in line gets her. The first week, whoever picked last in round 1 of the draft is first in line. Each week after that, the first team moves to the back.',
    standings: 'When teams want the same gymnast, the team lowest in the standings goes first.'
};
const DAY: Record<string, string> = { sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' };

// Discord shows these in each reader's own time zone.
function timeText(iso: string): string {
    const at = Math.floor(new Date(iso).getTime() / 1000);
    return `<t:${at}:F> (<t:${at}:R>)`;
}

/** "45 minutes", "1 hour 20 minutes". */
export function turnLength(seconds: number): string {
    const minutes = Math.round(seconds / 60);
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return [h && `${h} hour${h === 1 ? '' : 's'}`, (m || !h) && `${m} minute${m === 1 ? '' : 's'}`].filter(Boolean).join(' ');
}

/** The kinds a league can ask every team for, in the same words as the site (frontend/src/lib/everyTeam.ts). */
const KIND: Record<string, string> = {
    freshmen: 'a freshman', 'class:SO': 'a sophomore', 'class:JR': 'a junior', 'class:SR': 'a senior', 'class:5TH': 'a 5th year',
    'events:4': 'an all-arounder', 'events:3': 'a 3-eventer', 'events:2': 'a 2-eventer', 'events:1': 'a 1-eventer',
    transfers: 'a transfer', elite: 'a former elite', abroad: 'an international gymnast', injured: 'an injured gymnast'
};

/** Discord allows this many characters in one part of a message. */
const MOST_CHARACTERS = 1024;
/** The longest version that fits, going down from naming everything. */
function fit(text: (named: number) => string, most: number): string {
    for (let named = most; named > 0; named--) if (text(named).length <= MOST_CHARACTERS) return text(named);
    const shortest = text(0);
    return shortest.length > MOST_CHARACTERS ? `${cut(shortest, MOST_CHARACTERS - 1).trimEnd()}…` : shortest;
}
const list = (words: string[], and = 'and') => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} ${and} ${words[words.length - 1]}`);
/** The types a draft pool can be made of, in the same words as the site (frontend/src/lib/kinds.ts). */
const TYPES: Record<string, string> = {
    freshmen: 'freshmen', 'class:SO': 'sophomores', 'class:JR': 'juniors', 'class:SR': 'seniors', 'class:5TH': '5th years',
    'events:4': 'all-arounders', 'events:3': '3-eventers', 'events:2': '2-eventers', 'events:1': '1-eventers',
    transfers: 'transfers', elite: 'former elites', abroad: 'international gymnasts'
};
const isExtra = (k: string) => /^(home:|mascot:|stayed_home$|same_initials$)/.test(k);
const after = (kinds: string[], start: string) => kinds.filter((k) => k.startsWith(start)).map((k) => plain(k.slice(start.length), 30));
/** Each type in the middle of a sentence, the same as kindsWords() on the site. */
function typesWords(kinds: string[]): string[] {
    const [homes, mascots] = [after(kinds, 'home:'), after(kinds, 'mascot:')];
    return [
        ...kinds.filter((k) => !isExtra(k)).map((k) => TYPES[k] ?? plain(k, 30)),
        homes.length > 0 && `gymnasts from ${list(homes, 'or')}`,
        kinds.includes('stayed_home') && 'gymnasts who stayed in-state for college',
        mascots.length > 0 && `gymnasts from schools with ${list(mascots, 'or')} mascots`,
        kinds.includes('same_initials') && 'gymnasts with the same first and last initial'
    ].filter((x): x is string => Boolean(x));
}
/** After "gymnasts", the same as whoAre() on the site. */
function whoAre(kinds: string[]): string {
    const [homes, mascots] = [after(kinds, 'home:'), after(kinds, 'mascot:')];
    const are = [...kinds.filter((k) => !isExtra(k)).map((k) => (TYPES[k] ?? plain(k, 30)).replace('international gymnasts', 'international')), homes.length > 0 && `from ${list(homes, 'or')}`].filter((x): x is string => Boolean(x));
    return `who ${[are.length > 0 && `are ${list(are, 'or')}`, kinds.includes('stayed_home') && 'stayed in-state for college', mascots.length > 0 && `compete for a school with a ${list(mascots, 'or')} mascot`, kinds.includes('same_initials') && 'have the same first and last initial'].filter(Boolean).join(', or ')}`;
}

/** Who can be drafted, and what every team needs. Names up to `most` single schools. */
function poolText(league: LeagueState['league'], most: number): string {
    // The parts are joined by "+", like 'freshmen+conference:SEC+one_per_school'. The site's lib/draftPool.ts says the same.
    const parts = (league.pool_limit ?? '').split('+');
    const schools = parts.flatMap((x) => (x.startsWith('division:') ? `Division ${x.slice(9)}` : x.startsWith('conference:') ? x.slice(11) : [])).map((x) => plain(x, 60));
    // Someone deciding whether to join wants to know which schools.
    const picked = parts.filter((x) => x.startsWith('school:')).map((x) => plain(x.slice(7), 60));
    schools.push(...(picked.length > most ? [...picked.slice(0, most), `${picked.length - most} other schools`] : picked));
    // 'any:class:5TH,transfers' is everyone who's at least one of those.
    const kinds = parts.includes('freshmen') ? ['freshmen'] : (parts.find((x) => x.startsWith('any:'))?.slice(4).split(',') ?? []);
    const types = typesWords(kinds);
    // "SEC freshmen and transfers" could be read as every transfer, so schools with several types get a sentence.
    const both = schools.length > 0 && kinds.length > 1;
    const who = both ? `only ${schools.length > 3 ? `gymnasts from ${list(schools)}` : `${list(schools, 'or')} gymnasts`} ${whoAre(kinds)}` : [list(schools), list(types)].filter(Boolean).join(' ');
    const listed = parts.find((x) => x.startsWith('only:'))?.split(',').length;
    const pool = [listed && `The host's own list of ${listed} gymnasts.`, who && `${who[0].toUpperCase()}${who.slice(1)}${both ? '' : ' only'}.`, parts.includes('one_per_school') && 'One gymnast per school on each team.', parts.includes('leftovers') && 'Leftover league: players can only draft from gymnasts they don\'t already have in other Gymcord Fantasy teams.'].filter(Boolean).join(' ');
    const every = list((league.every_team ?? []).map((k) => KIND[k] ?? plain(k, 30)));
    return [pool && `**Draft pool:** ${pool}`, every && `**Every team has:** ${every}, drafted in any round.`].filter(Boolean).join('\n');
}

/** The pinned rules say this instead of how the draft works, once it's over. The database looks for it to know which rules still need it (pinned_rules_due). */
export const DRAFT_DONE = 'The draft is done.';
const isDone = ({ league }: LeagueState) => league.draft_style !== 'previously_drafted' && Boolean(league.autodraft_completed_at);

/** How the league drafts. A wheel or themes get a part of their own, so neither is a wall of text. */
function draftFields(s: LeagueState, forPost: boolean): { name: string; value: string }[] {
    const { league } = s;
    const draft = '📋 Draft';
    if (!forPost && isDone(s)) {
        // Trades follow these too, so they stay up all season.
        const limits = league.trade_mode === 'none' ? '' : poolText(league, 0);
        if (!limits) return [{ name: draft, value: DRAFT_DONE }];
        return [{ name: draft, value: fit((n) => `${DRAFT_DONE}${league.pool_limit ? ' Any gymnast you add during the season has to be from the draft pool.' : ''}\n${poolText(league, n).replace(', drafted in any round.', '.')}`, MOST_NAMED) }];
    }
    const modes = [
        league.hard_mode && "**Hard mode:** The site hides gymnasts' stats until the draft ends.",
        league.alias_mode && (league.draft_style === 'previously_drafted' ? '**Aliases:** You trade for an alias, and find out which gymnast it is when the trade goes through.' : '**Aliases:** You draft aliases, and find out which gymnast each one is when the draft ends.')
    ].filter(Boolean);
    const how = [howDrafted(s, forPost), ...modes].join('\n');
    const themed = themesText(league, 1) !== '';
    const wheel = Boolean(league.draft_wheel || league.themes_own);
    if (!wheel && !themed) return [{ name: draft, value: fit((n) => [how, poolText(league, n)].filter(Boolean).join('\n'), MOST_NAMED) }];
    const rule = league.themes_own ? ROUNDS_RULE.own : league.draft_wheel ? `${WHEEL_RULE[league.draft_wheel]}${league.draft_wheel === 'gymnast' && league.wheel_ready_only ? ` ${WHEEL_LEAVES_OUT}` : ''}` : '';
    const themes = forPost ? 3 : 6;
    return [
        { name: draft, value: how },
        {
            name: wheel && themed ? '🎡 Wheel and themes' : wheel ? '🎡 Wheel' : '🎨 Theme rounds',
            value: fit((n) => [rule, poolText(league, n), themesText(league, Math.min(n, themes))].filter(Boolean).join('\n'), MOST_NAMED)
        }
    ];
}
/** How many single schools a message names. */
const MOST_NAMED = 20;

/** What theme rounds are, in the same words as the site (frontend/src/lib/roundThemes.ts). */
export const ROUNDS_RULE = {
    set: 'The league host picks a theme for each round, and everyone gets a gymnast who fits it.',
    spun: "A wheel picks each round's theme, and everyone gets a gymnast who fits it. Each round starts with a different person, and that person spins the theme.",
    own: 'On every turn, you spin a wheel for a theme and pick someone who fits it. Every team gets each theme once, in its own random order.'
};
function themesText(league: LeagueState['league'], named: number): string {
    const names = (league.round_themes ?? []).flatMap((r) => (r.t ? plain(r.n, 40) : []));
    if (names.length === 0) return '';
    const shown = names.slice(0, named).join(', ') + (names.length > named ? ` and ${names.length - named} more` : '');
    if (league.themes_own) return named > 0 ? `**Themes on the wheel:** ${shown}.` : '';
    return `**Theme rounds:** ${league.themes_spun ? ROUNDS_RULE.spun : ROUNDS_RULE.set}${named > 0 ? ` The themes: ${shown}.` : ''}`;
}

/** What a wheelie draft is, in the same words as the site (frontend/src/lib/wheel.ts). */
export const WHEEL_RULE: Record<Wheel, string> = {
    school: "On your turn, spin the wheel to get a school. Then pick any gymnast who's left there.",
    gymnast: 'On your turn, spin the wheel. The gymnast it lands on joins your team.'
};
/** Who isn't on a gymnast wheel, in the same words as the site. */
export const WHEEL_LEAVES_OUT = 'Injured gymnasts and anyone who sat out 2026 are left out. Healthy freshmen stay in.';
export const missedTurn = (wheel?: Wheel | null) =>
    wheel === 'gymnast' ? 'the site spins for you' : wheel ? 'the site spins for you and picks from your draft list' : 'the site picks from your draft list';

/** Leads the title of the post, so people scrolling by see it first. */
function draftType({ league, discord }: LeagueState): string {
    if (discord.already_drafted) return 'Already drafted';
    if (league.draft_wheel || league.themes_own) return `${league.slow_draft ? 'Slow' : 'Live'} wheelie draft`;
    if (league.slow_draft) return 'Slow draft';
    return { live: 'Live draft', autodraft: 'Autodraft', previously_drafted: 'Google Sheet draft' }[league.draft_style];
}

/** Half the clock for every pick, up to the next quarter of an hour, like the site's calendar (frontend/src/lib/calendar.ts). Most drafts are quicker. */
export const draftSeconds = (teams: number, rounds: number, seconds: number) => Math.max(1, Math.ceil((teams * rounds * seconds) / 2 / 900)) * 900;

function howDrafted({ league, seconds, slow, discord }: LeagueState, forPost: boolean): string {
    if (discord.already_drafted) return 'Already done. Add your gymnasts on Gymcord Fantasy.';
    const starts = (at: string | null | undefined, otherwise = 'Not set yet') => `**Starts:** ${at ? timeText(at) : otherwise}`;
    if (league.draft_style === 'previously_drafted') {
        return `${starts(discord.draft_at)}\nThe draft is in a Google Sheet. ${forPost ? 'The host shares the link after you join. ' : ''}After the draft, you add your gymnasts on Gymcord Fantasy.`;
    }
    const turns = ORDER[league.draft_order ?? ''];
    const order = turns ? [`**Order:** ${league.random_draft_order ? `The site puts the teams in a random order, and ${turns}` : `${turns[0].toUpperCase()}${turns.slice(1)}`}.`] : [];
    const when = starts(league.autodraft_start_at, league.start_when_full ? '30 minutes after the last spot is taken' : undefined);
    // Spinning for a theme works like a school wheel: spin, then pick someone.
    const wheel = league.themes_own ? 'school' : league.draft_wheel;
    const missed = missedTurn(wheel);
    if (league.slow_draft && slow) {
        return [
            when,
            `**Done by:** ${timeText(slow.finish_by)}. If the draft isn't done by then, the site finishes it.`,
            "Teams take turns on Gymcord Fantasy over several days, so you don't have to be online together. The bot mentions you when it's your turn.",
            `**Time for each turn:** Up to ${turnLength(slow.seconds)}, day and night. If you miss it, ${missed}.${league.slow_seconds ? '' : ' When people pick quickly, the limit goes up for later turns.'}`,
            ...order
        ].join('\n');
    }
    if (league.draft_style === 'live') {
        const pick = seconds % 60 === 0 && seconds > 60 ? `${seconds / 60} minutes` : `${seconds} seconds`;
        return [
            when,
            `Everyone comes to Gymcord Fantasy at the start time and takes turns. You get ${pick} for each turn.${forPost ? ` The draft usually takes less than ${turnLength(draftSeconds(league.max_teams, league.roster_size, seconds))}.` : ''}`,
            `If you can't make it, ${missed}.`,
            ...order
        ].join('\n');
    }
    return [when, `You don't have to be there. Before the draft starts, rank the ${league.alias_mode ? 'aliases' : 'gymnasts'} you want on Gymcord Fantasy, and the site drafts your team from your list.`, ...order].join('\n');
}

/** How to trade in a league with a gymnast wheel, step by step. */
function spinSteps(league: LeagueState['league'], day: string, tradesUrl: string): string[] {
    const waivers = league.trade_mode === 'waiver';
    const asks = waivers && league.manual_injury_trades;
    const hurt = league.season_ending_only ? 'out for the season' : 'injured';
    return [
        "**To trade, you pick who you'd drop, then spin for the gymnast who takes her place. You have to keep who you spin. Each team gets one spin a week.**",
        `1. Open your league's [Trades page](${tradesUrl}).`,
        `2. Tap **Spin the wheel** and pick who you'd drop${waivers ? '' : ', and say why'}.`,
        '3. Hold the button, then let go. The wheel stops on one gymnast.',
        waivers ? `4. The trade goes through on ${day} at 11:59 PM ET.` : '4. The trade goes through when your league host approves it. If they say no, your team stays the same.',
        ...(asks
            ? [`${league.any_reason_swaps ? 'You' : `If one of your gymnasts is ${hurt}, you`} don't have to wait for ${day}. Spin under [${league.any_reason_swaps ? 'Requests' : 'Injury trades'}](${tradesUrl}?tab=requests) instead, and the trade goes through when your league host approves it. It's the same one spin a week.`]
            : [])
    ];
}

const houseRules = (league: LeagueState['league']) => plain(league.other_trade_rules, 600);

function tradeText({ league }: LeagueState, forPost: boolean, tradesUrl: string): string {
    const lines: string[] = [];
    const day = DAY[(league.waiver_process_day ?? 'wed').slice(0, 3)] ?? 'Wednesday';
    // In the same words as the site (frontend/src/lib/tradeSpin.ts and sameSchool.ts).
    const wheel = league.trade_mode === 'none' || league.round_themes ? null : league.draft_style === 'previously_drafted' ? league.trade_wheel : league.draft_wheel;
    const steps = !forPost && wheel === 'gymnast';
    if (steps) lines.push(...spinSteps(league, day, tradesUrl));
    else if (league.trade_mode === 'waiver') {
        lines.push(forPost
            ? `Waiver wire. List the trades you want during the week, and they go through ${day}s at 11:59 PM ET.`
            : `**Waiver wire:** During the week, go to your [Trades page](${tradesUrl}) and list the gymnasts you want and who you'd drop for them. Trades go through ${day}s at 11:59 PM ET. ${GOES_FIRST[league.waiver_first ?? 'standings']}`);
        if (league.manual_injury_trades && league.any_reason_swaps) lines.push('You can also ask the host for a swap with the draft pool.');
        else if (league.manual_injury_trades) lines.push(league.season_ending_only ? 'If one of your gymnasts is out for the season, you can ask your league host to replace her.' : 'If one of your gymnasts is injured, you can ask your league host to replace her.');
    } else if (league.trade_mode === 'no_trades') {
        lines.push(forPost ? 'Host-approved trades. Ask the host for a swap with the draft pool.' : `**Host-approved trades:** On your [Trades page](${tradesUrl}), ask your league host to swap one of your gymnasts for someone in the draft pool.`);
    } else {
        lines.push('No trades.');
    }
    if (league.trade_mode === 'waiver' && (league.waiver_start_week ?? 2) > 2) lines.push(`Waivers start in Week ${league.waiver_start_week}.`);
    if (wheel === 'school' && !league.alias_mode) lines.push('A new gymnast has to come from the same school as the one she replaces. If nobody from there is left, you can add anyone.');
    if (wheel === 'gymnast' && !steps) lines.push(`To add someone, pick who you'd drop, then spin the wheel for a gymnast. You have to keep who you spin. Each team gets one spin ${league.trade_mode === 'waiver' ? 'per waiver run' : 'a week'}.`);
    if (!forPost && league.trade_mode !== 'none' && league.format === 'duel' && league.partner_swaps !== false) lines.push('Partners can also swap one gymnast for another, once a week.');
    // Said in the post too: it changes who you can trade for all season, not only the draft.
    if (league.every_team?.length && league.trade_mode !== 'none') lines.push(`Trades follow the "Every team has" list too. After a trade, your team still needs one of each.${forPost ? '' : ' If nobody who fits is left, you can add anyone.'}`);
    if (!forPost && league.trade_mode !== 'none') {
        if (themesText(league, 1)) lines.push('A new gymnast has to fit the same theme as the one she replaces. If nobody who fits is left, you can add anyone.');
        if (league.alias_mode && league.draft_style !== 'previously_drafted') lines.push('Trades are a surprise too. You add an alias, and find out who it is when the trade goes through.');
    }
    const rules = houseRules(league);
    if (rules && forPost) lines.push(`**House rules:** ${rules}`);
    return fit(() => lines.join('\n'), 0);
}

/** Only leagues where every team is on its own remove teams, and only when a team could be filled again. */
const removes = ({ league }: LeagueState) => league.remove_inactive !== false && league.trade_mode !== 'none' && (league.format ?? 'solo') === 'solo';
const REMOVED = "If you don't set a lineup 3 weeks in a row, your team is removed.";

function seasonText(s: LeagueState, forPost: boolean): string {
    const lines = s.league.practice_and_drop === false
        ? ['Every week counts.']
        : [`Week ${s.league.first_week ?? 1} is practice, so it doesn't count. Your lowest week after that doesn't count either.`];
    if (forPost && removes(s)) lines.push(REMOVED);
    return lines.join('\n');
}

/** "January 8": the Friday a league's first lineups lock. Week 1 is the first Friday from January 2 on, as in the site's lib/season.ts. */
export function firstLock(createdAt: string, firstWeek: number): string {
    // July starts the next season, in Eastern time, which is 4 hours behind then.
    const at = new Date(new Date(createdAt).getTime() - 4 * 3600_000);
    const season = at.getUTCFullYear() + (at.getUTCMonth() >= 6 ? 1 : 0);
    const friday = 2 + ((5 - new Date(Date.UTC(season, 0, 2)).getUTCDay() + 7) % 7);
    return new Date(Date.UTC(season, 0, friday + (firstWeek - 1) * 7)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' });
}

function lineupsText(s: LeagueState): string {
    const { league } = s;
    const lines = [`Lineups lock every Friday at 9 AM ET${league.created_at ? `, starting ${firstLock(league.created_at, league.first_week ?? 1)}` : ''}.`];
    if (removes(s)) lines.push(REMOVED);
    if ((league.format ?? 'solo') !== 'solo') lines.push('If you leave an event empty, the site puts up your top healthy gymnasts who have a meet.');
    return lines.join('\n');
}

function teamText({ league }: LeagueState, forPost: boolean): string {
    const { roster_size: size, up_count: up, count_score: count } = league;
    return [
        `Each team has ${size} gymnasts.`,
        `**${up} up, ${count} count:** Each week, you can put up to ${up} ${up === 1 ? 'gymnast' : 'gymnasts'} on each event. Your ${count === 1 ? 'best score on each event counts' : `best ${count} scores on each event count`}.`,
        ...(forPost ? [] : ["A gymnast who doesn't compete scores 0. If she has two meets in one week, her better score on each event counts."])
    ].join('\n');
}

/** Nothing for a league where every team is on its own, which is most of them. */
function formatText({ league }: LeagueState): string | null {
    if (league.format === 'versus') {
        const [a, b] = (league.side_names ?? []).map((n) => plain(n, 60));
        const how = league.placed_by === 'random' ? 'Sides are drawn at random.' : league.placed_by === 'host' ? 'The host puts you on a side.' : 'You pick your side when you join.';
        return `**Versus:** ${a || 'Side 1'} against ${b || 'Side 2'}. Each side's scores add up. ${how}`;
    }
    if (league.format === 'duel') {
        const how = league.placed_by === 'random' ? 'Partners are drawn at random.' : league.placed_by === 'host' ? 'The host picks the partners.' : 'You can ask someone when you join.';
        return `**Duel:** Teams of two. You and your partner's scores add up. ${how}`;
    }
    return null;
}

/**
 * Leagues can draft in one place, chat in another and keep score in a third, so in the post each gets its own line.
 * A league that doesn't draft on the site drafts in Google Sheets.
 */
function whereText({ league, discord }: LeagueState, forPost: boolean): string {
    const sheet = league.draft_style === 'previously_drafted';
    if (!forPost) {
        if (sheet && !discord.already_drafted) return 'The draft is in Google Sheets. Lineups and scores are on Gymcord Fantasy. Chat is in this channel.';
        return `${discord.already_drafted ? 'Lineups' : 'Draft, lineups'} and scores are on Gymcord Fantasy. Chat is in this channel.`;
    }
    const draft = discord.already_drafted ? 'Already done' : sheet ? 'Google Sheets, not Gymcord Fantasy' : 'Gymcord Fantasy';
    const chat = discord.channel_id ? "Discord, in the league's private channel" : 'Discord. The host will tell you where when you join.';
    return `**Draft:** ${draft}\n**Chat:** ${chat}\n**League:** Gymcord Fantasy, for lineups, scores and standings`;
}

/** A full league's post comes down, so its line is only seen for a moment. */
export function playersText(teams: number, maxTeams: number): string {
    const left = maxTeams - teams;
    return `${teams} of ${maxTeams} joined. ${left > 0 ? `${left} ${left === 1 ? 'spot' : 'spots'} still available!` : 'This league is full.'}`;
}

/** Their Discord name. In a message that pings nobody. */
const hostName = (s: LeagueState) => (s.host_discord_id ? `<@${s.host_discord_id}>` : plain(s.host_name, 80) || 'a Gymcord member');

/** The post is for people deciding whether to join, the pinned rules for people who are in. Each leaves out what only the other needs. */
export function leagueEmbed(s: LeagueState, forPost: boolean, leagueUrl = '') {
    const { league, discord } = s;
    const draft = draftFields(s, forPost);
    // A theme that comes from the draft pool is already there, word for word.
    const typed = plain(league.theme_text, 200);
    const theme = !forPost && draft.some((f) => f.value.includes(typed)) ? '' : typed;
    // Older leagues can have a channel without the host ever saying these.
    const answered = discord.answered ?? Boolean(discord.pitch);
    const facts = [
        ...(theme ? [`🎨 **Theme:** ${theme}`] : []),
        ...(!forPost ? [`🙋 **League host:** ${hostName(s)}`] : answered ? [`⏱️ **Time commitment:** ${discord.time_commitment}`, `🔰 **Good for beginners?** ${discord.beginners ? 'Yes' : 'No'}`] : [])
    ].join('\n');
    const format = formatText(s);
    const fields = [
        { name: '📍 Where everything happens', value: whereText(s, forPost) },
        ...(format ? [{ name: '🤝 League format', value: format }] : []),
        ...draft,
        ...(forPost ? [] : [{ name: LINEUPS, value: lineupsText(s) }]),
        { name: '🤸 Teams and scores', value: teamText(s, forPost) },
        { name: '🔁 Trades', value: tradeText(s, forPost, `${leagueUrl}/trades`) },
        // In its own part, so a long one never gets cut off.
        ...(!forPost && houseRules(league) ? [{ name: '📜 House rules', value: houseRules(league) }] : []),
        { name: '🏆 Season', value: seasonText(s, forPost) },
        ...(forPost ? [{ name: '👥 Players', value: playersText(s.teams, league.max_teams) }] : [])
    ];
    return {
        title: `${forPost ? `[${draftType(s)}] ` : ''}${plain(league.name, 200) || 'New league'}`,
        description: [plain(discord.pitch), facts].filter(Boolean).join('\n\n'),
        fields,
        ...(forPost ? { footer: { text: 'Please only join if you have time to play, and keep to 5 drafts at a time so everyone gets a turn.' } } : {})
    };
}
/** Pinned rules without this part are from before it was added, so the bot writes them again (pinned_rules_due in the database). */
export const LINEUPS = '🔒 Lineups';

export function announcement(s: LeagueState, joinUrl: string, roleId: string | null) {
    return {
        content: `${roleId ? `<@&${roleId}> ` : ''}New league, hosted by ${hostName(s)}`,
        embeds: [leagueEmbed(s, true)],
        components: [{ type: 1, components: [{ type: 2, style: 5, label: 'Join league', url: joinUrl }] }],
        // The only ping allowed is the fantasy role.
        allowed_mentions: { parse: [], roles: roleId ? [roleId] : [] }
    };
}

/** The first message in a league's channel. The bot pins it and keeps it up to date. */
export function rulesMessage(s: LeagueState, leagueUrl: string) {
    return {
        content: `Welcome to ${channelName(s.league.name, s.league.id)}! ${RULES_LINE}`,
        embeds: [leagueEmbed(s, false, leagueUrl)],
        // One address for everyone: the site opens each person's own team. No invite code in it.
        components: [
            {
                type: 1,
                components: [
                    { type: 2, style: 5, label: 'Open your league', url: leagueUrl },
                    ...(s.discord.draft_link ? [{ type: 2, style: 5, label: 'Open the Google Sheet', url: s.discord.draft_link }] : [])
                ]
            }
        ],
        allowed_mentions: { parse: [] }
    };
}
export const RULES_LINE = "Here are the league's rules.";

/** In the fantasy channel, minutes before the draft, while there's still room. Pings nobody. */
export function spotsMessage(s: LeagueState, joinUrl: string) {
    const at = Math.floor(new Date(s.discord.spots_for!).getTime() / 1000);
    const left = s.league.max_teams - s.teams;
    const draft = s.league.draft_wheel || s.league.themes_own ? `${s.league.slow_draft ? 'slow' : 'live'} wheelie draft` : s.league.slow_draft ? 'slow draft' : { live: 'live draft', autodraft: 'autodraft', previously_drafted: 'draft' }[s.league.draft_style];
    return {
        content: `Beep boop, this is an automated message. ${left} ${left === 1 ? 'spot' : 'spots'} left in **${plain(s.league.name, 100)}**. The ${draft} starts <t:${at}:R>.`,
        components: [{ type: 1, components: [{ type: 2, style: 5, label: 'Join league', url: joinUrl }] }],
        allowed_mentions: { parse: [] }
    };
}

/** Every player has Team settings. League settings is only for hosts. */
export const RENAME_HINT = '(You can update your team name in Team settings.)';

/** In the league's own channel, once new people have named their teams or had time to (no team then). Ten to a message, which always fits. */
export function joinedMessages(people: { discord_id: string; team: string | null }[], emoji: string | null = null) {
    const line = ({ discord_id, team }: { discord_id: string; team: string | null }) => {
        if (!team) return `<@${discord_id}> joined the league but hasn't picked a name yet${emoji ? ` ${emoji}` : ''}`;
        const name = plain(team.replace(/\s+/g, ' '), 100).replace(/[\ud800-\udbff]$/, ''); // half an emoji, if it was cut there
        // A name that was only a link has nothing left to show.
        return `<@${discord_id}> joined the league${name ? ` and named their team "${name}${/[.!?\u2026]$/.test(name) ? '' : '.'}"` : '.'}`;
    };
    const messages = [];
    for (let i = 0; i < people.length; i += 10) {
        const some = people.slice(i, i + 10);
        const lines = some.map(line);
        // Said once, however many people it's for.
        const last = some.map((p) => !p.team).lastIndexOf(true);
        if (last >= 0) lines[last] += ` ${RENAME_HINT}`;
        // If a try got through but its answer was lost, Discord drops the repeat.
        messages.push({ nonce: `join-${some[0].discord_id}`.slice(0, 25), enforce_nonce: true, content: lines.join('\n'), allowed_mentions: { parse: [] as string[], users: some.map((p) => p.discord_id) } });
    }
    return messages;
}

/** To the host, in the league's own channel, when the last spot is taken. Discord keeps the time left up to date. */
export function fullMessage({ league, discord, host_discord_id: host }: LeagueState) {
    const at = league.draft_style === 'previously_drafted' ? discord.draft_at : league.autodraft_start_at;
    const draft = league.draft_wheel || league.themes_own ? `The ${league.slow_draft ? 'slow' : 'live'} wheelie draft` : league.slow_draft ? 'The slow draft' : { live: 'The live draft', autodraft: 'The autodraft', previously_drafted: 'Your draft' }[league.draft_style];
    return {
        content: `<@${host}> Beep boop, this is an automated message. FYI, the league is now full and the announcement post has been taken down.${at ? ` ${draft} starts ${timeText(at)}.` : league.start_when_full ? ` ${draft} starts in about 30 minutes.` : ''}`,
        allowed_mentions: { parse: [], users: [host] },
        // If two runs get here at once, Discord drops the repeat.
        nonce: `full-${discord.post_message_id}`.slice(0, 25),
        enforce_nonce: true
    };
}

export interface HurryNote {
    league_id: number;
    league_name: string;
    channel_id: string;
    test: boolean;
    host: string;
    teams: number;
    spots: number;
    finish_by: string;
}

/** To the host of a slow draft that's still waiting for players when time is running out. */
export function hurryMessage(h: HurryNote, leagueUrl: string) {
    const open = h.spots - h.teams;
    const waits = `Your slow draft is waiting for ${open} more ${open === 1 ? 'player' : 'players'}, and everything has to be drafted by <t:${Math.floor(new Date(h.finish_by).getTime() / 1000)}:F>.`;
    return {
        content: `<@${h.host}> ${waits} ${h.teams >= 2 ? `You can start with the ${h.teams} teams you have` : 'You need at least 2 teams to start, so invite someone'} here: [draft page](<${leagueUrl}>)`,
        allowed_mentions: { parse: [], users: [h.host] }
    };
}

export interface DraftReminder {
    league_id: number;
    league_name: string;
    draft_style?: string;
    wheel?: Wheel | null;
    themes_own?: boolean;
    test: boolean;
    channel_id: string;
    guild_id: string | null;
    /** Null: the draft moved or was called off, so there's only an old reminder to delete. */
    draft_at: string | null;
    old_message_id: string | null;
    /** How many reminders this league has had. */
    sent_before: number;
    /** Everyone in the league, by Discord id. */
    people: string[];
}

/** A gymnast wheel needs no draft list. On a school wheel, one with lots of schools helps most. */
function wheelReminder(wheel: Wheel | 'theme', slow: boolean, name: string, draftAt: string): string {
    const at = Math.floor(new Date(draftAt).getTime() / 1000);
    const rule = wheel === 'theme' ? ROUNDS_RULE.own : WHEEL_RULE[wheel];
    const list = wheel === 'theme' ? ' Before it starts, add your favorites for each theme to your draft list.' : wheel === 'school' ? ' Before it starts, add your favorites from lots of schools to your draft list.' : '';
    const missed = wheel === 'theme' ? 'the site spins for you and takes the top gymnast on your list who fits' : wheel === 'school' ? 'the site spins for you and takes the top gymnast on your list from that school' : 'the site spins for you';
    return slow
        ? `The ${name} slow wheelie draft starts ${timeText(draftAt)}. ${rule}${list} You don't need to be online when it starts. The bot tags you here when it's your turn, with a link to the wheel. If you run out of time, ${missed}.`
        : `The ${name} live wheelie draft is set for <t:${at}:t> (<t:${at}:R>). ${rule}${list} If you aren't online or run out of time, ${missed}.`;
}

/** In a league's own channel, shortly before its live draft or autodraft. The button opens each person's Draft tab, where their draft list is. */
export function draftReminder(r: DraftReminder, leagueUrl: string, emoji: string | null) {
    const at = Math.floor(new Date(r.draft_at!).getTime() / 1000);
    const name = plain(r.league_name, 100);
    const what = r.draft_style === 'autodraft'
        ? `The ${name} autodraft is set for ${timeText(r.draft_at!)}. Before then, add the gymnasts you want to your draft list, with your favorites at the top. You don't need to be online for the draft. The site drafts your team from your list, and if your list runs out, it picks for you.`
        : r.wheel || r.themes_own
        ? wheelReminder(r.themes_own ? 'theme' : r.wheel!, r.draft_style === 'slow', name, r.draft_at!)
        : r.draft_style === 'slow'
        ? `The ${name} slow draft starts ${timeText(r.draft_at!)}. Before then, add the gymnasts you want to your draft list, with your favorites at the top. You don't need to be online when it starts. The bot tags you here when it's your turn, with a link to the draft room. If you run out of time on a pick, the site takes the top one left on your list.`
        : `The ${name} live draft is set for <t:${at}:t> (<t:${at}:R>). You can add your top picks to your draft list before the draft starts to help you make a decision during the live draft. If you aren't online or run out of time on a pick, the site takes the top one left on your list.`;
    const people = r.people.slice(0, 60); // Discord allows 2,000 characters
    return {
        content: `Beep boop, this is an automated message. 🤖\n${people.map((id) => `<@${id}>`).join(' ')}\nReady to Geaux? ${emoji ? `${emoji} ` : ''}${what}`,
        components: [{ type: 1, components: [{ type: 2, style: 5, label: r.wheel === 'gymnast' ? 'Open your league' : 'Go to your draft list', url: leagueUrl }] }],
        allowed_mentions: { parse: [], users: people },
        // If a try got through but its answer was lost, Discord drops the repeat.
        nonce: `d${r.league_id}-${at}-${r.sent_before}`,
        enforce_nonce: true
    };
}

export interface LineupReminder {
    season: number;
    week: number;
    lock_at: string;
    test: boolean;
    channel_id: string | null;
}

/** Thursday evenings in the fantasy channel. The site opens each person's own team. A try says Test on top. */
export function lineupReminder(r: LineupReminder, siteUrl: string, roleId: string | null) {
    return {
        content: `${r.test ? '**Test**\n' : ''}${roleId ? `<@&${roleId}> ` : ''}Don't forget to set your lineups! In Gymcord Fantasy, they lock ${timeText(r.lock_at)}.`,
        components: [{ type: 1, components: [{ type: 2, style: 5, label: 'Set your lineups', url: siteUrl }] }],
        allowed_mentions: { parse: [], roles: roleId ? [roleId] : [] },
        // If a try got through but its answer was lost, Discord drops the repeat.
        ...(r.test ? {} : { nonce: `lineups-${r.season}-${r.week}`, enforce_nonce: true })
    };
}

export function channelName(name: string, id: number): string {
    const slug = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
    return slug || `league-${id}`;
}

// ---- slow drafts ----------------------------------------------------------

interface Person { name: string | null; discord_id: string | null }
/** What slow_draft_next_message() in the database returns. */
export interface TurnState {
    kind: 'turn' | 'reminder' | 'pace' | 'done';
    /** What's on the wheel for whoever is up. With theme rounds, other picks can have had another one. */
    wheel?: Wheel | null;
    /** This round's theme, if nobody has heard it and the picks don't say it. */
    theme?: string | null;
    /** Whoever is up spins for the round's theme first. */
    spin_theme?: boolean;
    /** Everyone spins for their own theme on every turn. Then `theme` is the one of whoever is up. */
    own_themes?: boolean;
    /** Picks made so far. */
    n: number;
    total: number;
    teams: number;
    rounds: number;
    seconds: number;
    ends_at: string | null;
    /** Nothing has been said about this draft yet. */
    started: boolean;
    undone: boolean;
    channel_id: string;
    test: boolean;
    /** When the draft has to be over, and whether that's what ended it. */
    finish_by?: string | null;
    over_deadline?: boolean;
    /** Seconds for each pick that's left, and how long they've taken so far. */
    pace?: { each: number; so_far: number | null; /** The host just changed the time limit. */ changed: boolean; /** It's the host's own, not worked out. */ own: boolean } | null;
    up: Person | null;
    /** They also have the pick after this one. */
    again: boolean;
    /** The person who's up has a draft list. */
    has_list: boolean;
    picks: { by: Person | null; gymnast: string; /** Her school. Never there for an alias. */ school?: string | null; timed_out: boolean; auto: boolean; away: boolean; from_list: boolean; /** The school the wheel landed on. */ spun?: string | null; wheel?: Wheel | null; /** The round's theme, for the first pick of a round when a wheel picks the themes. */ spun_theme?: { round: number; name: string } | null; /** Which pick, counting from 0. */ n?: number; /** Their own theme, where everyone spins for one. */ theme?: string | null }[];
}

/** Shows as their name. Only the person who is up gets a ping (allowed_mentions below). */
const who = (p: Person | null) => (p?.discord_id ? `<@${p.discord_id}>` : plain(p?.name, 80) || 'A player');
/** "Ada Archer (Utah)" */
const withSchool = (p: TurnState['picks'][number]) => `${plain(p.gymnast, 80)}${p.school ? ` (${plain(p.school, 60)})` : ''}`;
const PICKS_SHOWN = 10;
/** Discord refuses a longer message, and the person who's up would never hear about their turn. */
const MOST_IN_A_MESSAGE = 2000;

/** Where everyone spins for their own theme. Nobody spins for a team's last one, because it's the only one left. */
function ownThemeLine(p: TurnState['picks'][number], last: boolean): string {
    // A theme can be her school, and then it's in the message already.
    const gymnast = p.theme === p.school ? plain(p.gymnast, 80) : withSchool(p);
    const theme = plain(p.theme, 40) || 'Anyone';
    const did = `${last ? `Their last theme was ${theme}` : `The wheel landed on ${theme}`}, and the site picked ${gymnast} ${p.from_list ? 'from their draft list' : 'for them'}.`;
    if (p.away) return `${who(p.by)} has been away for a few turns. ${did} Autopick is on now, and they can turn it off in the draft room anytime.`;
    if (p.timed_out) return `${who(p.by)} ran out of time. ${did}`;
    if (p.auto) return `${who(p.by)} is on autopick. ${did}`;
    return `${who(p.by)} ${last ? `had ${theme} left` : `spun ${theme}`} and picked ${gymnast}.`;
}

/** The same for a wheelie draft, with the spin in it. */
function wheelLine(p: TurnState['picks'][number], wheel: Wheel): string {
    // On a school wheel the spin already says her school.
    const gymnast = wheel === 'gymnast' ? withSchool(p) : plain(p.gymnast, 80);
    const school = plain(p.spun, 60);
    // They may have spun before their time ran out, so on a school wheel it doesn't say who did.
    const did = wheel === 'gymnast' ? `The site spun for them, and they got ${gymnast}.` : `The wheel landed on ${school}, and the site picked ${gymnast} ${p.from_list ? 'from their draft list' : 'for them'}.`;
    if (p.away) return `${who(p.by)} has been away for a few turns. ${did} Autopick is on now, and they can turn it off in the draft room anytime.`;
    if (p.timed_out) return `${who(p.by)} ran out of time. ${did}`;
    if (p.auto) return `${who(p.by)} is on autopick. ${wheel === 'gymnast' ? `The wheel landed on ${gymnast}.` : `The wheel landed on ${school}, and the site picked ${gymnast}.`}`;
    return `${who(p.by)} ${wheel === 'gymnast' ? 'spun the wheel and got' : `spun ${school} and picked`} ${gymnast}.`;
}

function pickLine(p: TurnState['picks'][number], wheel?: Wheel | null): string {
    if (wheel) return wheelLine(p, wheel);
    const gymnast = withSchool(p);
    const from = p.from_list ? ' from their draft list' : ' for them';
    if (p.away) return `${who(p.by)} has been away for a few turns, so we picked ${gymnast}${from} and turned on autopick. They can turn it off in the draft room anytime.`;
    if (p.timed_out) return `${who(p.by)} ran out of time, so we picked ${gymnast}${from}.`;
    return p.auto ? `${who(p.by)} is on autopick and got ${gymnast}.` : `${who(p.by)} picked ${gymnast}.`;
}

/** The only time the bot says a spun theme. If the site finished the turn, it can't tell who spun. */
function themeLine(p: TurnState['picks'][number], { round, name }: { round: number; name: string }): string {
    const theme = `the theme for round ${round}: **${plain(name, 90)}**.`;
    return p.timed_out || p.auto || p.away ? `The wheel picked ${theme}` : `${who(p.by)} spun ${theme}`;
}

/** One line for each pick, and one before it for a new theme. Two in a row by the same person share one: "Hana picked Ada Archer and Bea Bell." */
function pickLines(picks: TurnState['picks'], usual?: Wheel | null): string[] {
    const on = (p?: TurnState['picks'][number]) => (p?.wheel === undefined ? usual : p.wheel);
    const chose = (p?: TurnState['picks'][number]) => p != null && !p.auto && !p.timed_out && !p.away;
    const lines: string[] = [];
    for (let i = 0; i < picks.length; i++) {
        const [p, next] = [picks[i], picks[i + 1]];
        const wheel = on(p);
        if (p.spun_theme) lines.push(themeLine(p, p.spun_theme));
        if (!next?.spun_theme && on(next) === wheel && chose(p) && chose(next) && p.by?.discord_id != null && p.by.discord_id === next.by?.discord_id) {
            const [a, b] = wheel === 'school' ? [plain(p.gymnast, 80), plain(next.gymnast, 80)] : [withSchool(p), withSchool(next)];
            lines.push(
                wheel === 'school' ? `${who(p.by)} spun ${plain(p.spun, 60)} and picked ${a}, then spun ${plain(next.spun, 60)} and picked ${b}.`
                : `${who(p.by)} ${wheel ? 'spun the wheel twice and got' : 'picked'} ${a} and ${b}.`
            );
            i++;
        } else lines.push(pickLine(p, wheel));
    }
    return lines;
}

const easternDay = (ms: number) => new Date(ms).toLocaleDateString('en-US', { timeZone: 'America/New_York' });

/** How quickly picks have to go to finish in time. Mentions nobody: it's for everyone, and nobody has to do anything right now. */
function paceMessage(t: TurnState, p: NonNullable<TurnState['pace']>, now: number): string {
    const left = t.total - t.n;
    const ends = `<t:${Math.floor(new Date(t.finish_by!).getTime() / 1000)}:F>`;
    const ending = t.ends_at ? new Date(t.ends_at).getTime() : null;
    // A shorter limit doesn't take time away from whoever is up.
    const later = ending != null && ending - now > t.seconds * 1000 ? ' The new limit starts with the next pick.' : '';
    const until = ending != null ? ` ${who(t.up)} has until <t:${Math.floor(ending / 1000)}:f>.${later}` : '';
    const changed = p.own ? `The league host changed the time limit to ${turnLength(t.seconds)} per pick.` : `The league host is letting the site set the time limit again. It's ${turnLength(t.seconds)} per pick for now.`;
    const so = p.so_far == null || p.so_far < 60 ? '' : t.n === 1 ? ` The first pick took about ${turnLength(p.so_far)}` : ` So far, picks have taken about ${turnLength(p.so_far)} each`;
    // In whole minutes, like the text: "3 hours" next to "3 hours" is on track.
    const speed = !so ? '' : Math.round(p.so_far! / 60) > Math.round(p.each / 60) ? `${so}, so please pick as soon as you can.` : `${so}, so you're on track.`;
    return [
        ...(p.changed ? [`${changed}${until}`] : []),
        `Draft check-in: ${t.n} of ${t.total} picks ${t.n === 1 ? 'is' : 'are'} in. To finish by ${ends}, the ${left === 1 ? 'last pick' : `last ${left} picks`} can take ${p.each < 60 ? 'less than a minute' : `about ${turnLength(p.each)}`}${left === 1 ? '' : ' each'}${p.each < 60 ? '' : ' at most'}.${speed}`,
        `If the draft isn't done by then, the site ${t.wheel === 'gymnast' ? 'spins for the rest of the picks' : `${t.wheel ? 'spins for the rest of the picks and chooses' : 'makes the rest of the picks'} from your draft lists`}.`
    ].join('\n');
}

/** One message in the league's channel: who was picked, and who is up now. */
export function turnMessage(t: TurnState, draftUrl: string, now = Date.now()): TurnMessage {
    // With fewer picks written out if it would be too long. The rest are counted.
    let message = turnWords(t, draftUrl, now, PICKS_SHOWN);
    for (let shown = PICKS_SHOWN - 1; shown > 0 && message.content.length > MOST_IN_A_MESSAGE; shown--) message = turnWords(t, draftUrl, now, shown);
    return message;
}
interface TurnMessage { content: string; allowed_mentions: { parse: string[]; users?: string[] } }

function turnWords(t: TurnState, draftUrl: string, now: number, most: number): TurnMessage {
    const room = `[draft room](<${draftUrl}>)`;
    const hidden = t.picks.length - most;
    const lines = (picks: TurnState['picks']) => (t.own_themes ? picks.slice(-most).map((p) => ownThemeLine(p, (p.n ?? 0) >= t.total - t.teams)) : pickLines(picks.slice(-most), t.wheel));
    const picks = [...(hidden > 0 ? [`${hidden} more ${hidden === 1 ? 'pick was' : 'picks were'} made before these.`] : []), ...t.picks.slice(0, Math.max(0, hidden)).flatMap((p) => (p.spun_theme ? themeLine(p, p.spun_theme) : [])), ...lines(t.picks)];
    if (t.kind === 'pace' && t.pace) return { content: paceMessage(t, t.pace, now), allowed_mentions: { parse: [] } };
    const madeBySite = t.picks.filter((p) => p.auto || p.timed_out).length;
    if (t.kind === 'done' && t.over_deadline && madeBySite > 0) {
        // The site can make dozens of picks at once then, so it says how many instead of naming them.
        const own = t.picks.filter((p) => !p.auto && !p.timed_out);
        return {
            content: [
                ...lines(own),
                `Time's up, so the site made ${madeBySite === 1 ? 'the last pick' : `the last ${madeBySite} picks${t.wheel === 'gymnast' ? '' : ', from your draft lists where it could'}`}. The draft is done! Thanks for drafting, everyone. See all the teams here: ${room}.`
            ].join('\n'),
            allowed_mentions: { parse: [] }
        };
    }
    if (t.kind === 'done') {
        return { content: [...picks, `That's the last pick, so the draft is done! Thanks for drafting, everyone. See all the teams here: ${room}.`].join('\n'), allowed_mentions: { parse: [] } };
    }
    const ends = new Date(t.ends_at!).getTime();
    // Discord shows the time in each reader's own time zone. The date is there only when it isn't today.
    const by = `<t:${Math.floor(ends / 1000)}:${easternDay(ends) === easternDay(now) ? 't' : 'f'}>`;
    // They may have spun already, before the reminder or an undone pick.
    const spunAlready = t.wheel === 'school' && (t.undone || t.kind === 'reminder');
    const choose = `${t.spin_theme ? (t.own_themes ? 'Spin the wheel' : 'Spin the wheel for the theme') : spunAlready ? 'Take your turn' : t.wheel ? 'Spin the wheel' : 'Choose your gymnast'} here: ${room}.`;
    const time = `${t.own_themes ? (t.spin_theme ? '' : `${t.n >= t.total - t.teams ? 'Your last theme is' : 'You spun'} ${plain(t.theme, 40) || 'Anyone'}. `) : t.theme ? `The theme of round ${Math.floor(t.n / t.teams) + 1} is ${plain(t.theme, 40)}. ` : ''}You have until ${by}.`;
    const twice = t.again ? ` You get two ${t.wheel || t.own_themes ? 'turns' : 'picks'} in a row.` : '';
    const last = t.picks[t.picks.length - 1];
    // The site picked for them, and they have the next pick too.
    const same = last?.by?.discord_id != null && last.by.discord_id === t.up?.discord_id;
    const news =
        t.kind === 'reminder' ? `Gentle nudge ${who(t.up)}, it's still your turn. ${choose} The site will ${t.wheel === 'gymnast' ? 'spin for you' : t.wheel || t.own_themes ? 'finish your turn for you' : t.has_list ? 'pick from your draft list' : 'pick for you'} if you don't ${t.wheel === 'gymnast' ? 'spin' : 'pick'} before ${by}`
        : t.started && !last ? `The slow draft is starting on Gymcord Fantasy! ${who(t.up)}, you're up first.${twice} ${choose} ${time}`
        : t.undone ? `The league host took back the last pick. ${who(t.up)}, you're up again.${twice} ${choose} ${time}`
        : `${t.started ? 'The slow draft is starting on Gymcord Fantasy!\n' : ''}${picks.join('\n')}${picks.length === 1 ? ' ' : '\n'}${who(t.up)}, you're up ${same ? 'again' : 'next'}.${twice} ${choose} ${time}`;
    return { content: news.trim(), allowed_mentions: { parse: [], users: t.up?.discord_id ? [t.up.discord_id] : [] } };
}

// ---- live drafts, one post per round --------------------------------------

/** What live_draft_rounds_claim() in the database returns. */
export interface RoundsState {
    channel_id: string;
    test: boolean;
    /** How many rounds the draft has. */
    total: number;
    /** The draft just began. */
    started: boolean;
    done: boolean;
    teams: number;
    /** How many picks have been posted once this is up. */
    n: number;
    rounds: {
        round: number;
        /** It was posted before, and the league host took back a pick since. */
        changed: boolean;
        /** The theme everyone shares this round. */
        theme: string | null;
        /** A wheel picks the shared themes. */
        spun: boolean;
        picks: {
            by: string | null; gymnast: string;
            /** Never there for an alias. */
            school: string | null;
            /** The site picked. */
            site: boolean;
            wheel: Wheel | null;
            /** The school the wheel landed on. */
            spun: string | null;
            /** Their own theme, where everyone spins for one. */
            theme: string | null;
            last_theme: boolean;
            /** She fits the theme. If not, nobody who fits was left. */
            fits: boolean;
        }[];
    }[];
}

/** Always on one line, so a name can't look like someone else's pick. */
const oneLine = (text: string | null, max: number) => plain(text, max).replace(/\s+/g, ' ');

/** "Jo: Avery Neff (Utah), spun Juniors". Plain names, not mentions: nobody gets a ping. */
function roundLine(p: RoundsState['rounds'][number]['picks'][number]): string {
    const gymnast = oneLine(p.gymnast, 80);
    const school = plain(p.school, 60);
    const theme = oneLine(p.theme, 40);
    const spun = p.wheel === 'school' && p.spun ? plain(p.spun, 60) : null;
    return [
        // The spin already says her school, and so does a theme that's a school.
        `${oneLine(p.by, 80) || 'A player'}: ${gymnast}${school && !spun && school !== theme ? ` (${school})` : ''}`,
        ...(spun ? [`spun ${spun}`] : []),
        ...(theme ? [p.last_theme ? `had ${theme} left${p.fits ? '' : ', but nobody fit'}` : `spun ${theme}${p.fits ? '' : ' but none were left'}`] : p.fits ? [] : ['nobody left fit the theme']),
        ...(p.site ? ['autopick'] : [])
    ].join(', ');
}

function roundTitle(r: RoundsState['rounds'][number], total: number): string {
    const first = r.picks[0];
    // If the site made the first pick, it can't tell who spun.
    const by = r.spun && first && !first.site ? `, spun by ${oneLine(first.by, 80) || 'a player'}` : '';
    return `**Round ${r.round} of ${total}${r.theme ? `: ${oneLine(r.theme, 90)}${by}` : ''}${r.changed ? ' (changed)' : ''}**`;
}

/** What's new in a live draft. Usually one message. More only when it doesn't fit in one, and then each starts with a new round if it can. `sent` is how many of the draft's picks are up after it. */
export function roundMessages(s: RoundsState, draftUrl: string): (TurnMessage & { sent: number })[] {
    const room = `[draft room](<${draftUrl}>)`;
    const before = s.rounds.length ? (s.rounds[0].round - 1) * s.teams : s.n;
    const parts = s.rounds.map((r) => ({ text: [roundTitle(r, s.total), ...r.picks.map(roundLine)].join('\n'), sent: r.round * s.teams }));
    if (s.started && !s.done) parts.unshift({ text: `The live draft is starting! Make your picks in the ${room}. After each round, everyone's picks will show up here.`, sent: before });
    if (s.done) {
        const end = `The draft is done! See all the teams in the ${room}.`;
        const last = parts.at(-1);
        if (last) last.text += `\n\n${end}`;
        else parts.push({ text: end, sent: s.n });
    }
    const messages: { content: string; sent: number }[] = [];
    let now = { content: '', sent: before };
    for (const part of parts) {
        if (now.content && now.content.length + 2 + part.text.length > MOST_IN_A_MESSAGE) {
            messages.push(now);
            now = { content: '', sent: now.sent };
        }
        for (const [i, line] of part.text.split('\n').entries()) {
            const next = now.content ? `${now.content}${i ? '\n' : '\n\n'}${line}` : line;
            if (next.length > MOST_IN_A_MESSAGE) {
                messages.push(now);
                now = { content: line, sent: now.sent };
            } else now.content = next;
        }
        now.sent = part.sent;
    }
    if (now.content) messages.push(now);
    return messages.map(({ content, sent }) => ({ content, allowed_mentions: { parse: [] }, sent }));
}
