/** Admins, and people the site's owner lets type in scores. */
export const canTypeScores = (role: string | undefined) => role === 'admin' || role === 'scorer';
