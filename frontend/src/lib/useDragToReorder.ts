import { RefObject, useEffect, useRef } from 'react';
import Sortable from 'sortablejs';

/** How close to the edge a dragged row starts scrolling. */
const EDGE = 80;
/** A finger has to rest this long on the grabber to pick a row up. One that swipes sooner scrolls the page. */
const REST_MS = 120;
/** A resting finger still wobbles this much. */
const WOBBLE = 10;
/** A finger that lands this soon after the page moved is stopping it or scrolling on, not picking up a row. */
const SCROLLING_MS = 150;

/** Where the page starts, under whatever stays at the top of the screen. A pop-up covers all of that, and the live draft's side panel scrolls by itself below it. */
function pageTop(list: HTMLElement) {
    if (list.closest('[role="dialog"], .ld-side__in')) return 0;
    const pinned = Array.from(document.querySelectorAll('.gds-app-header-shell, .ld-pin'), (el) => el.getBoundingClientRect());
    return Math.max(0, ...pinned.filter((b) => b.top <= EDGE).map((b) => b.bottom));
}

/**
 * Drag rows of a list by their grabber. The list itself stays React's: a drop
 * puts the row back where React left it, then `onMove` reorders the data.
 * `enabled` turns it on once the list element is on the page. If rows can
 * disappear on their own, hold them still while `onDragging` says so.
 */
export function useDragToReorder(listRef: RefObject<HTMLElement>, enabled: boolean, onMove: (from: number, to: number) => void, onDragging?: (on: boolean) => void) {
    const onMoveRef = useRef(onMove);
    onMoveRef.current = onMove;
    const onDraggingRef = useRef(onDragging);
    onDraggingRef.current = onDragging;
    useEffect(() => {
        const el = listRef.current;
        if (!enabled || !el) return;
        // Sortable measures from the top of the screen, where the menu is. Without this, a long list only
        // scrolled up with the finger on top of the menu.
        const nearEdge = (e: PointerEvent | TouchEvent) => {
            const y = 'touches' in e ? e.touches[0].clientY : e.clientY;
            sortable.option('scrollSensitivity', y < window.innerHeight / 2 ? Math.max(EDGE, pageTop(el) + EDGE / 2) : EDGE);
        };
        const watch = (on: boolean) => {
            for (const move of ['pointermove', 'touchmove'] as const) {
                if (on) document.addEventListener(move, nearEdge, { capture: true, passive: true });
                else document.removeEventListener(move, nearEdge, { capture: true });
            }
        };
        let scrolledAt = -Infinity;
        const onScroll = () => (scrolledAt = performance.now());
        // Sortable stops the page from scrolling only once a row moves. On iPhones that's one move too late.
        let held = false;
        const keepStill = (e: TouchEvent) => {
            if (held && e.cancelable) e.preventDefault();
        };
        const sortable = Sortable.create(el, {
            handle: '.dls__grip',
            draggable: 'li',
            animation: 150,
            forceFallback: true,
            ghostClass: 'dls__row--ghost',
            fallbackClass: 'dls__row--drag',
            // The thumb that scrolls a phone runs right over the grabbers, so a swipe there has to scroll.
            // The row looks picked up after a short rest, and follows from the first small move after it.
            delay: REST_MS,
            delayOnTouchOnly: true,
            touchStartThreshold: WOBBLE,
            filter: (e: Event) => (e as PointerEvent).pointerType !== 'mouse' && performance.now() - scrolledAt < SCROLLING_MS,
            preventOnFilter: false,
            chosenClass: 'dls__row--held',
            onChoose: () => (held = true),
            onUnchoose: () => (held = false),
            fallbackTolerance: 3,
            scrollSensitivity: EDGE,
            scrollSpeed: 14,
            onStart: () => {
                watch(true);
                onDraggingRef.current?.(true);
            },
            onEnd: ({ item, from, oldIndex, newIndex }) => {
                watch(false);
                if (oldIndex == null || newIndex == null || oldIndex === newIndex) return onDraggingRef.current?.(false);
                item.remove();
                from.insertBefore(item, from.children[oldIndex] ?? null);
                onMoveRef.current(oldIndex, newIndex);
                onDraggingRef.current?.(false);
            }
        });
        document.addEventListener('scroll', onScroll, { capture: true, passive: true });
        el.addEventListener('touchmove', keepStill, { passive: false });
        return () => {
            watch(false);
            document.removeEventListener('scroll', onScroll, { capture: true });
            el.removeEventListener('touchmove', keepStill);
            sortable.destroy();
        };
    }, [listRef, enabled]);
}
