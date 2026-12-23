import { useLayoutEffect } from 'react';

/**
 * Keeps --sticky-offset at the bottom edge of the header once the page is
 * scrolled, so `position: sticky` headings stop right under it. It's worked out
 * from where the header sticks, not where it is now: on phones the header's top
 * row scrolls away (styles/screens.css), and the offset must not change on the way.
 */
export function useStickyOffset() {
    useLayoutEffect(() => {
        const root = document.documentElement;
        const shell = document.querySelector<HTMLElement>('.gds-app-header-shell');
        if (!shell) return;
        const update = () => root.style.setProperty('--sticky-offset', `${Math.round(shell.offsetHeight + (parseFloat(getComputedStyle(shell).top) || 0))}px`);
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
