import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeftIcon, ChevronRightIcon } from 'gymcord-design-system';

/**
 * Previous / next arrows on either side of the design system's week switcher,
 * turning it into one pill: ‹ Week 3 › with the status tag underneath. The
 * middle still opens the full week list. The stable site builds from the same
 * design system, so the arrows are rendered into its switcher from here.
 */
export function WeekArrows({ week, min, max, onChange }: { week: number; min: number; max: number; onChange: (week: number) => void }) {
    const [root, setRoot] = useState<HTMLElement | null>(null);

    useEffect(() => {
        let raf = 0;
        const find = () => {
            const el = document.querySelector<HTMLElement>('.gds-app-header .gds-week-switcher-root');
            if (el) {
                el.classList.add('week-pill');
                setRoot(el);
            } else raf = requestAnimationFrame(find);
        };
        find();
        return () => cancelAnimationFrame(raf);
    }, []);

    if (!root) return null;
    const prev = week - 1;
    const next = week + 1;
    return createPortal(
        <>
            <button
                type="button"
                className="week-pill__arrow week-pill__arrow--prev"
                aria-label={`Week ${prev}`}
                title={`Week ${prev}`}
                disabled={prev < min}
                onClick={() => onChange(prev)}
            >
                <ChevronLeftIcon size={16} />
            </button>
            <button
                type="button"
                className="week-pill__arrow week-pill__arrow--next"
                aria-label={`Week ${next}`}
                title={`Week ${next}`}
                disabled={next > max}
                onClick={() => onChange(next)}
            >
                <ChevronRightIcon size={16} />
            </button>
        </>,
        root
    );
}
