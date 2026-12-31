export type { NewsItem, NewsSection } from './newsItems';
import { NEWS_DATE, NEWS_SECTIONS, type NewsItem } from './newsItems';
import { IS_TEST_SITE, now } from './season';
import { markTipSeen, tipSeen } from './seenTips';
import { supabase } from './supabase';
import type { DraftView } from './useSharedDraft';

/**
 * The What's new pop-up: each person sees it once, the next time they open the site.
 *  - To announce something, change NEWS_SECTIONS and NEWS_DATE in newsItems.ts and give NEWS a new id. Small updates only go in changelog.ts.
 *  - Say only what this site has. Mark anything the live site doesn't have yet with `betaOnly`, and take that off when it ships.
 */
const shown = (i: NewsItem) => IS_TEST_SITE || !i.betaOnly;

export const NEWS = {
    /** A new id shows the pop-up to everyone again. */
    id: '2026-12-formats-2',
    /** Anyone whose account is newer than this never saw the site without these, so they don't get the pop-up. */
    date: NEWS_DATE,
    sections: NEWS_SECTIONS.map((s) => ({ ...s, items: s.items.filter(shown) })).filter((s) => s.items.length > 0)
};

// The two sites share accounts but can announce different things.
const TIP = `${IS_TEST_SITE ? 'whats-new-beta' : 'whats-new'}:${NEWS.id}` as const;

export const newsPending = (user: { createdAt: string | null }): boolean => !(user.createdAt && user.createdAt.slice(0, 10) > NEWS.date) && !tipSeen(TIP);

export const markNewsSeen = () => markTipSeen(TIP);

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
        .not('leagues.slow_draft', 'is', true) // runs for days, and nobody waits on the page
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
