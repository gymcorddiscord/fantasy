import { RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * For the turn card and tabs that stay at the top of the draft room. Once
 * you've scrolled past the card it shrinks to one line and the tabs move up
 * under it. `boxRef` is the sticky element and has one child, which is the
 * part you see. The box keeps its full height when the card shrinks, so
 * nothing on the page moves; the empty part lets the list show and be tapped.
 */
export function usePinned(boxRef: RefObject<HTMLElement>, markRef: RefObject<HTMLElement>, /** Whether they're on the page yet. */ shown: boolean) {
    const [small, setSmall] = useState(false);
    const full = useRef(0);
    /** How much shorter the small version is. A guess until it has been seen once. */
    const saved = useRef(90);

    // The banner on the test site is above it.
    const pinnedAt = () => parseFloat(getComputedStyle(boxRef.current!).top) || 0;

    useLayoutEffect(() => {
        const box = boxRef.current;
        const inside = box?.firstElementChild as HTMLElement | null | undefined;
        if (!box || !inside) return;
        const measure = () => {
            const h = inside.offsetHeight;
            if (small) saved.current = Math.max(0, full.current - h);
            else {
                full.current = h;
                box.style.height = `${h}px`;
            }
            box.parentElement?.style.setProperty('--ld-pin-h', `${h}px`);
        };
        measure();
        const watch = new ResizeObserver(measure);
        watch.observe(inside);
        return () => watch.disconnect();
    }, [small, shown, boxRef]);

    useEffect(() => {
        const check = () => {
            if (!boxRef.current || !markRef.current) return;
            setSmall(markRef.current.getBoundingClientRect().top < pinnedAt() - saved.current);
        };
        check();
        window.addEventListener('scroll', check, { passive: true });
        window.addEventListener('resize', check);
        return () => {
            window.removeEventListener('scroll', check);
            window.removeEventListener('resize', check);
        };
    }, [shown, boxRef, markRef]);

    /** Where to scroll so what's under the tabs starts right below them, with the card small. */
    const listTop = () => window.scrollY + (markRef.current?.getBoundingClientRect().top ?? 0) - pinnedAt() + saved.current + 1;
    return { small, listTop };
}
