import { useEffect, useRef, useState } from 'react';
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from 'gymcord-design-system';
import { LineupIcon } from './LineupIcons';
import type { ScoreOption } from './scoreChoices';

interface Props<T extends string> {
    options: ScoreOption<T>[];
    /** A tap further, under More. */
    more: ScoreOption<T>[];
    /** Below More, for a choice that isn't a score. */
    last?: ScoreOption<T>;
    value: T;
    onChange: (value: T) => void;
    /** Opens on More if that's where the picked one is. Off where the first page is what people mostly want. */
    opensOnPicked?: boolean;
}

/** A menu of scores: the design system's dropdown, with the less common ones a tap further. */
export function ScoreMenu<T extends string>({ options, more, last, value, onChange, opensOnPicked = true }: Props<T>) {
    const inMore = more.some((o) => o.value === value);
    /** Which part of the menu is open. */
    const [open, setOpen] = useState<'main' | 'more' | null>(null);
    const root = useRef<HTMLDivElement>(null);
    const menu = useRef<HTMLDivElement>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    /** Back or More, whichever is on screen. The one that was tapped is gone, so the keyboard carries on here. */
    const turn = useRef<HTMLButtonElement>(null);
    /** When and where the menu last turned. A double tap's second tap lands on whatever took More's place, and shouldn't pick that. */
    const turned = useRef({ at: 0, x: 0, y: 0 });
    const picked = [...options, ...more, ...(last ? [last] : [])].find((o) => o.value === value);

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

    const turnTo = (part: 'main' | 'more', e: MouseEvent) => {
        turned.current = { at: performance.now(), x: e.clientX, y: e.clientY };
        setOpen(part);
        requestAnimationFrame(() => turn.current?.focus({ preventScroll: true }));
    };

    const choice = (o: ScoreOption<T>) => (
        <button
            key={o.value}
            type="button"
            role="option"
            aria-selected={o.value === value}
            className={`gds-dropdown__item${o.value === value ? ' gds-dropdown__item--selected' : ''}`}
            onClick={(e) => {
                const { at, x, y } = turned.current;
                if (e.detail > 0 && performance.now() - at < 400 && Math.hypot(e.clientX - x, e.clientY - y) < 24) return;
                onChange(o.value);
                setOpen(null);
                trigger.current?.focus({ preventScroll: true });
            }}
        >
            <span className="gds-dropdown__icon">{o.icon}</span>
            {o.label}
            {o.note && <span className="dl-scores__note">{o.note}</span>}
        </button>
    );

    return (
        <div className="gds-dropdown" ref={root}>
            <button ref={trigger} type="button" className="gds-dropdown__trigger" aria-expanded={open !== null} onClick={() => setOpen(open ? null : inMore && opensOnPicked ? 'more' : 'main')}>
                {picked && <span className="gds-dropdown__icon">{picked.icon}</span>}
                <span className="gds-dropdown__label">{picked?.label}</span>
                <ChevronDownIcon size={16} className={`gds-dropdown__chevron${open ? ' gds-dropdown__chevron--open' : ''}`} />
            </button>
            {open && (
                <div className="gds-dropdown__menu" ref={menu}>
                    {open === 'more' && (
                        <button ref={turn} type="button" className="gds-dropdown__item dl-scores__back" aria-label="More, back to the first scores" onClick={(e) => turnTo('main', e.nativeEvent)}>
                            <span className="gds-dropdown__icon"><ChevronLeftIcon size={18} /></span>
                            More
                        </button>
                    )}
                    <div className="dl-scores__options" role="listbox" aria-label={open === 'more' ? 'More scores' : 'Scores'}>
                        {(open === 'more' ? more : options).map(choice)}
                    </div>
                    {open === 'main' && (
                        <button ref={turn} type="button" className={`gds-dropdown__item dl-scores__more${inMore ? ' gds-dropdown__item--selected' : ''}`} onClick={(e) => turnTo('more', e.nativeEvent)}>
                            <span className="gds-dropdown__icon"><LineupIcon name="dots" /></span>
                            More
                            <ChevronRightIcon size={16} className="dl-scores__go" />
                        </button>
                    )}
                    {open === 'main' && last && <div className="dl-scores__options" role="listbox" aria-label="Order">{choice(last)}</div>}
                </div>
            )}
        </div>
    );
}
