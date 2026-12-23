import type { League, LeagueMembership } from './api';
import { formatLock } from './season';

/** A league that drafts on the site (autodraft or live draft) and hasn't yet: nobody has a team. */
export function isPreDraft(league: Pick<League, 'draftStyle' | 'autodraftCompletedAt'> | null | undefined): boolean {
    return Boolean(league && league.draftStyle !== 'previously_drafted' && !league.autodraftCompletedAt);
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
