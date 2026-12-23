import type { LeagueIcon } from './api';
import { IS_TEST_SITE } from './season';

/**
 * The What's new pop-up: each person sees it once, the next time they open the site.
 *  - To announce something, change the items below and give NEWS a new id and date. Small updates only go in changelog.ts.
 *  - Say only what this site has. Mark anything the live site doesn't have yet with `betaOnly`, and take that off when it ships.
 */
interface NewsItem {
    title: string;
    text: string;
    betaOnly?: boolean;
}
interface NewsSection {
    title: string;
    /** Real colors or league icons shown under the heading. */
    colors?: string[];
    icons?: LeagueIcon[];
    items: NewsItem[];
}

/** Team color labels and league icons to show. They have to exist in teamColors.ts and leagueIcons.tsx. */
const SECTIONS: NewsSection[] = [
    {
        title: 'New league formats',
        items: [
            { title: 'Versus', text: 'Your league splits into two sides, and each side’s scores add up.', betaOnly: true },
            { title: 'Duel', text: 'Team up with a partner, and your scores add up.', betaOnly: true },
            { title: 'Conference only', text: 'Everyone drafts from one conference, like the SEC.' },
            // "One per school" in League settings.
            { title: 'One and done', text: 'Each team gets one gymnast per school.' },
            { title: 'Freshmen only', text: 'Everyone drafts from this year’s freshmen.' },
            { title: 'For hosts', text: 'Choose these when you create a league, or in League settings.' }
        ]
    },
    {
        title: 'More colors and icons',
        colors: ['Maroon', 'Burnt orange', 'Tan', 'Brown', 'Forest', 'Sky', 'Ocean', 'Royal', 'Navy', 'Grape'],
        icons: ['vault', 'beam', 'leotard', 'perfect-10', 'hair-bow'],
        items: [
            { title: '10 team colors', text: 'They come from real college teams. Change yours in Team settings.' },
            { title: '13 league icons', text: 'Vault, beam, a leotard, a perfect 10 and more.' }
        ]
    },
    {
        title: 'Now even better',
        items: [
            { title: 'Live draft', text: 'Bookmark gymnasts as you browse. On your turn, the next one on your list is ready to draft.', betaOnly: true },
            { title: 'Lineups', text: 'Tap the three dots, then Select top, to put up your best healthy gymnasts.' }
        ]
    }
];

const shown = (i: NewsItem) => IS_TEST_SITE || !i.betaOnly;

export const NEWS = {
    /** A new id shows the pop-up to everyone again. */
    id: '2026-12-formats',
    /** Anyone whose account is newer than this never saw the site without these, so they don't get the pop-up. */
    date: '2026-12-23',
    sections: SECTIONS.map((s) => ({ ...s, items: s.items.filter(shown) })).filter((s) => s.items.length > 0)
};

// The two sites share the browser's storage but can announce different things.
const SEEN = IS_TEST_SITE ? 'gymcord-whats-new-beta' : 'gymcord-whats-new';

export function newsPending(user: { id: string; createdAt: string | null }): boolean {
    if (user.createdAt && user.createdAt.slice(0, 10) > NEWS.date) return false;
    try {
        return localStorage.getItem(`${SEEN}:${user.id}`) !== NEWS.id;
    } catch {
        return false; // private mode: it would come back every time
    }
}

export function markNewsSeen(userId: string) {
    try {
        localStorage.setItem(`${SEEN}:${userId}`, NEWS.id);
    } catch {
        /* ignore */
    }
}

/** Pages it can open on: a league's own pages, gymnast stats, and Join without an invite. */
export const newsPage = (path: string) => /^\/(leagues\/\d+(\/(lineups(\/\d+)?|leaderboard|trades|analytics|info|draft-results))?|gymnasts|join)\/?$/.test(path);
/** Someone who came for an invite or a draft is busy, so it waits for their next visit. */
export const newsWaits = (path: string) => /^\/(join\/.+|league\/.+|leagues\/\d+\/draft(\/.*)?|live-draft)$/.test(path);
