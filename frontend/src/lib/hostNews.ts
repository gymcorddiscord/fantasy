import { useSyncExternalStore } from 'react';
import type { LeagueMembership } from './api';
import { deadlinePending } from './draftDeadline';
import { isPreDraft } from './predraft';
import { now } from './season';
import { markTipSeen, tipSeen } from './seenTips';
import { newsPending, type NewsSection } from './whatsNew';

/**
 * What's new for league hosts: like What's new, but only people who host a league see it, once. "Show me" goes to the
 * real page and points at the new thing, then comes back to the list.
 *  - To announce something, change SECTIONS and give ID a new name. List only what hosts haven't been told about yet.
 *  - Say only what this site has. Mark anything the live site doesn't have yet with `betaOnly`.
 */
export type Place = 'wheel' | 'alias' | 'themes' | 'each' | 'slow' | 'pool' | 'spec' | 'teams';

export const HOST_NEWS: { date: string; sections: NewsSection<Place>[] } = {
    date: '2026-12-31',
    sections: [
        {
            title: 'New kinds of drafts',
            items: [
                { title: 'Wheelie drafts.', text: 'Players spin a wheel for a theme, a school or a gymnast. Bad pick? Blame the wheel.', show: 'wheel' },
                { title: 'Alias leagues.', text: 'Players draft names (e.g. Pokemon, ice skaters, female basketball players), then find out which gymnasts they got when the draft ends.', show: 'alias' },
                { title: 'Theme rounds.', text: 'Each round has its own theme, like all freshmen. You choose them, or a wheel does.', show: 'themes' },
                { title: 'Every team has one of each.', text: 'You choose the list, like a senior and a transfer, to draft in any round.', show: 'each' },
                { title: 'Slow drafts.', text: 'Everyone gets up to 12 hours per pick, so nobody has to find a free night.', show: 'slow' },
                { title: 'Choose who can be drafted.', text: 'Pick schools, paste a list, or leave out gymnasts each player has on other teams.', show: 'pool' }
            ]
        },
        {
            title: 'More for hosts',
            items: [
                { title: 'Spec mode.', text: 'Share a link so Gymcord members can watch your live or slow draft.', show: 'spec' },
                { title: 'Set how many teams can join.', text: 'More people want in? Make room, even after you’ve posted on Discord.', show: 'teams' }
            ]
        }
    ]
};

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
