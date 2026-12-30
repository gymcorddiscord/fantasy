import { supabase } from './supabase';

/**
 * Which tips, tours and one-time messages this person has seen or closed. It's saved on their
 * account, so nothing shows twice, whatever device they're on. For anything new that should show once:
 *  - add its name to Tip
 *  - show it only if !tipSeen(name)
 *  - call markTipSeen(name) when it's seen or closed
 * Settings (theme, columns, trend lines) are not tips. They stay in the browser.
 */
export type Tip =
    | 'host-settings' // where League settings is, after creating a first league
    | 'share-team' // how to share a picture of your team, after a first draft
    | 'switcher-tour' // the two header switchers, after creating a first league
    | 'league-list-lineups' // the lineups symbol in the league list on phones
    | 'league-list-place' // your place in the league list on phones
    | 'draft-list-order' // reordering your draft list and the menu of scores, on the Draft tab once there's a list
    | 'draft-list-guide' // the draft list pop-up, the first time it opens
    | 'live-draft-guide' // how a live draft works, the first time someone opens a Draft tab with one ahead
    | 'draft-deadline:2027' // the pop-up about finishing the draft in time for Week 1
    | 'practice-week' // the note on the Leaderboard that the practice week doesn't count
    | 'lineup-menus' // the glow on the two Lineups menus
    | 'team-lineup-hint' // "Tap a team to see its lineup", on the Leaderboard on phones
    | `drafted:${number}` // "Your team is drafted", by membership id
    | `standings:${number}-${number}` // the Leaderboard's rows moving to their new places, by membership id, then the week
    | `week-score:${number}-${number}` // last week's score on Lineups, by membership id, then the week
    | `group-card:${number}-${number}` // your partner or side on the Draft tab, by membership id, then the partner's or the side's number
    | `draft-confetti:${number}` // confetti on the finished live draft, by membership id
    | `injury-draft:${number}-${number}` // the host's note on Lineups that they can open an injury draft, by league id, then the season
    | `alias-reveal:${number}` // who your aliases turned out to be, by membership id: every card is turned over
    | 'announce-card' // "Looking for players?", once for all of a host's leagues
    | `has-players:${number}` // the host said they have all their players, by league id: no "Looking for players?" in that league
    | `whats-new:${string}` // the What's new pop-up, by news id
    | `whats-new-beta:${string}`; // the test site can announce different things

let person: string | null = null;
/** False until the account's list is here. Until then every tip counts as seen: better a tip too few than the same one again. */
let known = false;
let seen = new Set<string>();

export const tipSeen = (tip: Tip): boolean => !known || seen.has(tip);

/** True once this tip was seen, or was seen for any one league or team back when it was kept per league or team. */
export const tipSeenAnywhere = (tip: Tip): boolean => tipSeen(tip) || [...seen].some((t) => t.startsWith(`${tip}:`));

export function markTipSeen(tip: Tip) {
    if (!person || seen.has(tip)) return;
    seen.add(tip);
    setUnsaved([...unsaved(), tip]);
    save([tip]);
}

/**
 * Called with each login check, which already reads the profile the list is on. Saves what the account
 * doesn't have yet: tips closed before accounts kept track, and any that couldn't be saved at the time.
 */
export function loadSeenTips(userId: string | null, saved: string[] | null) {
    if (userId !== person) {
        person = userId;
        seen = new Set();
        waiting.clear();
        sent.clear();
    }
    known = userId !== null && saved !== null;
    if (!userId || !saved) return;
    const onAccount = new Set(saved);
    const missing = [...new Set([...seen, ...unsaved(), ...fromOldKeys(userId)])].filter((t) => !onAccount.has(t));
    const toSave = missing.filter((t) => !sent.has(t));
    seen = new Set([...saved, ...missing]);
    if (toSave.length > 0) save(toSave);
}

const waiting = new Set<string>();
/** Saved or being saved since the page opened. A login check that was already on its way doesn't know about them. */
const sent = new Set<string>();

/** Tips marked together go in one request. */
function save(tips: string[]) {
    if (waiting.size === 0) {
        const who = person;
        window.setTimeout(async () => {
            const batch = [...waiting];
            waiting.clear();
            if (who !== person || batch.length === 0) return;
            const { error } = await supabase.rpc('mark_tips_seen', { p_tips: batch });
            // If it failed, they stay in the browser and go with the next login check.
            if (who !== person) return;
            if (error) batch.forEach((t) => sent.delete(t));
            else setUnsaved(unsaved().filter((t) => !batch.includes(t)));
        }, 0);
    }
    for (const t of tips) {
        waiting.add(t);
        sent.add(t);
    }
}

// Kept in the browser only until the account has them.
const unsavedKey = () => `gymcord-unsaved-tips:${person}`;

function unsaved(): string[] {
    try {
        const list: unknown = JSON.parse(localStorage.getItem(unsavedKey()) ?? '[]');
        return Array.isArray(list) ? list.filter((t) => typeof t === 'string') : [];
    } catch {
        return [];
    }
}

function setUnsaved(tips: string[]) {
    try {
        if (tips.length > 0) localStorage.setItem(unsavedKey(), JSON.stringify(tips));
        else localStorage.removeItem(unsavedKey());
    } catch {
        /* private mode: the account still gets them */
    }
}

/** What versions before v0.3.126 kept in the browser. Can go once everyone has been back, some time after the 2027 season. */
function fromOldKeys(userId: string): string[] {
    const own: [string, Tip][] = [
        ['gymcord-fre-switchers-done', 'switcher-tour'],
        ['gymcord-fre-league-list-lineups', 'league-list-lineups'],
        ['gymcord-fre-league-list-place', 'league-list-place'],
        ['gymcord-fre-draft-list-done', 'draft-list-guide'],
        ['gymcord-fre-lineup-menus-seen', 'lineup-menus']
    ];
    const numbered: Record<string, string> = { 'gymcord-drafted-seen': 'drafted', 'gymcord-draft-confetti': 'draft-confetti', 'gymcord-announce-seen': 'announce-card' };
    try {
        const tips: string[] = own.filter(([key]) => localStorage.getItem(`${key}:${userId}`)).map(([, tip]) => tip);
        for (const site of ['whats-new', 'whats-new-beta']) {
            const news = localStorage.getItem(`gymcord-${site}:${userId}`);
            if (news) tips.push(`${site}:${news}`);
        }
        for (const key of Object.keys(localStorage)) {
            const [, name, id] = /^([a-z-]+):(\d+)$/.exec(key) ?? [];
            if (name && numbered[name]) tips.push(`${numbered[name]}:${id}`);
        }
        return tips;
    } catch {
        return [];
    }
}
