import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { tipThisVisit } from '../components/FirstTimeTips';
import { useAuth } from './AuthContext';
import { useModals } from './ModalsContext';
import { draftIsOn, newsPage } from './whatsNew';

/** Let the page settle first, so it doesn't open over something that's still loading. */
const SETTLE_MS = 1200;
/** How often it looks again while their league is drafting. */
const DRAFT_CHECK_MS = 60_000;
/** Another pop-up, a guide, or a draft that's on comes first. */
const BUSY = '.gds-dialog, .tour, .full-page-loader, [data-guide-next], [data-draft-on]';

type User = NonNullable<ReturnType<typeof useAuth>['user']>;

/** One a visit. The next one waits until the site is opened again. */
let openedThisVisit = false;

/**
 * For a pop-up that opens by itself: opens it on a calm page, with nothing else open, and never while
 * they're in a live draft. `pending` says whether this person still has to see it, once what it needs to know is `ready`.
 */
export function useCalmOpen(pending: (user: User) => boolean, ready = true): [boolean, (open: boolean) => void] {
    const { user } = useAuth();
    const { createLeagueOpen, rosterMembershipId } = useModals();
    const { pathname, search } = useLocation();
    const [open, setOpen] = useState(false);

    // With ?settings= the page is about to open a form, like the Discord post.
    const busy = createLeagueOpen || rosterMembershipId !== null || new URLSearchParams(search).has('settings');
    useEffect(() => {
        if (!user || !ready || open || busy || !newsPage(pathname) || !pending(user)) return;
        const calm = () => !document.hidden && !tipThisVisit(user.id) && !document.querySelector(BUSY);
        let stopped = false;
        let t = 0;
        const look = async () => {
            // Closed on another device in the meantime.
            if (openedThisVisit || !pending(user)) return;
            let wait = SETTLE_MS;
            if (calm()) {
                // If it can't tell, it waits too.
                const drafting = await draftIsOn(user.id).catch(() => true);
                if (stopped) return;
                if (!drafting && calm() && !openedThisVisit) {
                    openedThisVisit = true;
                    return setOpen(true);
                }
                if (drafting) wait = DRAFT_CHECK_MS;
            }
            t = window.setTimeout(look, wait);
        };
        t = window.setTimeout(look, SETTLE_MS);
        return () => {
            stopped = true;
            window.clearTimeout(t);
        };
    }, [user, ready, open, busy, pathname]);
    return [open, setOpen];
}
