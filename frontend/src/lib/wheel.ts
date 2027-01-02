import { useEffect, useState } from 'react';
import { AVERAGES_SEASON, type Gymnast, type NcaaTeam } from './api';

/**
 * Wheelie drafts: a live or slow draft where a wheel decides which school you pick from, or who you get.
 * In a real draft the database draws (db/migrations/20270405_wheel_drafts.sql) before any wheel turns, and the
 * page only plays it. A practice draft draws here.
 */
export type Wheel = 'school' | 'gymnast';

export interface Spin {
    /** The pick it's for, counting from 0. */
    n: number;
    teamId: number | null;
    schoolId: number;
    /** Only on a gymnast wheel. */
    gymnastId: number | null;
    /** The schools on the wheel. Empty on a gymnast wheel, which has too many to send. */
    options: number[];
    /** How many schools or gymnasts were on it. */
    choices: number;
    /** What went by at the arrow, in order: schools, gymnasts or rows of themes. Missing for a spin from before people could hold the button. */
    ring?: number[];
    /** How long the button was held (ms), and how many places luck moved the wheel on after that. */
    hold?: number | null;
    luck?: number | null;
    /** When it was spun, by this device's clock (ms). */
    at: number;
}

/** The choices for a league host, the same when creating a league and before the draft. */
/** Spinning for a theme on every turn goes in the same list, though it's saved apart (leagues.themes_own). */
export const OWN_THEME = { value: 'theme' as const, label: 'Spin for a theme, then pick a gymnast' };
export const OWN_THEME_SHORT = 'Spin a wheel for a theme';
export const WHEEL_OPTIONS: { value: 'none' | Wheel; label: string }[] = [
    { value: 'none', label: 'Pick anyone in the draft pool' },
    { value: 'school', label: 'Spin for a school, then pick a gymnast' },
    { value: 'gymnast', label: 'Spin for a gymnast' }
];

/** What a wheelie draft is, the same words everywhere. The bot has its own copy in discord-league/message.ts. */
export const WHEEL_RULE: Record<Wheel, string> = {
    school: 'On your turn, spin the wheel to get a school. Then pick any gymnast who’s left there.',
    gymnast: 'On your turn, spin the wheel. The gymnast it lands on joins your team.'
};

/** With theme rounds, when the wheel isn't the same in every round. */
export const WHEEL_MIXED = 'On your turn, spin the wheel. In some rounds it gives you a school to pick from, and in others it gives you a gymnast.';

/**
 * A gymnast wheel without injured gymnasts and anyone who sat out last season. New ones start like that, until the host changes it.
 * A school wheel only skips schools where nobody else is left. People can pick anyone at the school it lands on.
 */
export const readyOnly = (league: { draftWheel?: Wheel | null; wheelReadyOnly?: boolean }) => Boolean(league.draftWheel === 'gymnast' && league.wheelReadyOnly);

/** The host's choice, for a checkbox or a switch. */
export const LEAVE_OUT = `Leave out injured gymnasts and anyone who sat out ${AVERAGES_SEASON}`;

/** Who isn't on that wheel, the same words everywhere. */
export const WHEEL_LEAVES_OUT = `Injured gymnasts and anyone who sat out ${AVERAGES_SEASON} are left out. Healthy freshmen stay in.`;

/** The same, short enough for a row of rules. */
export const WHEEL_SHORT: Record<Wheel, string> = { school: 'Spin a wheel for a school', gymnast: 'Spin a wheel for a gymnast' };

/** What happens to someone who isn't there. Without a wheel, the site picks from their draft list. */
export const missedTurn = (wheel: Wheel | null | undefined) =>
    wheel === 'gymnast' ? 'the site spins for you' : wheel ? 'the site spins for you and picks from your draft list' : 'the site picks from your draft list';

/** The switch for someone who'd rather not take their own turns, the same words before and during the draft. */
export const autopickLabel = (wheel: Wheel | null | undefined) => (wheel === 'gymnast' ? 'Spin for me when my turn starts' : 'Autopick when my turn starts');

/** What the site does on your turns while it's on. */
export const autopickDoes = (wheel: Wheel | null | undefined) => (wheel === 'gymnast' ? 'spins' : wheel ? 'spins and picks from your draft list' : 'picks from your draft list');

/** What that switch does. It doesn't wait for the clock, which people couldn't tell from its name. */
export const autopickNote = (wheel: Wheel | null | undefined) =>
    `The site ${autopickDoes(wheel)} as soon as each of your turns starts, without waiting for your time to run out. You can turn this off anytime.`;

/** Holding Spin longer than this doesn't do more (ms). */
export const HOLD_MS = 8000;
/** How long the wheel turns after letting go, and how long it then shows where it landed (ms). The database adds 7 seconds to the clock for it. */
export const TURN_MS = 4000;
export const LANDED_MS = 2500;
/** A spin older than this was over before this page heard about it, so it doesn't turn again. */
const FRESH_MS = 10_000;

/** How far the wheel has gone after being held this long (ms), in places. It speeds up as you hold. wheel_held() in the database does the same. */
export const held = (ms: number) => (4.6 * ms) / 1000 + 0.4 * (ms / 1000) ** 2;

/**
 * How a spin looks after letting go: where it stops (`to`, counted in places from the press) and what goes by.
 * Every wheel turns about as far, so none of them is a blur: about 54 places, and up to 8 more after a long hold.
 * A small wheel goes around a few times. On a big one, part of the list is passed over out of sight, after `cut`.
 * `at` says who is at a place, and at `to` it's always the one the database says.
 */
export function pathOf(size: number, winner: number, hold: number) {
    const from = Math.round(held(hold));
    const target = from + 54 + Math.round(hold / 1000);
    const off = mod(winner - target, size);
    const to = size > 26 ? target : target + (off > size / 2 ? off - size : off);
    const cut = from + 16;
    const skip = to - winner;
    return { to, at: (i: number) => mod(i < cut ? i : i - skip, size) };
}
const mod = (k: number, n: number) => ((k % n) + n) % n;

/** Someone pressing the button in a practice draft. In a real one the database does this, and keeps the luck to itself: live_draft_hold(). */
export interface Press {
    ring: number[];
    luck: number;
}
/** Everyone on it in a new order, 120 at most, and the luck: up to 20 places either way, and about two thirds of a smaller wheel. `even` can reach every place: a wheel of your own themes, spun on every turn. */
export function pressWheel(ids: number[], even = false): Press {
    const ring = shuffle(ids).slice(0, 120);
    const width = even ? Math.max(ring.length, 1) : Math.min(41, Math.max(Math.ceil((ring.length * 2) / 3), Math.min(ring.length, 5), 1));
    return { ring, luck: Math.floor(Math.random() * width) - Math.floor((width - 1) / 2) };
}
/** Letting go after this long. Without a time, someone else's: any short one. */
export function letGo({ ring, luck }: Press, hold = Math.floor(Math.random() * 3000)) {
    const size = ring.length;
    return { won: ring[mod(Math.round(held(hold)) + luck, size)], ring, hold, luck };
}
function shuffle<T>(xs: T[]): T[] {
    const next = [...xs];
    for (let i = next.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [next[i], next[j]] = [next[j], next[i]];
    }
    return next;
}

const keyOf = (s: Spin) => `${s.n}:${s.schoolId}:${s.gymnastId}`;

export interface SpinShow {
    spin: Spin;
    /** False while the wheel is still turning. */
    landed: boolean;
    /** When it started turning on this page. */
    from: number;
}

/** Plays each new spin once: turning, landed, then null again. `on` is false when the pick has already been made, so there's nothing to wait for. */
export function useSpinShow(spin: Spin | null | undefined, on: boolean, fresh = FRESH_MS): SpinShow | null {
    const [seen, setSeen] = useState(() => (spin && Date.now() - spin.at > Math.max(fresh, FRESH_MS) ? keyOf(spin) : null));
    const [show, setShow] = useState<SpinShow | null>(null);
    // While drawing the page, not after it, so where it lands never shows for a moment before the wheel turns.
    if (spin && !show && keyOf(spin) !== seen) {
        setSeen(keyOf(spin));
        if (on && Date.now() - spin.at < fresh) setShow({ spin, landed: still(), from: Date.now() });
    }
    useEffect(() => {
        if (!show) return;
        const id = window.setTimeout(() => setShow(show.landed ? null : { ...show, landed: true }), show.landed ? LANDED_MS : Math.max(0, show.from + TURN_MS - Date.now()));
        return () => window.clearTimeout(id);
    }, [show]);
    return show;
}

const LESS = 'gymcord-less-motion';
function own(): string | null {
    try {
        return localStorage.getItem(LESS);
    } catch {
        return null; // Then it goes by the device.
    }
}
/** They ticked the box. The wheel still shows then, so they can untick it. */
export const chosenStill = () => own() === 'on';
/** Nothing turns: the device asks for less motion, or they ticked "Less motion" under the wheel. Their own choice on this device wins. */
export function still(): boolean {
    const mine = own();
    if (mine) return mine === 'on';
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
export function saveStill(on: boolean) {
    try {
        localStorage.setItem(LESS, on ? 'on' : 'off');
    } catch {
        // Not remembered.
    }
}

/** Injured, or on a roster last season without a score from it. Freshmen weren't on one. wheel_sits_out() in the database says the same. */
export const sitsOut = (g: Pick<Gymnast, 'injuryStatus' | 'classYear' | 'eventAverages'>) =>
    (g.injuryStatus ?? 'healthy') !== 'healthy' ||
    (!/^(R-)?FR$/i.test(g.classYear ?? '') && [g.eventAverages.vault, g.eventAverages.bars, g.eventAverages.beam, g.eventAverages.floor].every((x) => x == null));

/** Who can come up: everyone given, without anyone who sits out while there's someone else. When the host lets them in, only anyone out for the season is left out. The database does the same. */
export function onWheel(free: Gymnast[], ready: boolean): Gymnast[] {
    const well = free.filter((g) => (ready ? !sitsOut(g) : g.injuryStatus !== 'long_term'));
    return well.length > 0 ? well : free;
}

/** Each school once, from A to Z. */
export function schoolsOf(gymnasts: Gymnast[]): NcaaTeam[] {
    return [...new Map(gymnasts.map((g) => [g.team.id, g.team])).values()].sort((a, b) => a.shortName.localeCompare(b.shortName));
}

/** What a team's wheel can land on in a practice draft: schools, or gymnasts. */
export function wheelChoices(wheel: Wheel, free: Gymnast[], ready: boolean): number[] {
    const on = onWheel(free, ready);
    return wheel === 'gymnast' ? on.map((g) => g.id) : schoolsOf(on).map((t) => t.id);
}

/** A practice draft's own spin. Before the button is pressed, everyone has the same chance. */
export function practiceSpin(wheel: Wheel, n: number, teamId: number, free: Gymnast[], ready: boolean, press?: Press | null, hold?: number): Spin | null {
    const choices = wheelChoices(wheel, free, ready);
    if (choices.length === 0) return null;
    const { won, ...spun } = letGo(press ?? pressWheel(choices), hold);
    const on = { n, teamId, choices: choices.length, ...spun, at: Date.now() };
    if (wheel === 'gymnast') return { ...on, schoolId: free.find((g) => g.id === won)!.team.id, gymnastId: won, options: [] };
    return { ...on, schoolId: won, gymnastId: null, options: spun.ring };
}
