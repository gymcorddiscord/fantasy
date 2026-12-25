import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../lib/AuthContext';
import { useModals } from '../lib/ModalsContext';
import { finishSwitcherTour, switcherTourPending } from '../lib/firstRun';
import { SpotlightTour, TourStep } from './SpotlightTour';

const STEPS: TourStep[] = [
    {
        targets: ['.gds-league-switcher'],
        title: 'Switch leagues',
        body: 'Tap here to move between your leagues, or to join or create another one.'
    },
    {
        targets: ['.gds-week-switcher'],
        title: 'Pick a week',
        body: 'Set a lineup for any week that hasn’t locked, or go back to see past results.'
    }
];

function onScreen(selector: string): boolean {
    const r = document.querySelector<HTMLElement>(selector)?.getBoundingClientRect();
    return Boolean(r && r.width > 0 && r.height > 0 && r.bottom >= 0);
}

/**
 * Two-step spotlight on the league and week switchers. Waits until no modal
 * is open and both switchers are on screen (i.e. on a league page), so it
 * never fights the Create League success screen or the roster builder.
 */
export function SwitcherTour() {
    const { user } = useAuth();
    const { createLeagueOpen, rosterMembershipId } = useModals();
    const location = useLocation();
    // The page is about to open a form, like the Discord post.
    const formNext = new URLSearchParams(location.search).has('settings');
    const [active, setActive] = useState(false);

    // Decide whether to start.
    useEffect(() => {
        if (!user || active || createLeagueOpen || rosterMembershipId != null || formNext) return;
        if (!switcherTourPending(user.id)) return;
        let tries = 0;
        const t = window.setInterval(() => {
            tries++;
            // A pop-up may have its own guide, and a page that's loading may open one; wait for that.
            if (document.querySelector('.gds-dialog, .full-page-loader, [data-guide-next]')) return;
            if (STEPS.every((s) => onScreen(s.targets[0]))) {
                window.clearInterval(t);
                window.scrollTo({ top: 0 });
                setActive(true);
            } else if (tries > 40) window.clearInterval(t);
        }, 150);
        return () => window.clearInterval(t);
    }, [user, active, createLeagueOpen, rosterMembershipId, formNext, location.pathname]);

    if (!active || !user) return null;
    return (
        <SpotlightTour
            steps={STEPS}
            onDone={() => {
                finishSwitcherTour(user.id);
                setActive(false);
            }}
        />
    );
}
