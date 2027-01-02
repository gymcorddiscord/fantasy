import type { League, LeagueMembership } from './api';
import { formatLock, lockAt, seasonFor } from './season';
import { NOTICE } from './slowDraft';

/** A league that drafts on the site (autodraft or live draft) and hasn't yet: nobody has a team. */
export function isPreDraft(league: Pick<League, 'draftStyle' | 'autodraftCompletedAt'> | null | undefined): boolean {
    return Boolean(league && league.draftStyle !== 'previously_drafted' && !league.autodraftCompletedAt);
}

/** A league its host made for one team, their own. Nobody else can join. */
export const justYou = (m: Pick<LeagueMembership, 'isPlaying' | 'league'>) => m.isPlaying && m.league.maxTeams === 1;

/** You host it, whether you play in it or not. */
export const isHostOf = (m: Pick<LeagueMembership, 'userId' | 'league'>) => m.league.commissionerId === m.userId;

/** At least two teams that have drafted, so there's something to add up (pages/AllTeams.tsx). */
export const hasSeveralTeams = (all: LeagueMembership[]) => all.filter((m) => m.isPlaying && !isPreDraft(m.league)).length > 1;

/** You host it, nobody else is in it, and it hasn't drafted yet. A league that drafted somewhere else counts until its first week locks. */
export function needsPlayers(m: LeagueMembership, now: Date): boolean {
    return m.alone && !justYou(m) && isHostOf(m) && (isPreDraft(m.league) || (m.league.draftStyle === 'previously_drafted' && now.getTime() < lockAt(seasonFor(now), m.league.firstWeek).getTime()));
}

/** The league switcher's groups, in the order they show. Each group keeps its order. `myTurn` and `drafting` say whose draft is happening now. A league is in one group only. */
export function groupLeagues(memberships: LeagueMembership[], now: Date, drafting: (m: LeagueMembership) => boolean, myTurn: (m: LeagueMembership) => boolean): { turn: LeagueMembership[]; live: LeagueMembership[]; empty: LeagueMembership[]; undrafted: LeagueMembership[]; drafted: LeagueMembership[] } {
    const waiting = memberships.filter((m) => !drafting(m));
    const others = waiting.filter((m) => !needsPlayers(m, now));
    return { turn: memberships.filter(myTurn), live: memberships.filter((m) => drafting(m) && !myTurn(m)), empty: waiting.filter((m) => needsPlayers(m, now)), undrafted: others.filter((m) => isPreDraft(m.league)), drafted: others.filter((m) => !isPreDraft(m.league)) };
}

/** The headings of those groups. */
export const MY_TURN = 'Your turn';
export const DRAFTING = 'Draft in progress';
export const EMPTY = 'Needs players';
export const UNDRAFTED = 'Draft upcoming';
export const DRAFTED = 'Drafted';

/** The draft's date over its time, short enough to sit beside a team name: "Jan 5" and "8 PM", in the viewer's time zone. */
export function draftDayTime(league: Pick<League, 'autodraftStartAt' | 'startWhenFull'>, now: Date): { day: string; time: string } {
    if (!league.autodraftStartAt) return league.startWhenFull ? { day: 'When', time: 'full' } : { day: 'No date', time: 'yet' };
    const start = new Date(league.autodraftStartAt);
    return {
        day: start.toDateString() === now.toDateString() ? 'Today' : new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(start),
        time: new Intl.DateTimeFormat('en-US', { hour: 'numeric', ...(start.getMinutes() ? { minute: '2-digit' } : {}) }).format(start)
    };
}

/** The page a league opens on: the Draft tab while the draft is still ahead, else Lineups. */
export function leagueStartPage(m: Pick<LeagueMembership, 'id' | 'isPlaying' | 'league'>): string {
    return !m.isPlaying || isPreDraft(m.league) ? `/leagues/${m.id}` : `/leagues/${m.id}/lineups`;
}

/** One short sentence on when the draft happens, in the viewer's time zone. */
export function draftWhen(league: Pick<League, 'draftStyle' | 'autodraftStartAt' | 'slowDraft' | 'startWhenFull'>, at: Date): string {
    if (!league.autodraftStartAt && league.startWhenFull) return `The slow draft starts ${NOTICE} minutes after the last spot is taken.`;
    if (!league.autodraftStartAt) return "The league host hasn't set a draft time yet.";
    const start = new Date(league.autodraftStartAt);
    const due = start.getTime() <= at.getTime();
    if (league.slowDraft) return due ? 'The slow draft is on. The bot tags you on Discord when it’s your turn.' : `The slow draft starts ${formatLock(start)}.`;
    if (league.draftStyle === 'live') return due ? "It's draft time. Your league host starts the live draft." : `The live draft is ${formatLock(start)}.`;
    return due ? 'The autodraft is running now. Check back in a few minutes.' : `The autodraft runs ${formatLock(start)}.`;
}

// Teams drafted longer ago than this have moved on.
const SHOW_FOR_MS = 14 * 24 * 60 * 60 * 1000;
export const justDrafted = (league: League, now: Date) => league.autodraftCompletedAt !== null && now.getTime() - new Date(league.autodraftCompletedAt).getTime() < SHOW_FOR_MS;
