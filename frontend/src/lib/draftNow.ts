import type { LeagueMembership } from './api';
import { seatForPick } from './liveDraft';
import { isPreDraft } from './predraft';
import type { DraftView } from './useSharedDraft';

/** Where a league's draft is, for one player: under way, their turn, paused, or not running. */
export type DraftNow = 'on' | 'turn' | 'paused' | 'off';

/** A slow draft starts by itself at its time, so there's no need to ask. In an ordinary live draft the league host starts it. */
export const slowStarted = (m: LeagueMembership, now: Date) => Boolean(m.league.slowDraft && m.league.autodraftStartAt && Date.parse(m.league.autodraftStartAt) <= now.getTime());

/** Is this league's draft happening right now? `known` has the last answers of askDrafts(), by league. */
export function isDrafting(m: LeagueMembership, now: Date, known: Map<number, DraftNow>): boolean {
    if (m.league.draftStyle !== 'live' || !isPreDraft(m.league)) return false;
    const answer = known.get(m.leagueId);
    return answer ? answer !== 'off' : slowStarted(m, now);
}

/** Is it this player's turn to pick or spin? */
export const isMyTurn = (m: LeagueMembership, now: Date, known: Map<number, DraftNow>) => known.get(m.leagueId) === 'turn' && isDrafting(m, now, known);

/** On autopick it's never your turn: the site picks for you. */
export function draftNow(view: Pick<DraftView, 'autopick' | 'phase' | 'paused_ms' | 'teams' | 'n' | 'order'> | null, memberId: number): DraftNow {
    if (view?.phase !== 'live') return 'off';
    if (view.paused_ms !== null) return 'paused';
    return !view.autopick && view.teams.length > 0 && view.teams[seatForPick(view.n, view.teams.length, view.order)] === memberId ? 'turn' : 'on';
}
