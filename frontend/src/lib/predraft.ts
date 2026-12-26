import type { League, LeagueMembership } from './api';
import { formatLock } from './season';

/** A league that drafts on the site (autodraft or live draft) and hasn't yet: nobody has a team. */
export function isPreDraft(league: Pick<League, 'draftStyle' | 'autodraftCompletedAt'> | null | undefined): boolean {
    return Boolean(league && league.draftStyle !== 'previously_drafted' && !league.autodraftCompletedAt);
}

/** In the league switcher, leagues still to draft get their own group, above the drafted ones. Each group keeps its order. */
export function splitByDraft(memberships: LeagueMembership[]): { undrafted: LeagueMembership[]; drafted: LeagueMembership[] } {
    return { undrafted: memberships.filter((m) => isPreDraft(m.league)), drafted: memberships.filter((m) => !isPreDraft(m.league)) };
}

/** The headings of those two groups. */
export const UNDRAFTED = 'Draft upcoming';
export const DRAFTED = 'Drafted';

/** The draft's date over its time, short enough to sit beside a team name: "Jan 5" and "8 PM", in the viewer's time zone. */
export function draftDayTime(league: Pick<League, 'autodraftStartAt'>, now: Date): { day: string; time: string } {
    if (!league.autodraftStartAt) return { day: 'No date', time: 'yet' };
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
export function draftWhen(league: Pick<League, 'draftStyle' | 'autodraftStartAt'>, at: Date): string {
    if (!league.autodraftStartAt) return "The league host hasn't set a draft time yet.";
    const start = new Date(league.autodraftStartAt);
    const due = start.getTime() <= at.getTime();
    if (league.draftStyle === 'live') return due ? "It's draft time. Your league host starts the live draft." : `The live draft is ${formatLock(start)}.`;
    return due ? 'The autodraft is running now. Check back in a few minutes.' : `The autodraft runs ${formatLock(start)}.`;
}

// Teams drafted longer ago than this have moved on.
const SHOW_FOR_MS = 14 * 24 * 60 * 60 * 1000;
export const justDrafted = (league: League, now: Date) => league.autodraftCompletedAt !== null && now.getTime() - new Date(league.autodraftCompletedAt).getTime() < SHOW_FOR_MS;
