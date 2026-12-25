import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from 'gymcord-design-system';
import { useBackCloses } from '../lib/backButton';
import '../styles/tour.css';

export interface TourStep {
    /** Selectors to point at. The first one on screen wins. */
    targets: string[];
    title: string;
    body: string;
}

type Rect = { top: number; left: number; width: number; height: number };

function visibleRect(selectors: string[]): Rect | null {
    for (const s of selectors) {
        const r = document.querySelector<HTMLElement>(s)?.getBoundingClientRect();
        if (r && r.width > 0 && r.height > 0 && r.bottom >= 0) return { top: r.top, left: r.left, width: r.width, height: r.height };
    }
    return null;
}

// Room the card needs under the highlight before it goes above it instead.
const CARD_SPACE = 230;

/** Dims the page and points at one control at a time. Shows nothing until the control is on screen. */
export function SpotlightTour({
    steps,
    onDone,
    onStep,
    canSkip
}: {
    steps: readonly TourStep[];
    /** Finished, skipped, or closed with Escape. */
    onDone: () => void;
    /** Called as each step starts, to bring its control on screen. */
    onStep?: (step: number) => void;
    canSkip?: boolean;
}) {
    const [step, setStep] = useState(0);
    const [rect, setRect] = useState<Rect | null>(null);
    const cardRef = useRef<HTMLDivElement>(null);
    const onStepRef = useRef(onStep);
    onStepRef.current = onStep;
    const onDoneRef = useRef(onDone);
    onDoneRef.current = onDone;
    const s = steps[step];

    const measure = useCallback(() => {
        const next = visibleRect(s.targets);
        setRect((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    }, [s]);

    useLayoutEffect(() => {
        onStepRef.current?.(step);
    }, [step]);

    useLayoutEffect(() => {
        measure();
        // The control may still be loading, or move as things load around it.
        const t = window.setInterval(measure, 150);
        window.addEventListener('resize', measure);
        window.addEventListener('scroll', measure, true);
        return () => {
            window.clearInterval(t);
            window.removeEventListener('resize', measure);
            window.removeEventListener('scroll', measure, true);
        };
    }, [measure]);

    const showing = rect != null;
    useBackCloses(showing, onDone);
    useEffect(() => {
        if (showing) cardRef.current?.querySelector<HTMLButtonElement>('.gds-button')?.focus({ preventScroll: true });
    }, [showing, step]);

    useEffect(() => {
        if (!showing) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            // Close the tour only, not a pop-up underneath it.
            e.stopPropagation();
            onDoneRef.current();
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [showing]);

    if (!rect) return null;

    const last = step === steps.length - 1;
    const pad = 6;
    const hole = { top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 };
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cardW = Math.min(300, vw - 32);
    const center = hole.left + hole.width / 2;
    const cardLeft = Math.max(16, Math.min(center - cardW / 2, vw - cardW - 16)) /* clear of the scroll bar */;
    const arrowLeft = Math.max(18, Math.min(center - cardLeft, cardW - 18));
    const above = hole.top + hole.height + CARD_SPACE > vh && hole.top > CARD_SPACE;
    const place = above ? { bottom: vh - hole.top + 14 } : { top: hole.top + hole.height + 14 };

    return createPortal(
        <div className="tour" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body">
            <div className="tour__hole" style={hole} aria-hidden="true" />
            <div ref={cardRef} className="tour__card" style={{ ...place, left: cardLeft, width: cardW }}>
                <span className={`tour__arrow${above ? ' tour__arrow--down' : ''}`} style={{ left: arrowLeft }} aria-hidden="true" />
                {steps.length > 1 && (
                    <p className="tour__step">
                        {step + 1} of {steps.length}
                    </p>
                )}
                <h2 id="tour-title" className="tour__title">
                    {s.title}
                </h2>
                <p id="tour-body" className="tour__body">
                    {s.body}
                </p>
                <div className="tour__foot">
                    <span className="tour__dots" aria-hidden="true">
                        {steps.length > 1 && steps.map((_, i) => <span key={i} className={i === step ? 'is-on' : ''} />)}
                    </span>
                    {canSkip && !last && (
                        <button type="button" className="tour__skip" onClick={onDone}>
                            Skip
                        </button>
                    )}
                    <Button onClick={() => (last ? onDone() : setStep(step + 1))}>{last ? 'Done' : 'Next'}</Button>
                </div>
            </div>
        </div>,
        document.body
    );
}
