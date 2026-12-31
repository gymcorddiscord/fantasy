import { useSyncExternalStore } from 'react';
import type { LeagueMembership } from './api';
import { deadlinePending } from './draftDeadline';
import { isPreDraft } from './predraft';
import { now } from './season';
import { markTipSeen, tipSeen } from './seenTips';
import { newsPending } from './whatsNew';

/**
 * What's new for league hosts: like What's new, but only people who host a league see it, once. "Show me" goes to the
 * real page and points at the new thing, then comes back to the list.
 *  - To announce something, change HOST_NEWS in newsItems.ts and give TIP a new name. List only what hosts haven't been told about yet.
 *  - Say only what this site has. Mark anything the live site doesn't have yet with `betaOnly`.
 */
export { HOST_NEWS, type Place } from './newsItems';

const TIP = 'host-news:2026-12';
/** After this, someone hosting for the first time never knew the site without these. It's also when the last leagues can start. */
const UNTIL = new Date('2027-02-01T05:00:00Z');

/** The draft deadline and What's new go first. They wait for each other's visits (lib/calmOpen.ts). */
export const hostNewsPending = (user: { createdAt: string | null }) => now() < UNTIL && !tipSeen(TIP) && !deadlinePending() && !newsPending(user);

export const markHostNewsSeen = () => markTipSeen(TIP);

/** The header already loads everyone's leagues, so it passes them on instead of this asking again. */
let leagues: LeagueMembership[] = [];
const listeners = new Set<() => void>();
export function knowLeagues(list: LeagueMembership[]) {
    leagues = list;
    listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => void listeners.delete(l);
};
export const useKnownLeagues = () => useSyncExternalStore(subscribe, () => leagues);

/** Leagues this person hosts, with the one they're looking at first. */
export function hostedLeagues(all: LeagueMembership[], path: string): LeagueMembership[] {
    const here = Number(/^\/leagues\/(\d+)/.exec(path)?.[1]);
    return all.filter((m) => m.league.commissionerId === m.userId).sort((a, b) => Number(b.id === here) - Number(a.id === here));
}

/** A league whose Draft tab has the spec link now: a live or slow draft that hasn't happened yet. */
export const canBeWatched = (m: LeagueMembership) => m.league.draftStyle === 'live' && isPreDraft(m.league);
