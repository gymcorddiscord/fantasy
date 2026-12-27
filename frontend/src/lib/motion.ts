import { useLayoutEffect, useRef, type RefObject } from 'react';
import { markTipSeen, tipSeen, type Tip } from './seenTips';

/**
 * Small movements. Rules for a new one: it answers a tap or shows what changed, it's over in about a quarter of a
 * second (the Leaderboard's glide and the score lines take longer, because there's more to follow), nobody waits for
 * it, and nothing moves for people who ask their device for less motion.
 */
const EASE = 'cubic-bezier(0.2, 0, 0, 1)';
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** When a pop-up last closed. One that takes another's place just appears, or the page behind would flash. */
let closedAt = -Infinity;

/** Eases in the pop-up inside `box` when it opens: phones slide it up a little, computers fade it in. */
export function usePopIn(box: RefObject<HTMLElement | null>, open: boolean) {
    useLayoutEffect(() => {
        if (!open) return;
        const back = box.current?.querySelector('.gds-dialog-backdrop');
        const panel = back?.querySelector('.gds-dialog');
        if (back && panel && performance.now() - closedAt > 100 && !still()) {
            const fullScreen = panel.clientWidth >= window.innerWidth;
            // Quicker when it covers the page, or both pages' text would show at once.
            back.animate({ opacity: [0, 1] }, { duration: fullScreen ? 120 : 200, easing: 'ease-out' });
            if (fullScreen) panel.animate({ transform: ['translateY(28px)', 'none'] }, { duration: 220, easing: EASE });
        }
        return () => {
            closedAt = performance.now();
        };
    }, [box, open]);
}

/**
 * Glides a list's rows from last week's places to this week's, once per `tip`. Each row says the place it had in
 * data-from. `ready` is when the rows are on the page and their scores are in.
 */
export function useGlideOnce(box: RefObject<HTMLElement | null>, tip: Tip, ready: boolean) {
    useLayoutEffect(() => {
        if (!ready || still() || tipSeen(tip)) return;
        const rows = [...(box.current?.querySelectorAll<HTMLElement>('[data-from]') ?? [])];
        const before = [...rows].sort((a, b) => Number(a.dataset.from) - Number(b.dataset.from));
        if (rows.every((r, i) => r === before[i])) return;
        markTipSeen(tip);
        const list = rows[0].parentElement!;
        list.classList.add('lb-gliding');
        /** How far each row is from its old place. offsetTop is where a row belongs, even while it moves. */
        const offsets = () => {
            const gap = rows[1].offsetTop - rows[0].offsetTop - rows[0].offsetHeight;
            let top = rows[0].offsetTop;
            return before.map((r) => {
                const by = top - r.offsetTop;
                top += r.offsetHeight + gap;
                return by;
            });
        };
        const path = (by: number) => ({ transform: [`translateY(${by}px)`, 'none'] });
        const glides = offsets().map((by, i) => {
            const r = before[i];
            // Your own row stays in sight. Teams on their way up pass over the ones they overtake.
            const yours = r.matches('.lb-row--you, .is-you') || r.querySelector('.lb-card--you') !== null;
            r.style.zIndex = yours ? '2' : by > 0 ? '1' : '0';
            // A moment to see the old order first.
            return r.animate(path(by), { duration: 600, delay: 300, easing: 'cubic-bezier(0.3, 0, 0.1, 1)', fill: 'backwards' });
        });
        // The site's own font can land after the rows do and make them taller.
        if (document.fonts.status === 'loading') {
            document.fonts.ready.then(() => offsets().forEach((by, i) => (glides[i].effect as KeyframeEffect).setKeyframes(path(by))));
        }
        Promise.allSettled(glides.map((g) => g.finished)).then(() => {
            list.classList.remove('lb-gliding');
            rows.forEach((r) => r.style.removeProperty('z-index'));
        });
    }, [box, tip, ready]);
}

/** True once `on` has turned on while this was on the page, not when it opened that way. */
export function useTurnedOn(on: boolean): boolean {
    const was = useRef(on);
    const turned = useRef(false);
    if (was.current !== on) {
        was.current = on;
        turned.current = on;
    }
    return turned.current;
}

/** True once `count` has gone up while this was on the page, not when it opened that way or went back down. */
export function useWentUp(count: number): boolean {
    const was = useRef(count);
    const up = useRef(false);
    if (was.current !== count) {
        up.current = count > was.current;
        was.current = count;
    }
    return up.current;
}
