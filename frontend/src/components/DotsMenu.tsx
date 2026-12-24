import { useEffect, useRef, useState, type ReactNode } from 'react';

/** A page's less-used actions, behind three dots. */
export function DotsMenu({ label, glow = false, onGlowOver, items }: { label: string; /** Pulses, for a first visit. */ glow?: boolean; onGlowOver?: () => void; items: { icon: ReactNode; label: string; disabled?: boolean; onSelect: () => void }[] }) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (!open) return;
        const onDoc = (e: MouseEvent) => {
            if (!ref.current?.contains(e.target as Node)) setOpen(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            setOpen(false);
            buttonRef.current?.focus();
        };
        document.addEventListener('mousedown', onDoc);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', onDoc);
            document.removeEventListener('keydown', onKey);
        };
    }, [open]);

    return (
        <div className={`lu-menu${glow ? ' lu-glow' : ''}`} ref={ref} onAnimationEnd={onGlowOver}>
            <button ref={buttonRef} type="button" className="lu-menu__button" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => {
                onGlowOver?.();
                setOpen((o) => !o);
            }}>
                <span aria-hidden="true">•••</span>
            </button>
            {open && (
                <div className="lu-menu__list" role="menu">
                    {items.map((i) => (
                        <button
                            key={i.label}
                            type="button"
                            role="menuitem"
                            disabled={i.disabled}
                            onClick={() => {
                                setOpen(false);
                                i.onSelect();
                            }}
                        >
                            {i.icon}
                            {i.label}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
