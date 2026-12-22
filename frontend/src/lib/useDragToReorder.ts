import { RefObject, useEffect, useRef } from 'react';
import Sortable from 'sortablejs';

/**
 * Drag rows of a list by their grabber. The list itself stays React's: a drop
 * puts the row back where React left it, then `onMove` reorders the data.
 * `enabled` turns it on once the list element is on the page.
 */
export function useDragToReorder(listRef: RefObject<HTMLElement>, enabled: boolean, onMove: (from: number, to: number) => void) {
    const onMoveRef = useRef(onMove);
    onMoveRef.current = onMove;
    useEffect(() => {
        const el = listRef.current;
        if (!enabled || !el) return;
        const sortable = Sortable.create(el, {
            handle: '.dls__grip',
            draggable: 'li',
            animation: 150,
            forceFallback: true,
            ghostClass: 'dls__row--ghost',
            fallbackClass: 'dls__row--drag',
            // On touch, a short hold picks a row up. A swipe that starts on the grabber still scrolls the page.
            delay: 150,
            delayOnTouchOnly: true,
            touchStartThreshold: 5,
            // Start scrolling a little before the finger reaches the header or the bottom of the screen.
            scrollSensitivity: 80,
            scrollSpeed: 14,
            onEnd: ({ item, from, oldIndex, newIndex }) => {
                if (oldIndex == null || newIndex == null || oldIndex === newIndex) return;
                item.remove();
                from.insertBefore(item, from.children[oldIndex] ?? null);
                onMoveRef.current(oldIndex, newIndex);
            }
        });
        return () => sortable.destroy();
    }, [listRef, enabled]);
}
