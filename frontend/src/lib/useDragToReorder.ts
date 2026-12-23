import { RefObject, useEffect, useRef } from 'react';
import Sortable from 'sortablejs';

/** How close to the edge a dragged row starts scrolling. */
const EDGE = 80;

/** Where the page starts, under whatever stays at the top of the screen. A pop-up covers all of that. */
function pageTop(list: HTMLElement) {
    if (list.closest('[role="dialog"]')) return 0;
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
        const sortable = Sortable.create(el, {
            handle: '.dls__grip',
            draggable: 'li',
            animation: 150,
            forceFallback: true,
            ghostClass: 'dls__row--ghost',
            fallbackClass: 'dls__row--drag',
            // The row looks picked up as soon as the grabber is touched, and follows from the first small move.
            // There's no hold: a finger that moved before it was over scrolled the page instead.
            // The grabber's touch-action (league.css) keeps the page still.
            chosenClass: 'dls__row--held',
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
        return () => {
            watch(false);
            sortable.destroy();
        };
    }, [listRef, enabled]);
}
