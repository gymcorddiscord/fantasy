import { useLayoutEffect } from 'react';

/**
 * Keeps --sticky-offset at the bottom edge of the fixed header (and the test
 * banner above it), so `position: sticky` headings stop right under it. On
 * phones the header shrinks as you scroll, which is why it's measured live.
 */
export function useStickyOffset() {
    useLayoutEffect(() => {
        const root = document.documentElement;
        const shell = document.querySelector<HTMLElement>('.gds-app-header-shell');
        if (!shell) return;
        const update = () => root.style.setProperty('--sticky-offset', `${Math.round(shell.getBoundingClientRect().bottom)}px`);
        update();
        const observer = new ResizeObserver(update);
        observer.observe(shell);
        window.addEventListener('resize', update);
        return () => {
            observer.disconnect();
            window.removeEventListener('resize', update);
            root.style.removeProperty('--sticky-offset');
        };
    }, []);
}
