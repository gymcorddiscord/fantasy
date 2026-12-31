import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/AuthContext';
import { useCalmOpen } from '../lib/calmOpen';
import { canBeWatched, HOST_NEWS, hostedLeagues, hostNewsPending, markHostNewsSeen, useKnownLeagues, type Place } from '../lib/hostNews';
import { useModals, type CreateLeaguePage } from '../lib/ModalsContext';
import { SpotlightTour, type TourStep } from './SpotlightTour';
import { WhatsNewDialog } from './WhatsNew';

interface Stop extends TourStep {
    /** A page of the create league form. Without one, it's on a page of a league they host. */
    form?: CreateLeaguePage;
    /** Tapping what's lit uses it, and leaves the list. Not on later pages of the form, which would skip the ones before. */
    works?: boolean;
}

/** Rows with a box to tick already have room above and below. */
const ROW = { x: 8, y: 0 };

const STOPS: Record<Place, Stop> = {
    wheel: { form: 'wheel', targets: ['.create-league [role="radiogroup"][aria-label="How do players pick?"]'], pad: ROW, title: 'Pick a wheel here', body: 'You’ll see this when you create a league with a live or slow draft. You can change it until the draft starts.' },
    alias: { form: 'pool', targets: ['.create-league .who > .cl-more:first-child'], pad: ROW, title: 'Turn on aliases here', body: 'You’ll see this when you create a league. Open it and choose Aliases. After that, add your aliases on its Draft tab.' },
    themes: { form: 'pool', targets: ['.create-league .cl-more:has([aria-label="A theme for each round"])'], pad: ROW, title: 'Pick the themes here', body: 'You’ll see this when you create a league. Open it to pick a theme for each round. If you want a wheel to pick them, go back to “How do players pick?”.' },
    each: { form: 'pool', targets: ['.create-league .cl-more:has([aria-label="Limits"])'], pad: ROW, title: 'Turn on one of each here', body: 'You’ll see this when you create a league. Open it and choose “Every team has one of each”. You pick the kinds in a later step.' },
    slow: { form: 'draft', works: true, targets: ['[data-way="slow"]'], pad: 0, title: 'Pick Slow draft here', body: 'You’ll see this when you create a league. Start it at a set time or once your league is full, and choose how long each pick can take.' },
    pool: { form: 'pool', targets: ['.create-league .who'], pad: ROW, title: 'Pick who can be drafted here', body: 'You’ll see this when you create a league. Open a line to change it. Leftover league, under Gymnasts, leaves out gymnasts each player already has on other teams.' },
    spec: { works: true, targets: ['.wd-line'], title: 'Create your spec link here', body: 'Share it with anyone in Gymcord, and turn it off whenever you want.' },
    teams: { targets: ['.ls-section .cl-stepper'], pad: { x: 8, y: 4 }, title: 'Set the number of teams here', body: 'It’s in League settings, under Basics. If your league is posted on Discord, the post updates too.' }
};

/** How long a page gets to show the new thing before the list comes back without it. */
const GIVE_UP_MS = 10_000;

/** What's new for league hosts. Opens once, on a calm page (lib/calmOpen.ts). */
export function HostNews() {
    const { user } = useAuth();
    const { showCreateLeague, closeCreateLeague } = useModals();
    const { pathname, search } = useLocation();
    const navigate = useNavigate();
    const hosted = hostedLeagues(useKnownLeagues(), pathname);
    const [open, setOpen] = useCalmOpen(hostNewsPending, hosted.length > 0);
    const [place, setPlace] = useState<Place | null>(null);
    const [read, setRead] = useState(false);
    /** The page they were on, and how far down the list. */
    const back = useRef({ to: '', scroll: 0 });
    const stop = place && STOPS[place];

    useEffect(() => {
        // Seen as soon as it shows, so a refresh doesn't bring it back.
        if (open) markHostNewsSeen();
    }, [open]);

    function toList() {
        if (stop?.form) closeCreateLeague();
        else navigate(back.current.to, { replace: true });
        setPlace(null);
    }
    const latest = useRef(toList);
    latest.current = toList;

    // Bring what's new on screen once its page has loaded.
    useEffect(() => {
        if (!stop) return;
        const started = Date.now();
        const t = window.setInterval(() => {
            const el = document.querySelector(stop.targets[0]);
            if (el) el.scrollIntoView({ block: 'center' });
            else if (Date.now() - started < GIVE_UP_MS) return;
            else latest.current();
            window.clearInterval(t);
        }, 100);
        return () => window.clearInterval(t);
    }, [stop]);

    if (!open || !user) return null;

    const watched = hosted.find(canBeWatched);
    const canShow = (p: Place) => p !== 'spec' || watched !== undefined;
    function show(p: Place, scroll: number) {
        back.current = { to: pathname + search, scroll };
        setPlace(p);
        const { form } = STOPS[p];
        if (form) showCreateLeague(form);
        else if (p === 'spec') navigate(`/leagues/${watched!.id}`);
        else navigate(`/leagues/${hosted[0].id}/info?settings=league`);
    }

    if (stop) {
        return (
            <SpotlightTour
                key={place}
                steps={[stop]}
                doneLabel="Back to the list"
                onDone={toList}
                onTarget={
                    stop.works
                        ? () => {
                              setOpen(false);
                              setPlace(null);
                              document.querySelector<HTMLElement>(`${stop.targets[0]} button, button${stop.targets[0]}`)?.click();
                          }
                        : undefined
                }
            />
        );
    }
    return (
        <WhatsNewDialog
            title="New for league hosts"
            news={HOST_NEWS}
            startAt={back.current.scroll}
            read={read}
            onRead={() => setRead(true)}
            canShow={canShow}
            onShow={show}
            onClose={() => setOpen(false)}
            onUpdates={() => {
                setOpen(false);
                navigate('/updates');
            }}
        />
    );
}
