import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../lib/AuthContext';
import { useModals } from '../lib/ModalsContext';
import { finishSwitcherTour, showMoreMenu, switcherTourPending } from '../lib/firstRun';
import { markTipSeen, tipSeen } from '../lib/seenTips';
import { SpotlightTour, TourStep } from './SpotlightTour';

const SWITCHERS: TourStep[] = [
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

const SETTINGS: TourStep = {
    targets: ['[data-menu-settings]'],
    alsoLit: '.nav-gear',
    pad: 0,
    title: 'Your league settings are here',
    body: 'As the league host, you can make changes to league settings here.'
};

const share = (more: boolean): TourStep => ({
    targets: [more ? '[data-menu-share]' : SHARE_BUTTON],
    alsoLit: more ? '.nav-gear' : undefined,
    pad: more ? 0 : undefined,
    title: 'Share your team on Discord',
    body: 'We made a picture of the team you drafted.'
});

const ORDER: TourStep = {
    targets: ['[data-reorder-tip] li'],
    title: 'Put your list in order',
    body: 'Drag the dots to move a gymnast or tap their number to type a new spot.'
};

const SCORES: TourStep = {
    targets: ['.dl-search .pf__button'],
    title: 'Show different data',
    body: 'Toggle different data that shows on this page here.'
};

/** Your draft list on the Draft tab, once there's someone to reorder. */
const DRAFT_LIST = '[data-reorder-tip]';
/** Hard mode has no scores to pick. */
const hardMode = () => document.querySelector(DRAFT_LIST)?.hasAttribute('data-no-scores') ?? false;

/** The Share button on a finished live draft. Everywhere else it's in the More menu. */
const SHARE_BUTTON = '[data-share-draft]';

type Tip = 'settings' | 'order' | 'share' | 'share-menu' | 'switchers';

function onScreen(selector: string): boolean {
    const r = document.querySelector<HTMLElement>(selector)?.getBoundingClientRect();
    return Boolean(r && r.width > 0 && r.height > 0 && r.bottom >= 0);
}

/** The most useful tip this page can show. Header controls say which league it is: only its host has settings, and only a drafted team has a picture. */
function nextTip(userId: string): Tip | null {
    const newHost = switcherTourPending(userId);
    if (!shownThisVisit && newHost && !tipSeen('host-settings') && onScreen('.nav-gear[data-host]')) return 'settings';
    // Right after adding gymnasts, so it doesn't wait for the next visit. Not while a row is on the move or a number is being typed.
    if (!tipSeen('draft-list-order') && onScreen(DRAFT_LIST) && !document.querySelector('.dls__row--held, .dls__row--drag, .dl-rank--edit')) return 'order';
    if (shownThisVisit) return null;
    if (!tipSeen('share-team')) {
        if (onScreen(SHARE_BUTTON)) return 'share';
        if (onScreen('.nav-gear[data-just-drafted]')) return 'share-menu';
    }
    return newHost && SWITCHERS.every((s) => onScreen(s.targets[0])) ? 'switchers' : null;
}

const CHECK_MS = 300;
/** How many checks in a row have to find a calm page, so a guide that's about to open goes first. */
const CALM = 3;
/** Longer on a draft that just finished: the confetti and the team come first. */
const CALM_AFTER_DRAFT = 15;

/** One tip a visit, and the next one waits until the page is opened again. Only the draft list's tip can be a second one. */
let shownThisVisit = false;

/** Other things that open by themselves leave the visit to a tip that's due here, or that was shown. */
export const tipThisVisit = (userId: string) => shownThisVisit || nextTip(userId) !== null;

/**
 * Points out things once, when they first matter: League settings after creating a first league, the Share picture
 * after a first draft, how to reorder a draft list once it has gymnasts, and the league and week switchers on a new host's next visit. Waits until nothing else is
 * open, so it never fights the Create League success screen, the Discord post, What's new or the draft guide.
 */
export function FirstTimeTips() {
    const { user } = useAuth();
    const { createLeagueOpen, rosterMembershipId } = useModals();
    const location = useLocation();
    // The page is about to open a form, like the Discord post.
    const formNext = new URLSearchParams(location.search).has('settings');
    const [tip, setTip] = useState<Tip | null>(null);

    useEffect(() => {
        if (!user || tip || createLeagueOpen || rosterMembershipId != null || formNext) return;
        if (tipSeen('draft-list-order') && (shownThisVisit || (tipSeen('share-team') && !switcherTourPending(user.id)))) return;
        let calm = 0;
        const t = window.setInterval(() => {
            // A pop-up may have its own guide, and a page that's loading may open one; wait for that.
            const next = document.hidden || document.querySelector('.gds-dialog, .tour, .full-page-loader, .nav-gear-menu, [data-guide-next], [data-draft-on]') ? null : nextTip(user.id);
            calm = next ? calm + 1 : 0;
            if (!next || calm < (next === 'share' ? CALM_AFTER_DRAFT : CALM)) return;
            window.clearInterval(t);
            if (next === 'order') document.querySelector(DRAFT_LIST)?.closest('.dls')?.scrollIntoView({ block: 'start' });
            else window.scrollTo({ top: 0 });
            if (next === 'settings' || next === 'share-menu') showMoreMenu(true);
            shownThisVisit = true;
            setTip(next);
        }, CHECK_MS);
        return () => window.clearInterval(t);
    }, [user, tip, createLeagueOpen, rosterMembershipId, formNext, location.pathname]);

    if (!tip || !user) return null;
    if (tip === 'switchers') {
        return (
            <SpotlightTour
                steps={SWITCHERS}
                onDone={() => {
                    finishSwitcherTour(user.id);
                    setTip(null);
                }}
            />
        );
    }
    if (tip === 'order') {
        return (
            <SpotlightTour
                steps={hardMode() ? [ORDER] : [ORDER, SCORES]}
                onDone={() => {
                    markTipSeen('draft-list-order');
                    setTip(null);
                }}
            />
        );
    }
    const step = tip === 'settings' ? SETTINGS : share(tip === 'share-menu');
    const close = () => {
        markTipSeen(tip === 'settings' ? 'host-settings' : 'share-team');
        showMoreMenu(false);
        setTip(null);
    };
    return (
        <SpotlightTour
            steps={[step]}
            onDone={close}
            onTarget={() => {
                const control = document.querySelector<HTMLElement>(step.targets[0]);
                close();
                control?.click();
            }}
        />
    );
}
