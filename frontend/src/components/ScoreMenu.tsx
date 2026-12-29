import { useEffect, useRef, useState } from 'react';
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from 'gymcord-design-system';
import { LineupIcon } from './LineupIcons';
import { LIST_SCORES, MORE_LIST_SCORES, type ListScore } from './PoolFilters';

/** The scores your own draft list shows: the design system's dropdown, with the less common ones a tap further. */
export function ScoreMenu({ value, onChange }: { value: ListScore; onChange: (value: ListScore) => void }) {
    const inMore = MORE_LIST_SCORES.some((o) => o.value === value);
    /** Which part of the menu is open. */
    const [open, setOpen] = useState<'main' | 'more' | null>(null);
    const root = useRef<HTMLDivElement>(null);
    const menu = useRef<HTMLDivElement>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    /** Back or More, whichever is on screen. The one that was tapped is gone, so the keyboard carries on here. */
    const turn = useRef<HTMLButtonElement>(null);
    const picked = [...LIST_SCORES, ...MORE_LIST_SCORES].find((o) => o.value === value);

    useEffect(() => {
        if (!open) return;
        const away = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(null);
        const escape = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            setOpen(null);
            trigger.current?.focus();
        };
        document.addEventListener('mousedown', away);
        document.addEventListener('keydown', escape);
        return () => {
            document.removeEventListener('mousedown', away);
            document.removeEventListener('keydown', escape);
        };
    }, [open]);

    // It opens downward, so near the bottom of a phone's screen its last rows would be out of sight.
    useEffect(() => {
        if (open) menu.current?.scrollIntoView({ block: 'nearest' });
    }, [open]);

    const turnTo = (part: 'main' | 'more') => {
        setOpen(part);
        requestAnimationFrame(() => turn.current?.focus({ preventScroll: true }));
    };

    return (
        <div className="gds-dropdown" ref={root}>
            <button ref={trigger} type="button" className="gds-dropdown__trigger" aria-expanded={open !== null} onClick={() => setOpen(open ? null : inMore ? 'more' : 'main')}>
                <span className="gds-dropdown__label">{picked?.label}</span>
                <ChevronDownIcon size={16} className={`gds-dropdown__chevron${open ? ' gds-dropdown__chevron--open' : ''}`} />
            </button>
            {open && (
                <div className="gds-dropdown__menu" ref={menu}>
                    {open === 'more' && (
                        <button ref={turn} type="button" className="gds-dropdown__item dl-scores__back" aria-label="More, back to the first scores" onClick={() => turnTo('main')}>
                            <span className="gds-dropdown__icon"><ChevronLeftIcon size={18} /></span>
                            More
                        </button>
                    )}
                    <div className="dl-scores__options" role="listbox" aria-label={open === 'more' ? 'More scores' : 'Scores'}>
                        {(open === 'more' ? MORE_LIST_SCORES : LIST_SCORES).map((o) => (
                            <button
                                key={o.value}
                                type="button"
                                role="option"
                                aria-selected={o.value === value}
                                className={`gds-dropdown__item${o.value === value ? ' gds-dropdown__item--selected' : ''}`}
                                onClick={() => {
                                    onChange(o.value);
                                    setOpen(null);
                                    trigger.current?.focus({ preventScroll: true });
                                }}
                            >
                                <span className="gds-dropdown__icon">{o.icon}</span>
                                {o.label}
                            </button>
                        ))}
                    </div>
                    {open === 'main' && (
                        <button ref={turn} type="button" className={`gds-dropdown__item dl-scores__more${inMore ? ' gds-dropdown__item--selected' : ''}`} onClick={() => turnTo('more')}>
                            <span className="gds-dropdown__icon"><LineupIcon name="dots" /></span>
                            More
                            <ChevronRightIcon size={16} className="dl-scores__go" />
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}
