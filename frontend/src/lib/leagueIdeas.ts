import { PoolLimit, partsOf, poolLabel, schoolName } from './draftPool';
import type { LeagueFormat } from './groups';
import { kindName } from './kinds';
import { nameFits } from './names';

const FORMAT_WORD: Record<LeagueFormat, string> = { solo: '', versus: 'Versus', duel: 'Duel' };

/** What the host has chosen so far. `wheelie`: any wheel spins in the draft, also one that only picks each round's theme. */
export interface LeaguePlan {
    way: 'auto' | 'live' | 'slow' | 'own';
    limit?: PoolLimit;
    format?: LeagueFormat;
    wheelie?: boolean;
    themed?: boolean;
    oneOfEach?: boolean;
    aliases?: boolean;
    hardMode?: boolean;
    /** A slow draft with little time before its deadline (isQuicklySlow). It's called Quickly Slow then. */
    quickly?: boolean;
}

/** Capitals, spaces and punctuation don't make a name different. */
const key = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}+]/gu, '');

/** The schools the way hosts write them: "SEC", "SEC + ACC", "D2/D3", or '' when there are too many to name. */
function schoolWords(schools: string[]): string {
    if (schools.length === 0 || schools.length > 2) return '';
    const divisions = schools.every((x) => x.startsWith('division:'));
    return schools.map((x) => (x.startsWith('division:') ? `D${x.length - 'division:'.length}` : schoolName(x))).join(divisions ? '/' : ' + ');
}

/** The types the same way: "Freshmen", "5th Years + Transfers", or '' when there are too many to name. */
const typeWords = (kinds: string[]) => (kinds.length > 2 ? '' : kinds.map((k) => kindName(k).replace(/^From /, '').replace('Stayed in-state for college', 'Homegrown').replace(/(^| )[a-z]/g, (c) => c.toUpperCase())).join(' + '));

/**
 * Names for a new league. The first says what kind of draft it has: "Themed Wheelie", or "Themed Wheelie 2" when that's taken.
 * The rest play with the same rules, for "Another idea". `used` are the names of all leagues.
 */
export function nameIdeas(plan: LeaguePlan, used: string[] = []): string[] {
    const { way, wheelie, themed, oneOfEach, aliases, hardMode, quickly, format = 'solo' } = plan;
    const p = partsOf(plan.limit ?? null);
    const quick = way === 'slow' && quickly;
    const schools = schoolWords(p.schools);
    const mega = p.schools.length > 2 && p.schools.every((x) => x.startsWith('conference:'));

    const last = wheelie ? 'Wheelie' : way === 'own' ? 'League' : way === 'auto' ? 'Autodraft' : 'Draft';
    const shorter = last === 'Autodraft' ? 'Draft' : last;
    const words = {
        hard: hardMode ? 'Hard Mode' : '',
        themed: themed ? 'Themed' : '',
        types: typeWords(p.kinds),
        quick: quick ? 'Quickly Slow' : '',
        schools: schools || (mega ? 'Mega Conference' : p.only || p.schools.length > 2 || p.kinds.length > 2 ? 'Handpicked' : ''),
        leftover: p.leftovers ? 'Leftover' : '',
        onePerSchool: p.onePerSchool ? 'One and Done' : '',
        each: oneOfEach ? 'One of Each' : '',
        format: FORMAT_WORD[format],
        aliases: aliases ? 'Alias' : '',
        // Live only when nothing else says what kind of draft it is, so the name stays short.
        pace: way === 'slow' && !quick ? 'Slow' : way === 'live' && !wheelie && !themed && !oneOfEach && !aliases ? 'Live' : '',
        last
    };
    /** What goes when it doesn't all fit, first to last. Themed and the last word never do. */
    const steps: Partial<typeof words>[] = [
        {},
        { pace: '' },
        { last: shorter },
        { hard: '' },
        { format: '' },
        // "One and Done" and "One of Each" still make sense by themselves.
        { last: (p.onePerSchool || oneOfEach) && !wheelie ? '' : shorter },
        { each: '', last: shorter },
        { aliases: '' },
        { onePerSchool: '' },
        { leftover: '' },
        { schools: '' },
        { types: '' },
        { quick: '' }
    ];
    const taken = new Set(used.map(key));
    /** The name, with a number when it's taken. Nothing when that doesn't fit. */
    const free = (base: string) => {
        for (let n = 1; n <= taken.size + 1; n++) {
            const name = n > 1 ? `${base} ${n}` : base;
            if (!nameFits(name)) return undefined;
            if (!taken.has(key(name))) return name;
        }
    };
    let plain: string | undefined;
    let w = words;
    for (const step of steps) {
        w = { ...w, ...step };
        const said = Object.values(w).filter(Boolean).join(' ');
        plain ??= free(said === 'League' ? 'Gymcord League' : said);
    }

    const rules = [
        themed && wheelie && ['Theme Roulette', 'Spin the Theme'],
        themed && !wheelie && ['Theme Party', 'Theme Park'],
        wheelie && !themed && ['Wheelie Good League', 'Spin Cycle'],
        aliases && ['Secret Identities', 'Guess Who’s Who'],
        schools && [`${schools} League`, p.schools.every((x) => x.startsWith('conference:')) && `${schools} Showdown`, `Strictly ${schools}`],
        mega && ['Conference Call'],
        p.freshmen && ['Fresh Faces', 'Freshman Orientation'],
        p.onePerSchool && ['No Repeats', 'One and Done League'],
        p.leftovers && ['Hidden Gems', 'Leftover League'],
        oneOfEach && ['Mix and Match', 'One of Everything'],
        format === 'versus' && ['Pick a Side'],
        format === 'duel' && ['Dynamic Duos', 'Double Trouble'],
        hardMode && ['Trust Your Gut'],
        quick && ['Slow but Not That Slow', 'Hurry Up and Wait'],
        way === 'slow' && !quick && ['No Rush', 'Slow and Steady']
    ].filter(Boolean) as (string | false)[][];
    // One for every rule before the second one for any.
    const fits = (all: (string | false)[][]) => [0, 1, 2].flatMap((i) => all.map((r) => r[i])).flatMap((name) => (name && free(name)) || []);
    let playful = fits(rules);
    if (playful.length === 0) playful = fits([way === 'auto' ? ['On Autopilot', 'Look, No Hands'] : way === 'own' ? ['Stick the Landing', 'Chalk It Up'] : ['On the Clock', 'Blink and You Miss It']]);
    return [...new Set([plain ?? '', ...playful])];
}

/** A theme for a new league, or nothing when no rule says what it's about. A host's own list of gymnasts can be about anything. */
export function themeIdea(limit: PoolLimit): string {
    const { only, leftovers } = partsOf(limit);
    return !limit || only ? '' : leftovers ? 'Leftover league' : poolLabel(limit);
}

/** The gray example in an empty pitch. It's never saved or posted. */
export function pitchIdea(limit: PoolLimit): string {
    const p = partsOf(limit);
    return `e.g. A friendly league for people who love ${p.schools.length === 1 ? `${schoolName(p.schools[0])} gymnastics` : p.freshmen ? 'finding the next big star' : 'a good upset'}.`;
}
