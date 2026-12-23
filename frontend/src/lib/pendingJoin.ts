/**
 * Discord OAuth always redirects back to the bare site root (see
 * AuthContext.signInWithDiscord), so if someone clicks a league invite
 * link while logged out, we'd otherwise lose their destination. Stash the
 * code here before sending them to sign in, and resume it afterward.
 * The same goes for the link to a league in its Discord channel.
 */
const KEY = 'gymcord_pending_join_code';
const LEAGUE_KEY = 'gymcord_pending_league';

export function setPendingJoinCode(code: string) {
    localStorage.setItem(KEY, code);
}

export function takePendingJoinCode(): string | null {
    const code = localStorage.getItem(KEY);
    if (code) localStorage.removeItem(KEY);
    return code;
}

export function setPendingLeague(leagueId: number) {
    localStorage.setItem(LEAGUE_KEY, String(leagueId));
}

export function takePendingLeague(): string | null {
    const id = localStorage.getItem(LEAGUE_KEY);
    if (id) localStorage.removeItem(LEAGUE_KEY);
    return id;
}
