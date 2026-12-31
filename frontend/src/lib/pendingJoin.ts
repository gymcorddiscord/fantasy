/**
 * Discord OAuth always redirects back to the bare site root (see
 * AuthContext.signInWithDiscord), so if someone clicks a league invite
 * link while logged out, we'd otherwise lose their destination. Stash the
 * code here before sending them to sign in, and resume it afterward.
 * The same goes for the link to a league in its Discord channel, the host
 * page's link to the Create a league form, Gymnast stats or Injuries, and a spec link.
 */
const KEY = 'gymcord_pending_join_code';
const LEAGUE_KEY = 'gymcord_pending_league';
const CREATE_KEY = 'gymcord_pending_create';
const STATS_KEY = 'gymcord_pending_stats';

const WATCH_KEY = 'gymcord_pending_watch';

const KEYS = [KEY, LEAGUE_KEY, CREATE_KEY, STATS_KEY, WATCH_KEY];

/** Only the latest is kept, so an old link nobody finished doesn't open instead. A browser that blocks storage still gets to log in. */
function save(key: string, value: string) {
    try {
        KEYS.forEach((k) => localStorage.removeItem(k));
        localStorage.setItem(key, value);
    } catch {
        // They land on their usual page after the login.
    }
}

function take(key: string): string | null {
    try {
        const value = localStorage.getItem(key);
        if (value !== null) localStorage.removeItem(key);
        return value;
    } catch {
        return null;
    }
}

export const setPendingJoinCode = (code: string) => save(KEY, code);
export const takePendingJoinCode = () => take(KEY);

/** `trades`: they followed a link to its Trades page, or to the requests there. */
export const setPendingLeague = (leagueId: number, trades: 'trades' | 'requests' | null = null) => save(LEAGUE_KEY, `${leagueId}${trades ? '/trades' : ''}${trades === 'requests' ? '?tab=requests' : ''}`);
/** What comes after /league/ in the address. */
export const takePendingLeague = () => {
    const to = take(LEAGUE_KEY);
    return to && /^\d{1,15}(\/trades(\?tab=requests)?)?$/.test(to) ? to : null;
};

/** A spec link's code. */
export const setPendingWatch = (code: string) => save(WATCH_KEY, code);
export const takePendingWatch = () => take(WATCH_KEY);

/** `name` is what they called their league on the host page, or ''. */
export const setPendingCreate = (name: string) => save(CREATE_KEY, name);
export const takePendingCreate = () => take(CREATE_KEY);

/** The address that opens the Create a league form, with the name filled in if there is one. */
export const createLink = (name: string) => (name ? `/create?${new URLSearchParams({ name })}` : '/create');

/** The members' page someone opened before logging in: Gymnast stats or Injuries. */
export const setPendingStats = (page: '/gymnasts' | '/injuries') => save(STATS_KEY, page);
/** Anything else, like the '1' saved before there were two, is Gymnast stats. */
export const takePendingStats = () => {
    const page = take(STATS_KEY);
    return page === null ? null : page === '/injuries' ? page : '/gymnasts';
};
