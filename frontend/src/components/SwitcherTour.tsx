import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { Button } from 'gymcord-design-system';
import { useAuth } from '../lib/AuthContext';
import { useModals } from '../lib/ModalsContext';
import { finishSwitcherTour, switcherTourPending } from '../lib/firstRun';
import '../styles/tour.css';

const STEPS = [
    {
        target: '.gds-league-switcher',
        title: 'Your leagues live here',
        body: 'Tap here to move between your leagues, or to join or start another one.',
        button: 'Got it'
    },
    {
        target: '.gds-week-switcher',
        title: 'Pick a week',
        body: 'Set lineups for any week before it locks, or go back and check past results.',
        button: 'Okay'
    }
] as const;

type Rect = { top: number; left: number; width: number; height: number };

function visibleRect(selector: string): Rect | null {
    const el = document.querySelector<HTMLElement>(selector);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || r.bottom < 0) return null;
    return { top: r.top, left: r.left, width: r.width, height: r.height };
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
    const [active, setActive] = useState(false);
    const [step, setStep] = useState(0);
    const [rect, setRect] = useState<Rect | null>(null);
    const cardRef = useRef<HTMLDivElement>(null);

    // Decide whether to start.
    useEffect(() => {
        if (!user || active || createLeagueOpen || rosterMembershipId != null) return;
        if (!switcherTourPending(user.id)) return;
        let tries = 0;
        const t = window.setInterval(() => {
            tries++;
            if (visibleRect(STEPS[0].target) && visibleRect(STEPS[1].target)) {
                window.clearInterval(t);
                window.scrollTo({ top: 0 });
                setStep(0);
                setActive(true);
            } else if (tries > 40) window.clearInterval(t);
        }, 150);
        return () => window.clearInterval(t);
    }, [user, active, createLeagueOpen, rosterMembershipId, location.pathname]);

    const measure = useCallback(() => setRect(visibleRect(STEPS[step].target)), [step]);

    useLayoutEffect(() => {
        if (!active) return;
        measure();
        window.addEventListener('resize', measure);
        window.addEventListener('scroll', measure, true);
        return () => {
            window.removeEventListener('resize', measure);
            window.removeEventListener('scroll', measure, true);
        };
    }, [active, measure]);

    useEffect(() => {
        if (active && rect) cardRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    }, [active, step, rect]);

    const next = useCallback(() => {
        if (step < STEPS.length - 1) setStep((s) => s + 1);
        else {
            if (user) finishSwitcherTour(user.id);
            setActive(false);
        }
    }, [step, user]);

    useEffect(() => {
        if (!active) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                if (user) finishSwitcherTour(user.id);
                setActive(false);
            }
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [active, user]);

    if (!active || !rect) return null;

    const s = STEPS[step];
    const pad = 6;
    const hole = { top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 };
    const vw = window.innerWidth;
    const cardW = Math.min(300, vw - 24);
    const center = hole.left + hole.width / 2;
    const cardLeft = Math.max(12, Math.min(center - cardW / 2, vw - cardW - 12));
    const arrowLeft = Math.max(18, Math.min(center - cardLeft, cardW - 18));

    return createPortal(
        <div className="tour" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body">
            <div className="tour__hole" style={hole} aria-hidden="true" />
            <div ref={cardRef} className="tour__card" style={{ top: hole.top + hole.height + 14, left: cardLeft, width: cardW }}>
                <span className="tour__arrow" style={{ left: arrowLeft }} aria-hidden="true" />
                <p className="tour__step">
                    {step + 1} of {STEPS.length}
                </p>
                <h2 id="tour-title" className="tour__title">
                    {s.title}
                </h2>
                <p id="tour-body" className="tour__body">
                    {s.body}
                </p>
                <div className="tour__foot">
                    <span className="tour__dots" aria-hidden="true">
                        {STEPS.map((_, i) => (
                            <span key={i} className={i === step ? 'is-on' : ''} />
                        ))}
                    </span>
                    <Button onClick={next}>
                        {s.button}
                    </Button>
                </div>
            </div>
        </div>,
        document.body
    );
}
