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
    /** When it was spun, by this device's clock (ms). */
    at: number;
}

/** The choices for a league host, the same when creating a league and before the draft. */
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

/** How long the wheel turns, and how long it then shows where it landed (ms). The database adds 6 seconds to the clock for it. */
export const TURN_MS = 4500;
export const LANDED_MS = 1300;
/** A spin older than this was over before this page heard about it, so it doesn't turn again. */
const FRESH_MS = 9000;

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
    const [seen, setSeen] = useState(() => (spin && Date.now() - spin.at > FRESH_MS ? keyOf(spin) : null));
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

export const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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

/** A practice draft's own spin. Every school (or gymnast) has the same chance. */
export function practiceSpin(wheel: Wheel, n: number, teamId: number, free: Gymnast[], ready: boolean): Spin | null {
    const wheelOf = onWheel(free, ready);
    if (wheelOf.length === 0) return null;
    const one = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
    if (wheel === 'gymnast') {
        const g = one(wheelOf);
        return { n, teamId, schoolId: g.team.id, gymnastId: g.id, options: [], choices: wheelOf.length, at: Date.now() };
    }
    const options = schoolsOf(wheelOf).map((t) => t.id);
    return { n, teamId, schoolId: one(options), gymnastId: null, options, choices: options.length, at: Date.now() };
}
