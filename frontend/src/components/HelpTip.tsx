import { ReactNode, useEffect, useId, useRef, useState } from 'react';

/** A small "?" that explains the control beside it: on hover or keyboard focus, or with a tap on phones. */
export function HelpTip({ label, children }: { label: string; children: ReactNode }) {
    const [open, setOpen] = useState(false);
    const id = useId();
    const wrapRef = useRef<HTMLSpanElement>(null);
    const byMouse = useRef(false);

    useEffect(() => {
        if (!open) return;
        const onDown = (e: PointerEvent) => {
            if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setOpen(false);
        };
        document.addEventListener('pointerdown', onDown);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('pointerdown', onDown);
            document.removeEventListener('keydown', onKey);
        };
    }, [open]);

    return (
        <span
            className="help-tip"
            ref={wrapRef}
            onPointerEnter={(e) => e.pointerType === 'mouse' && setOpen(true)}
            onPointerLeave={(e) => e.pointerType === 'mouse' && setOpen(false)}
        >
            <button
                type="button"
                aria-label={label}
                aria-expanded={open}
                aria-describedby={open ? id : undefined}
                onPointerDown={(e) => (byMouse.current = e.pointerType === 'mouse')}
                onFocus={(e) => e.target.matches(':focus-visible') && setOpen(true)}
                onBlur={() => setOpen(false)}
                // Hovering already opened it for a mouse, so a click shouldn't close it.
                onClick={() => setOpen(byMouse.current || !open)}
            >
                <span aria-hidden="true">?</span>
            </button>
            {open && (
                <span className="help-tip__text" role="tooltip" id={id}>
                    {children}
                </span>
            )}
        </span>
    );
}
