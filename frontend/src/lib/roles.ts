import type { LeagueMembership, User } from './api';

/** Admins, and people the site's owner lets type in scores. */
export const canTypeScores = (role: string | undefined) => role === 'admin' || role === 'scorer';

/** The league's host, or an admin helping out. An admin with a team here is a player like everyone else, so only the host changes the draft or moves other teams. */
export function hostsHere(m: LeagueMembership, user: Pick<User, 'id' | 'role'> | null): boolean {
    if (!user) return false;
    return m.league.commissionerId === user.id || (user.role === 'admin' && !(m.userId === user.id && m.isPlaying));
}
