import { useEffect, useRef, useState } from 'react';
import { ChevronDownIcon } from 'gymcord-design-system';

export interface SeasonOption {
    value: string;
    label: string;
    /** Why it has no scores, such as "Coming soon". Then it can't be picked. */
    none?: string;
}

/** The heading over a gymnast's numbers, which is also where you switch season. Just a heading when there's one season. */
export function SeasonPick({ options, value, onChange }: { options: SeasonOption[]; value: string; onChange: (value: string) => void }) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    const button = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (!open) return;
        const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
        // Escape closes only this, not the pop-up it's in.
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            e.preventDefault();
            setOpen(false);
            button.current?.focus();
        };
        document.addEventListener('pointerdown', onDown);
        document.addEventListener('keydown', onKey, true);
        return () => {
            document.removeEventListener('pointerdown', onDown);
            document.removeEventListener('keydown', onKey, true);
        };
    }, [open]);

    const label = options.find((o) => o.value === value)?.label;
    if (options.length < 2) return <h4 className="gsheet__label">{label}</h4>;
    return (
        <div className="gds-dropdown gsheet__season" ref={ref}>
            <h4>
                <button ref={button} type="button" className="gds-dropdown__trigger" aria-expanded={open} onClick={() => setOpen(!open)}>
                    <span className="gds-dropdown__label">{label}</span>
                    <ChevronDownIcon size={16} className={`gds-dropdown__chevron${open ? ' gds-dropdown__chevron--open' : ''}`} />
                </button>
            </h4>
            {open && (
                <div className="gds-dropdown__menu" role="listbox" aria-label="Season">
                    {options.map((o) => (
                        <button
                            key={o.value}
                            type="button"
                            role="option"
                            aria-selected={o.value === value}
                            disabled={o.none != null}
                            className={`gds-dropdown__item${o.value === value ? ' gds-dropdown__item--selected' : ''}`}
                            onClick={() => {
                                onChange(o.value);
                                setOpen(false);
                                button.current?.focus();
                            }}
                        >
                            {o.label}
                            {o.none && <small>{o.none}</small>}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
