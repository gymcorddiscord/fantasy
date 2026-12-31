/**
 * Live draft rules: whose turn it is, the clock, and what each action does to
 * the draft. Pure functions with no storage or timers, behind the
 * practice draft. A draft between real players runs the same rules in the
 * database (db/migrations/20261222_live_draft.sql, lib/useSharedDraft.ts).
 *
 * Turn order matches the autodraft (run_autodraft_internal in db/migrations).
 */
import type { DraftOrder } from './api';
import { rowsLeft, type Round } from './roundThemes';
import { HOLD_MS, type Spin, type Wheel } from './wheel';

/**
 * Offers live drafts: the option when creating a league, practice drafts and the sound credit.
 * Set it to false to stop new ones. Leagues that already chose a live draft keep their draft room.
 */
export const LIVE_DRAFTS: boolean = true;

export interface DraftTeam {
    id: number;
    /** The player's Discord username. */
    name: string;
    color1: string | null;
    color2: string | null;
    /** Its side (Versus) or pair (Duel). Null until it has one. */
    group?: number | null;
    /** Added to fill out a practice draft; not a real team in the league. */
    filler?: boolean;
}

export interface DraftPick {
    teamId: number;
    gymnastId: number;
    /** Picked by the site: the clock ran out, or the team is on autopick. */
    auto: boolean;
}

export interface DraftState {
    v: 1;
    phase: 'lobby' | 'live' | 'done';
    teams: DraftTeam[];
    order: DraftOrder;
    /** The site draws the team order when the draft starts, so the order in `teams` isn't final yet. */
    random?: boolean;
    rounds: number;
    seconds: number;
    /** Turns last hours, and the bot mentions whoever is up on Discord. */
    slow?: boolean;
    /** When a slow draft has to be over (ms). */
    finishBy?: number | null;
    /** The time for each pick that the host chose. Null: the site works it out. Missing: this database can't do that yet. */
    ownSeconds?: number | null;
    /** A wheelie draft: a wheel decides the school you pick from, or who you get. With theme rounds a round can have the other one, so ask wheelAt(). */
    wheel?: Wheel | null;
    /** Theme rounds (lib/roundThemes.ts): one row for each round. */
    themes?: Round[] | null;
    /** Whoever is first in a round spins for its theme. */
    themesSpun?: boolean;
    /** Everyone spins for a theme of their own on every turn, and gets each one once. Never together with the one above or a wheel. */
    themesOwn?: boolean;
    /** Then these are the rows in the order they were spun, one for each round or for each pick, and the newest spin. */
    themeOrder?: number[];
    themeSpin?: Spin | null;
    /** That wheel leaves out injured gymnasts and anyone who sat out last season. */
    readyOnly?: boolean;
    /** The newest spin. For the turn that's on when its `n` is the number of picks. */
    spin?: Spin | null;
    picks: DraftPick[];
    /** When the current turn ends (ms). Null while paused or not started. */
    endsAt: number | null;
    /** Time left on the clock when the draft was paused. */
    pausedMs: number | null;
    /** The database paused it because nobody had the room open. Any player can resume it. */
    autoPaused?: boolean;
    /** The viewer's ranked list. Drafted gymnasts are dropped from it as they go. */
    list: number[];
    /** Pick for the viewer from their list without waiting for the clock. */
    autopick: boolean;
}

export type DraftAction =
    | { type: 'settings'; patch: Partial<Pick<DraftState, 'order' | 'random' | 'seconds' | 'teams' | 'wheel' | 'readyOnly'>> }
    | { type: 'start'; at: number; teams?: DraftTeam[] }
    | { type: 'pick'; n: number; gymnastId: number; auto: boolean; at: number }
    | { type: 'spin'; spin: Spin; auto: boolean; at: number; pressed?: boolean }
    | { type: 'theme'; row: number; at: number; spun?: Pick<Spin, 'ring' | 'hold' | 'luck'>; pressed?: boolean }
    /** Pressing Spin, before letting go. */
    | { type: 'hold' }
    | { type: 'pickMany'; picks: DraftPick[]; themeOrder?: number[]; at: number }
    | { type: 'pause'; at: number }
    | { type: 'resume'; at: number }
    | { type: 'undo' }
    | { type: 'list'; list: number[] }
    | { type: 'autopick'; on: boolean }
    | { type: 'reset'; state: DraftState };

/** Added to the clock for a spin, the same as in the database. */
export const SPIN_EXTRA_MS = 7000;
/** Pressing the button gives the whole time for holding it, so letting go takes back what's left of that. */
const extra = (pressed: boolean | undefined, hold: number | null | undefined) => SPIN_EXTRA_MS - (pressed ? HOLD_MS - (hold ?? 0) : 0);

/** A theme's spin, played like any other. `before` is what was drawn before it, and "schools" are rows here. */
export const themeSpin = (s: Pick<DraftState, 'teams' | 'order' | 'themes' | 'themesOwn'>, before: number[], row: number, at: number, spun?: Pick<Spin, 'ring' | 'hold' | 'luck'>): Spin => {
    const n = before.length * (s.themesOwn ? 1 : s.teams.length);
    const options = rowsLeft({ ...s, themeOrder: before, phase: 'live' }, n);
    return { n, teamId: teamForPick(s, n)?.id ?? null, schoolId: row, gymnastId: null, options, choices: options.length, ...spun, at };
};

/** The same things in a random order. */
export function shuffled<T>(items: T[]): T[] {
    const next = [...items];
    for (let i = next.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [next[i], next[j]] = [next[j], next[i]];
    }
    return next;
}

export function totalPicks(s: Pick<DraftState, 'teams' | 'rounds'>): number {
    return s.teams.length * s.rounds;
}

/** Index (into the draft order) of the team making pick `n`, counting from 0. */
export function seatForPick(n: number, teamCount: number, order: DraftOrder): number {
    const round = Math.floor(n / teamCount);
    const i = n % teamCount;
    if (order === 'snake') return round % 2 === 1 ? teamCount - 1 - i : i;
    if (order === 'rotating') return (i + round) % teamCount;
    return i;
}

export function teamForPick(s: Pick<DraftState, 'teams' | 'order'>, n: number): DraftTeam {
    return s.teams[seatForPick(n, s.teams.length, s.order)];
}

/** How many picks until `teamId` is up (0 = on the clock now), or null if they have no turns left. */
export function picksUntil(s: DraftState, teamId: number): number | null {
    for (let n = s.picks.length; n < totalPicks(s); n++) {
        if (teamForPick(s, n).id === teamId) return n - s.picks.length;
    }
    return null;
}

/** A team's last theme is the only one left, so nobody spins for it. The database does the same. */
export function lastTheme(s: DraftState): DraftState {
    const n = s.picks.length;
    if (!s.themesOwn || !s.themes || s.phase !== 'live' || (s.themeOrder ?? []).length !== n) return s;
    const left = rowsLeft(s, n);
    return left.length === 1 ? { ...s, themeOrder: [...(s.themeOrder ?? []), left[0]] } : s;
}

function addPicks(s: DraftState, picks: DraftPick[], at: number): DraftState {
    const taken = new Set(picks.map((p) => p.gymnastId));
    const all = [...s.picks, ...picks];
    const done = all.length >= totalPicks(s);
    return lastTheme({
        ...s,
        picks: all,
        list: s.list.filter((id) => !taken.has(id)),
        phase: done ? 'done' : 'live',
        // A pick made while paused leaves the draft paused, with a full clock for the next team.
        endsAt: done || s.pausedMs != null ? null : at + s.seconds * 1000,
        pausedMs: done || s.pausedMs == null ? null : s.seconds * 1000
    });
}

export function draftReducer(s: DraftState, a: DraftAction): DraftState {
    switch (a.type) {
        case 'settings':
            return s.phase === 'lobby' ? { ...s, ...a.patch } : s;
        case 'start':
            return s.phase === 'lobby' ? lastTheme({ ...s, phase: 'live', teams: a.teams ?? s.teams, picks: [], spin: null, themeOrder: [], themeSpin: null, endsAt: a.at + s.seconds * 1000, pausedMs: null }) : s;
        case 'pick':
            // `n` guards against two picks landing on one turn (a tap just as the clock runs out).
            if (s.phase !== 'live' || a.n !== s.picks.length || s.picks.some((p) => p.gymnastId === a.gymnastId)) return s;
            return addPicks(s, [{ teamId: teamForPick(s, a.n).id, gymnastId: a.gymnastId, auto: a.auto }], a.at);
        case 'spin': {
            // One spin a turn: undoing the pick keeps it.
            if (s.phase !== 'live' || s.pausedMs != null || a.spin.n !== s.picks.length || s.spin?.n === a.spin.n) return s;
            // Watching the wheel doesn't cost anyone time: yours for a school, the next player's for a gymnast.
            const later = (d: DraftState): DraftState => ({ ...d, spin: a.spin, endsAt: d.endsAt == null ? null : d.endsAt + extra(a.pressed && a.spin.gymnastId == null, a.spin.hold) });
            return later(a.spin.gymnastId == null ? s : addPicks(s, [{ teamId: teamForPick(s, a.spin.n).id, gymnastId: a.spin.gymnastId, auto: a.auto }], a.at));
        }
        case 'theme': {
            // One theme a round, or a turn when everyone spins for their own, and each one once. Undoing a pick keeps it.
            const order = s.themeOrder ?? [];
            if (s.phase !== 'live' || s.pausedMs != null || !rowsLeft(s, s.picks.length).includes(a.row) || order.length !== (s.themesOwn ? s.picks.length : Math.floor(s.picks.length / s.teams.length))) return s;
            return { ...s, themeOrder: [...order, a.row], themeSpin: themeSpin(s, order, a.row, a.at, a.spun), endsAt: s.endsAt == null ? null : s.endsAt + extra(a.pressed, a.spun?.hold) };
        }
        case 'hold':
            return s.phase === 'live' && s.endsAt != null ? { ...s, endsAt: s.endsAt + HOLD_MS } : s;
        case 'pickMany':
            return s.phase === 'live' && a.picks.length > 0 ? addPicks({ ...s, ...(a.themeOrder && { themeOrder: a.themeOrder }) }, a.picks, a.at) : s;
        case 'pause':
            return s.phase === 'live' && s.endsAt != null ? { ...s, pausedMs: Math.max(1000, s.endsAt - a.at), endsAt: null } : s;
        case 'resume':
            return s.phase === 'live' && s.pausedMs != null ? { ...s, endsAt: a.at + s.pausedMs, pausedMs: null } : s;
        case 'undo':
            if (s.picks.length === 0) return s;
            // Paused, so the host can sort out what happened before the clock runs again.
            return { ...s, phase: 'live', picks: s.picks.slice(0, -1), endsAt: null, pausedMs: s.seconds * 1000 };
        case 'list':
            return { ...s, list: a.list };
        case 'autopick':
            return { ...s, autopick: a.on };
        case 'reset':
            return a.state;
    }
}

/** First free gymnast on the ranked list, else the first free one in `fallback`. */
export function bestAvailable(list: number[], fallback: number[], taken: Set<number>): number | null {
    return list.find((id) => !taken.has(id)) ?? fallback.find((id) => !taken.has(id)) ?? null;
}
