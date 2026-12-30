import { api, GYMNAST_SELECT, toGymnast, type Gymnast, type League, type NcaaTeam } from './api';
import { formatWhen } from './season';
import { supabase } from './supabase';
import type { Held } from './useSharedDraft';
import type { Spin, Wheel } from './wheel';

/**
 * Wheelie trades: a team spins for a school, or for a gymnast, before it can add anyone. The database draws,
 * keeps the spin until waivers run, and turns down anyone it didn't land on (db/migrations/20270425_trade_wheel.sql).
 */

/** The wheel for new gymnasts, if the league has one. A league that drafted here with a wheel keeps spinning. */
export function tradeWheel(l: Pick<League, 'tradeMode' | 'draftStyle' | 'tradeWheel' | 'draftWheel' | 'roundThemes'>): Wheel | null {
    // With theme rounds, a replacement only has to fit the theme of her round.
    if (l.tradeMode === 'none' || l.roundThemes) return null;
    return l.draftStyle === 'previously_drafted' ? l.tradeWheel : l.draftWheel;
}

/** Who a trade wheel leaves out. In a league that drafted elsewhere nobody chose, so its gymnast wheel is like a new one here. The database does the same. */
export const tradeReady = (l: Pick<League, 'draftWheel' | 'wheelReadyOnly'>, wheel: Wheel) => (l.draftWheel ? l.wheelReadyOnly : wheel === 'gymnast');

export interface TradeSpin extends Spin {
    school: NcaaTeam;
    /** Only on a gymnast wheel. */
    gymnast: Gymnast | null;
    /** It got someone, so there's nothing left to do with it. */
    used: boolean;
    /** When the team can spin again. */
    until: Date;
}

async function toSpin(row: any): Promise<TradeSpin | null> {
    if (!row) return null;
    const [gymnast, { teams }] = await Promise.all([
        row.gymnast === null
            ? null
            : supabase.from('gymnasts').select(GYMNAST_SELECT).eq('id', row.gymnast).single().then(({ data, error }) => {
                  if (error) throw error;
                  return toGymnast(data);
              }),
        row.gymnast === null ? api.ncaaTeams() : { teams: [] }
    ]);
    const school = gymnast?.team ?? teams.find((t) => t.id === row.school);
    if (!school) throw new Error('That school didn’t load. Refresh the page.');
    return { n: row.id, teamId: row.team, schoolId: row.school, gymnastId: row.gymnast, options: row.options, choices: row.choices, ring: row.gymnast === null ? row.options : row.ring ?? undefined, hold: row.hold, luck: row.luck, at: Date.now() - row.ago, school, gymnast, used: row.used, until: new Date(row.until) };
}

/** Your own spin, if you have one that still counts. Nobody else can see it. */
export async function fetchTradeSpin(memberId: number): Promise<TradeSpin | null> {
    const { data, error } = await supabase.rpc('my_trade_spin', { p_member: memberId });
    if (error) throw error;
    return toSpin(data);
}

/** Pressing the button: what's on the wheel, in the order it goes by. Null when you already have a spin, from another device for example. */
export async function holdForTrade(memberId: number): Promise<Held | null> {
    const { data, error } = await supabase.rpc('trade_spin_hold', { p_member: memberId });
    if (error) throw error;
    return data.spun ? null : data;
}

/** Letting go after this long (ms), or gives back the spin you already have. */
export async function spinForTrade(memberId: number, hold?: number): Promise<TradeSpin> {
    const { data, error } = await supabase.rpc('spin_for_trade', { p_member: memberId, p_hold: hold === undefined ? null : Math.round(hold) });
    if (error) throw error;
    return (await toSpin(data))!;
}

/** The choices for a league host, for leagues that drafted somewhere else. */
export const TRADE_WHEEL_OPTIONS: { value: 'none' | Wheel; label: string }[] = [
    { value: 'none', label: 'Pick anyone in the draft pool' },
    { value: 'school', label: 'Spin for a school, then pick a gymnast' },
    { value: 'gymnast', label: 'Spin for a gymnast' }
];

/** How long a spin lasts: "Each team gets one spin per waiver run". */
export const perSpin = (waivers: boolean) => (waivers ? 'one spin per waiver run' : 'one spin a week');

/** The rule in a sentence or two, for League info. The bot has its own copy in discord-league/message.ts. */
export const tradeWheelRule = (wheel: Wheel, waivers: boolean) =>
    `${wheel === 'school' ? 'To add someone, spin the wheel for a school and pick a gymnast from there.' : 'To add someone, spin the wheel for a gymnast.'} Each team gets ${perSpin(waivers)}, and it’s good for one gymnast.`;

/** What the player reads with their spin. `asking` is for a request to the league host, which a waiver league can have too. `listed` is when she's on the trade list. */
export function spinHelp(wheel: Wheel, spin: TradeSpin | null, waivers: boolean, asking = !waivers, listed = false): string {
    const end = waivers ? 'waivers run' : 'lineups lock';
    if (!spin) return `${wheel === 'school' ? 'Spin for a school, then pick a gymnast from there.' : 'Spin to see who you can add.'} You get one spin until ${end}.`;
    if (spin.used) return `You already got a gymnast with this spin. You can spin again after ${end}, ${formatWhen(spin.until)}.`;
    if (spin.gymnast && listed) return 'She’s on your list. When waivers run, she’s yours unless a team ahead of you gets her first.';
    if (spin.gymnast) return !asking ? 'Add her to your list. When waivers run, she’s yours unless a team ahead of you gets her first.' : 'Ask your league host for her, or keep your team as it is.';
    return !asking ? 'List as many of its gymnasts as you like. When waivers run, you get the first one that goes through.' : 'Ask your league host for one of its gymnasts.';
}

export const spunName = (spin: TradeSpin) => (spin.gymnast ? `${spin.gymnast.firstName} ${spin.gymnast.lastName}` : spin.school.shortName);
