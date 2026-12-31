import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from 'gymcord-design-system';
import { useBackCloses } from '../lib/backButton';
import '../styles/tour.css';

export interface TourStep {
    /** Selectors to point at. The first one on screen wins. */
    targets: string[];
    /** A second control to leave lit, like the tab the first one is under. */
    alsoLit?: string;
    /** Room between the control and its ring. */
    pad?: number | { x: number; y: number };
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

const roundRect = ({ top, left, width, height }: Rect, r = 14) =>
    `M${left + r} ${top}h${width - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${height - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - width}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - height}a${r} ${r} 0 0 1 ${r} ${-r}Z`;

// Room the card needs under the highlight before it goes above it instead.
const CARD_SPACE = 230;

/** Dims the page and points at one control at a time. Shows nothing until the control is on screen. */
export function SpotlightTour({
    steps,
    onDone,
    onStep,
    canSkip,
    doneLabel,
    onTarget
}: {
    steps: readonly TourStep[];
    /** Finished, skipped, or closed with Escape. */
    onDone: () => void;
    /** Called as each step starts, to bring its control on screen. */
    onStep?: (step: number) => void;
    canSkip?: boolean;
    /** What the last button says, instead of Got it or Done. */
    doneLabel?: string;
    /** Makes the control itself work while it's lit. Without this, only the card's buttons do. */
    onTarget?: () => void;
}) {
    const [step, setStep] = useState(0);
    const [rect, setRect] = useState<Rect | null>(null);
    const [alsoRect, setAlsoRect] = useState<Rect | null>(null);
    const cardRef = useRef<HTMLDivElement>(null);
    const onStepRef = useRef(onStep);
    onStepRef.current = onStep;
    const onDoneRef = useRef(onDone);
    onDoneRef.current = onDone;
    const s = steps[step];

    const measure = useCallback(() => {
        const next = visibleRect(s.targets);
        const also = s.alsoLit ? visibleRect([s.alsoLit]) : null;
        setRect((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
        setAlsoRect((prev) => (JSON.stringify(prev) === JSON.stringify(also) ? prev : also));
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
            if (e.key === 'Tab' && cardRef.current) {
                // Stay on the card: the page behind it is dimmed.
                e.preventDefault();
                cardRef.current.classList.add('tour__card--keys');
                const buttons = [...cardRef.current.querySelectorAll('button')];
                const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
                buttons[(at + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
                return;
            }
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
    const pad = typeof s.pad === 'object' ? s.pad : { x: s.pad ?? 6, y: s.pad ?? 6 };
    const hole = { top: rect.top - pad.y, left: rect.left - pad.x, width: rect.width + pad.x * 2, height: rect.height + pad.y * 2 };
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
            {alsoRect && (
                <svg className="tour__shade" width={vw} height={vh} aria-hidden="true">
                    <path fillRule="evenodd" d={`M0 0H${vw}V${vh}H0Z${roundRect(hole)}${roundRect(alsoRect)}`} />
                </svg>
            )}
            <div className={`tour__hole${alsoRect ? ' tour__hole--ring' : ''}`} style={hole} aria-hidden="true" />
            {/* The card says it in words, and its buttons are the ones for the keyboard. */}
            {onTarget && <button type="button" className="tour__target" style={hole} tabIndex={-1} aria-hidden="true" onClick={onTarget} />}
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
                    <Button onClick={() => (last ? onDone() : setStep(step + 1))}>{!last ? 'Next' : doneLabel ? doneLabel : steps.length > 1 ? 'Done' : 'Got it'}</Button>
                </div>
            </div>
        </div>,
        document.body
    );
}
