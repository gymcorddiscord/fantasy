import { useEffect } from 'react';

/**
 * Keeps a pop-up form open when someone clicks outside it, or lets go of the mouse there after selecting text.
 * Escape closes an open menu (icons, date, waiver day) first. With no menu open it closes the pop-up only if
 * escapeCloses is set.
 */
export function useNoStrayClose(active: boolean, { escapeCloses }: { escapeCloses: boolean }) {
    useEffect(() => {
        if (!active) return;
        function onClick(e: MouseEvent) {
            if ((e.target as Element).classList.contains('gds-dialog-backdrop')) e.stopPropagation();
        }
        function onKeyDown(e: KeyboardEvent) {
            if (e.key !== 'Escape') return;
            const openMenu = document.querySelector<HTMLElement>('.gds-dialog [aria-expanded="true"]');
            if (!openMenu && escapeCloses) return;
            e.stopImmediatePropagation();
            openMenu?.click();
            openMenu?.focus();
        }
        document.addEventListener('click', onClick, true);
        document.addEventListener('keydown', onKeyDown, true);
        return () => {
            document.removeEventListener('click', onClick, true);
            document.removeEventListener('keydown', onKeyDown, true);
        };
    }, [active, escapeCloses]);
}
