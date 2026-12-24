import { ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DraftIcon } from './DraftIcons';

/** Room between the explanation and the edge of the screen. */
const EDGE = 16;

/** A small "?" that explains the control beside it, or another icon that shows what it stands for: on hover or
 * keyboard focus, or with a tap on phones. The explanation is drawn on top of the whole page, so a scrolling panel
 * can't cut it off. `quiet` draws a thin, soft "i" in place of the "?". */
export function HelpTip({ label, quiet = false, icon, children }: { label: string; quiet?: boolean; /** In place of the "?". It then says the label, unless there are children. */ icon?: ReactNode; children?: ReactNode }) {
    const [open, setOpen] = useState(false);
    const id = useId();
    const wrapRef = useRef<HTMLSpanElement>(null);
    const tipRef = useRef<HTMLSpanElement>(null);
    const byMouse = useRef(false);

    useEffect(() => {
        if (!open) return;
        const onDown = (e: PointerEvent) => {
            const at = e.target as Node;
            if (!wrapRef.current?.contains(at) && !tipRef.current?.contains(at)) setOpen(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            // Escape closes only this, not the pop-up it's in.
            e.stopPropagation();
            e.preventDefault();
            setOpen(false);
        };
        const close = () => setOpen(false);
        document.addEventListener('pointerdown', onDown);
        // It stays where it was drawn, so it goes once the button moves.
        window.addEventListener('scroll', close, true);
        window.addEventListener('resize', close);
        document.addEventListener('keydown', onKey, true);
        return () => {
            document.removeEventListener('pointerdown', onDown);
            window.removeEventListener('scroll', close, true);
            window.removeEventListener('resize', close);
            document.removeEventListener('keydown', onKey, true);
        };
    }, [open]);

    // Under the button, or above it when there's no room, and never past the edge of the screen.
    useLayoutEffect(() => {
        const tip = tipRef.current;
        const button = wrapRef.current?.getBoundingClientRect();
        if (!open || !tip || !button) return;
        const { width, height } = tip.getBoundingClientRect();
        const left = Math.min(button.left + button.width / 2 - width / 2, document.documentElement.clientWidth - EDGE - width);
        const below = button.bottom + height + EDGE <= window.innerHeight;
        tip.style.left = `${Math.max(EDGE, left)}px`;
        tip.style.top = `${below ? button.bottom : Math.max(EDGE, button.top - height)}px`;
    }, [open]);

    return (
        <span
            className={`help-tip${quiet ? ' help-tip--quiet' : ''}`}
            ref={wrapRef}
            onPointerEnter={(e) => e.pointerType === 'mouse' && setOpen(true)}
            onPointerLeave={(e) => e.pointerType === 'mouse' && setOpen(false)}
        >
            <button
                type="button"
                aria-label={label}
                aria-expanded={open}
                aria-describedby={open && !icon ? id : undefined}
                onPointerDown={(e) => (byMouse.current = e.pointerType === 'mouse')}
                onFocus={(e) => e.target.matches(':focus-visible') && setOpen(true)}
                onBlur={() => setOpen(false)}
                // Hovering already opened it for a mouse, so a click shouldn't close it.
                onClick={() => setOpen(byMouse.current || !open)}
            >
                {icon ?? <DraftIcon name={quiet ? 'info' : 'question'} size={18} />}
            </button>
            {open &&
                createPortal(
                    <span className={`help-tip__text${icon ? ' help-tip__text--short' : ''}`} role="tooltip" id={id} ref={tipRef}>
                        {children ?? label}
                    </span>,
                    document.body
                )}
        </span>
    );
}
