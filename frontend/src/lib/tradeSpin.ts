import { GYMNAST_SELECT, toGymnast, type Gymnast, type League, type NcaaTeam } from './api';
import { formatWhen } from './season';
import { supabase } from './supabase';
import type { Held } from './useSharedDraft';
import type { Spin } from './wheel';

/**
 * Wheelie trades: a team says who it'd drop, then spins, and has to keep who it spins. The spin itself makes the trade: for the
 * trade list, or as a request to the league host. The database draws and lets nobody change it (db/migrations/20270511_keep_who_you_spin.sql).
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
    /** Who leaves for her. Null fills an open spot. */
    drop: Gymnast | null;
    /** It went to the league host, not on the trade list. */
    ask: boolean;
    /** Waiting for waivers or the host, used once she joined, gone when nobody can get her (so the team can spin again), no when the trade didn't happen. */
    state: 'waiting' | 'used' | 'gone' | 'no';
    /** For an injured gymnast, before Week 1 locks. */
    early: boolean;
    /** When the team can spin again. */
    until: Date;
}

async function toSpin(row: any): Promise<TradeSpin | null> {
    if (!row) return null;
    const { data, error } = await supabase.from('gymnasts').select(GYMNAST_SELECT).in('id', [row.gymnast, ...(row.drop ? [row.drop] : [])]);
    if (error) throw error;
    const who = data.map(toGymnast);
    const gymnast = who.find((g) => g.id === row.gymnast)!;
    return { n: row.id, teamId: row.team, schoolId: row.school, gymnastId: row.gymnast, options: row.options, choices: row.choices, ring: row.ring ?? undefined, hold: row.hold, luck: row.luck, at: Date.now() - row.ago, school: gymnast.team, gymnast, drop: who.find((g) => g.id === row.drop) ?? null, ask: row.ask, state: row.state, early: row.early, until: new Date(row.until) };
}

/** Your own spin, if you have one that still counts. Nobody else can see it. */
export async function fetchTradeSpin(memberId: number): Promise<TradeSpin | null> {
    const { data, error } = await supabase.rpc('my_trade_spin', { p_member: memberId });
    if (error) throw error;
    return toSpin(data);
}

/** What a team says before it spins. */
export interface SpinPlan {
    /** Null fills an open spot. */
    dropId: number | null;
    /** For the league host: why. Null puts the trade on the trade list. */
    reason: string | null;
}
const planned = (p: SpinPlan) => ({ p_drop: p.dropId ?? 0, p_ask: p.reason !== null, p_reason: p.reason });

/** Pressing the button: what's on the wheel, in the order it goes by. Null when you already have a spin, from another device for example. */
export async function holdForTrade(memberId: number, plan: SpinPlan): Promise<Held | null> {
    const { data, error } = await supabase.rpc('trade_spin_hold', { p_member: memberId, ...planned(plan) });
    if (error) throw error;
    return data.spun ? null : data;
}

/** Letting go after this long (ms), which makes the trade. Gives back the spin you already have if there is one. */
export async function spinForTrade(memberId: number, plan: SpinPlan, hold?: number): Promise<TradeSpin> {
    const { data, error } = await supabase.rpc('spin_for_trade', { p_member: memberId, p_hold: hold === undefined ? null : Math.round(hold), ...planned(plan) });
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

/** The rule in a few sentences, for League info. The bot has its own copy in discord-league/message.ts. */
export const tradeWheelRule = (waivers: boolean) =>
    `To add someone, pick who you’d drop, then spin the wheel for a gymnast. You have to keep who you spin. Each team gets ${perSpin(waivers)}.`;

/** Whether the team can spin now: it hasn't yet, or nobody can get the one it spun anymore. */
export const canSpin = (spin: TradeSpin | null) => !spin || spin.state === 'gone';

/** In a league with waivers and host-approved trades, both tabs use the same spin. */
export const sharedSpin = (l: Pick<League, 'tradeMode' | 'manualInjuryTrades' | 'anyReasonSwaps'>) =>
    l.tradeMode === 'waiver' && l.manualInjuryTrades ? ` Waivers and ${l.anyReasonSwaps ? 'Requests' : 'Injury trades'} share the same spin.` : '';

/** What ends a spin, so the next one can start. */
export const spinEnds = (waivers: boolean, early = false) => (early ? 'Week 1 locks' : waivers ? 'waivers run' : 'lineups lock');

export const spunName = (spin: Pick<TradeSpin, 'gymnast'>) => `${spin.gymnast.firstName} ${spin.gymnast.lastName}`;

export const nextSpin = (spin: TradeSpin, waivers: boolean) => `You can spin again after ${spinEnds(waivers, spin.early)}, ${formatWhen(spin.until)}.`;

/** What happens with the spin you have. */
export function spinHelp(spin: TradeSpin, waivers: boolean): string {
    const swap = `she joins your team${spin.drop ? ` and ${spin.drop.firstName} ${spin.drop.lastName} leaves` : ''}`;
    if (spin.state === 'gone') return 'She isn’t available anymore, so you can spin again.';
    if (spin.state === 'used') return `She’s on your team. ${nextSpin(spin, waivers)}`;
    if (spin.state === 'no') return `${spin.ask ? 'Your league host said no' : 'The trade didn’t go through'}, so she isn’t joining your team. ${nextSpin(spin, waivers)}`;
    return spin.ask ? `Your league host got your request. If they approve it, ${swap}.` : `When waivers run, ${formatWhen(spin.until)}, ${swap}.`;
}
