import type { LeagueIcon } from './api';
import { IS_TEST_SITE, now } from './season';
import { supabase } from './supabase';
import type { DraftView } from './useSharedDraft';

/**
 * The What's new pop-up: each person sees it once, the next time they open the site.
 *  - To announce something, change the items below and give NEWS a new id and date. Small updates only go in changelog.ts.
 *  - Say only what this site has. Mark anything the live site doesn't have yet with `betaOnly`, and take that off when it ships.
 */
interface NewsItem {
    /** The news in a few words, in bold, with a period. */
    title: string;
    /** A sentence or two about it, the way you'd tell a friend. */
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
            { title: 'Versus leagues are here.', text: 'Your league splits into two sides that compete for the best combined score. Try Europe vs North America, or Millennials vs Gen Z.' },
            { title: 'So are Duel leagues.', text: 'You and a partner add your scores together and take on every other pair. Choose a friend you can blame.' },
            { title: 'Conference only leagues.', text: 'Hosts can limit the draft to one conference. It’s a B1G update, wait until you SEC it.' },
            { title: 'Freshmen only leagues.', text: 'Predict who’s the next Avery Neff or Kailin Chio.' },
            { title: 'One and done leagues.', text: 'You get one gymnast from each school, so choose your Sooner carefully.' },
            { title: 'Where to find them.', text: 'Hosts can set these up when they create a league, or later in League settings.' }
        ]
    },
    {
        title: 'More colors and icons',
        colors: ['Maroon', 'Burnt orange', 'Tan', 'Brown', 'Forest', 'Sky', 'Ocean', 'Royal', 'Navy', 'Grape'],
        icons: ['vault', 'beam', 'leotard', 'perfect-10', 'hair-bow'],
        items: [
            { title: '10 more team colors.', text: 'They’re real college team colors. You can change yours in Team settings.' },
            { title: '13 more league icons.', text: 'There’s a leotard and a hair bow, and the unicorn looks like a unicorn now. More coming soon!' }
        ]
    },
    {
        title: 'Other changes',
        items: [
            { title: 'Bookmark gymnasts in a live draft.', text: 'When it’s your turn, the next one on your list is at the top.' },
            { title: 'Let the site pick your lineup.', text: 'Tap the three dots on Lineups, then Select top. It puts up your best healthy gymnasts.' }
        ]
    }
];

const shown = (i: NewsItem) => IS_TEST_SITE || !i.betaOnly;

export const NEWS = {
    /** A new id shows the pop-up to everyone again. */
    id: '2026-12-formats-2',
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

/** Pages it can open on: a league's own pages, gymnast stats, and Join without an invite. Never the live draft room or a practice draft. */
export const newsPage = (path: string) => /^\/(leagues\/\d+(\/(lineups(\/\d+)?|leaderboard|trades|analytics|info|draft-results))?|gymnasts|join)\/?$/.test(path);
const MINUTE = 60_000;

/**
 * Is one of this person's leagues in a live draft, or just about to be? They could be on any page.
 * Asks only about leagues with a live draft still to come, and only while the pop-up is waiting to open.
 */
export async function draftIsOn(userId: string): Promise<boolean> {
    const { data, error } = await supabase
        .from('league_members')
        .select('league_id, leagues!inner(autodraft_start_at)')
        .eq('user_id', userId)
        .eq('leagues.draft_style', 'live')
        .is('leagues.autodraft_completed_at', null);
    if (error) throw error;
    const drafts = data.map((r: any) => ({ id: r.league_id as number, wait: r.leagues.autodraft_start_at ? Date.parse(r.leagues.autodraft_start_at) - now().getTime() : Infinity }));
    // From 15 minutes before until an hour after the time, people are getting ready even if the host hasn't started it.
    if (drafts.some((d) => d.wait < 15 * MINUTE && d.wait > -60 * MINUTE)) return true;
    const phases = await Promise.all(
        drafts.map(async ({ id }) => {
            const { data, error } = await supabase.rpc('live_draft_sync', { p_league: id, p_have: 0, p_undos: 0, p_here: false });
            if (error) throw error;
            return (data as DraftView | null)?.phase;
        })
    );
    return phases.includes('live');
}
