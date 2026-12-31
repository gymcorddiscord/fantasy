import { GYMNAST_SELECT, toGymnast, type Gymnast, type League, type NcaaTeam } from './api';
import { formatWhen } from './season';
import { supabase } from './supabase';
import type { Held } from './useSharedDraft';
import type { Spin } from './wheel';

/**
 * Wheelie trades: a team spins for a gymnast before it can add anyone. The database draws, keeps the spin until
 * waivers run, and turns down anyone it didn't land on (db/migrations/20270425_trade_wheel.sql).
 * A school wheel doesn't spin for trades. There a replacement comes from the same school (lib/sameSchool.ts).
 */

/** Whether teams spin for new gymnasts. A league that drafted here with a gymnast wheel keeps spinning. With theme rounds, a replacement only has to fit the theme of her round. */
export const spinsForTrades = (l: Pick<League, 'tradeMode' | 'draftStyle' | 'tradeWheel' | 'draftWheel' | 'roundThemes'>) =>
    l.tradeMode !== 'none' && !l.roundThemes && (l.draftStyle === 'previously_drafted' ? l.tradeWheel : l.draftWheel) === 'gymnast';

/** Whether the wheel leaves out injured gymnasts and anyone who sat out. In a league that drafted elsewhere nobody chose, so it's like a new one here. The database does the same. */
export const tradeReady = (l: Pick<League, 'draftWheel' | 'wheelReadyOnly'>) => (l.draftWheel ? l.wheelReadyOnly : true);

export interface TradeSpin extends Spin {
    school: NcaaTeam;
    gymnast: Gymnast;
    /** It got someone, so there's nothing left to do with it. */
    used: boolean;
    /** When the team can spin again. */
    until: Date;
}

async function toSpin(row: any): Promise<TradeSpin | null> {
    if (!row) return null;
    const { data, error } = await supabase.from('gymnasts').select(GYMNAST_SELECT).eq('id', row.gymnast).single();
    if (error) throw error;
    const gymnast = toGymnast(data);
    return { n: row.id, teamId: row.team, schoolId: row.school, gymnastId: row.gymnast, options: row.options, choices: row.choices, ring: row.ring ?? undefined, hold: row.hold, luck: row.luck, at: Date.now() - row.ago, school: gymnast.team, gymnast, used: row.used, until: new Date(row.until) };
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
export const TRADE_WHEEL_OPTIONS: { value: 'none' | 'school' | 'gymnast'; label: string }[] = [
    { value: 'none', label: 'Pick anyone in the draft pool' },
    { value: 'school', label: 'Pick someone from the same school as the gymnast she replaces' },
    { value: 'gymnast', label: 'Spin for a gymnast' }
];

/** How long a spin lasts: "Each team gets one spin per waiver run". */
export const perSpin = (waivers: boolean) => (waivers ? 'one spin per waiver run' : 'one spin a week');

/** The rule in a sentence or two, for League info. The bot has its own copy in discord-league/message.ts. */
export const tradeWheelRule = (waivers: boolean) =>
    `To add someone, spin the wheel for a gymnast. Each team gets ${perSpin(waivers)}, and it’s good for one gymnast.`;

/** What the player reads with their spin. `asking` is for a request to the league host, which a waiver league can have too. `listed` is when she's on the trade list. */
export function spinHelp(spin: TradeSpin | null, waivers: boolean, asking = !waivers, listed = false): string {
    const end = waivers ? 'waivers run' : 'lineups lock';
    if (!spin) return `Spin to see who you can add. You get one spin until ${end}.`;
    if (spin.used) return `You already got a gymnast with this spin. You can spin again after ${end}, ${formatWhen(spin.until)}.`;
    if (listed) return 'She’s on your list. When waivers run, she’s yours unless a team ahead of you gets her first.';
    return !asking ? 'Add her to your list. When waivers run, she’s yours unless a team ahead of you gets her first.' : 'Ask your league host for her, or keep your team as it is.';
}

export const spunName = (spin: TradeSpin) => `${spin.gymnast.firstName} ${spin.gymnast.lastName}`;
