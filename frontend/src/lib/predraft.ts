import type { League } from './api';
import { formatLock } from './season';

/** An autodraft league whose draft hasn't run yet: nobody has a team. */
export function isPreDraft(league: Pick<League, 'draftStyle' | 'autodraftCompletedAt'> | null | undefined): boolean {
    return Boolean(league && league.draftStyle === 'autodraft' && !league.autodraftCompletedAt);
}

/** One short sentence on when the draft happens, in the viewer's time zone. */
export function draftWhen(league: Pick<League, 'autodraftStartAt'>, at: Date): string {
    if (!league.autodraftStartAt) return "The league host hasn't set a draft time yet.";
    const start = new Date(league.autodraftStartAt);
    if (start.getTime() <= at.getTime()) return 'The autodraft is running now. Check back in a few minutes.';
    return `The autodraft runs ${formatLock(start)}.`;
}
