import { useEffect, useMemo, useRef, useState } from 'react';
import type { Gymnast } from '../lib/api';

export interface PoolFilter {
    classYear: string;
    division: string;
    conference: string;
}
export const NO_POOL_FILTER: PoolFilter = { classYear: '', division: '', conference: '' };

const CLASSES = [
    ['FR', 'Freshman'],
    ['SO', 'Sophomore'],
    ['JR', 'Junior'],
    ['SR', 'Senior'],
    ['5TH', 'Fifth year']
];
const DIVISIONS = ['Div I', 'Div II', 'Div III'];

export function passesPoolFilter(g: Gymnast, f: PoolFilter): boolean {
    // Redshirts (R-SO, R-JR) count with their class.
    if (f.classYear && g.classYear?.toUpperCase().replace(/^R-/, '') !== f.classYear) return false;
    if (f.division && g.team.division !== f.division) return false;
    return !f.conference || g.team.conference === f.conference;
}

/** Three-dot menu with the filters people need less often. Opens in place on phones. */
export function PoolFilters({ gymnasts, value, onChange }: { gymnasts: Gymnast[]; value: PoolFilter; onChange: (f: PoolFilter) => void }) {
    const [open, setOpen] = useState(false);
    const wrapRef = useRef<HTMLDivElement>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const count = Object.values(value).filter(Boolean).length;

    const conferencesIn = (division: string) =>
        [...new Set(gymnasts.filter((g) => !division || g.team.division === division).map((g) => g.team.conference))]
            .filter((c): c is string => Boolean(c))
            .sort();
    const conferences = useMemo(() => conferencesIn(value.division), [gymnasts, value.division]);

    useEffect(() => {
        if (!open) return;
        const onDown = (e: MouseEvent) => {
            if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            // Close this menu only, not the pop-up it's in.
            e.stopPropagation();
            setOpen(false);
            buttonRef.current?.focus();
        };
        document.addEventListener('mousedown', onDown);
        window.addEventListener('keydown', onKey, true);
        return () => {
            document.removeEventListener('mousedown', onDown);
            window.removeEventListener('keydown', onKey, true);
        };
    }, [open]);

    const select = (label: string, key: keyof PoolFilter, options: string[][]) => (
        <label>
            <span>{label}</span>
            <select
                value={value[key]}
                onChange={(e) => {
                    const next = { ...value, [key]: e.target.value };
                    if (key === 'division' && !conferencesIn(next.division).includes(next.conference)) next.conference = '';
                    onChange(next);
                }}
            >
                <option value="">Any</option>
                {options.map(([v, text]) => (
                    <option key={v} value={v}>
                        {text ?? v}
                    </option>
                ))}
            </select>
        </label>
    );

    return (
        <div className="pf" ref={wrapRef}>
            <button
                ref={buttonRef}
                type="button"
                className={`pf__button${count > 0 ? ' pf__button--on' : ''}`}
                aria-label={count > 0 ? `More filters, ${count} on` : 'More filters'}
                title="More filters"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
            >
                <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                    <circle cx="4" cy="10" r="1.7" />
                    <circle cx="10" cy="10" r="1.7" />
                    <circle cx="16" cy="10" r="1.7" />
                </svg>
                {count > 0 && <span>{count}</span>}
            </button>
            {open && (
                <div className="pf__panel" role="group" aria-label="More filters">
                    {select('Class', 'classYear', CLASSES)}
                    {select('Division', 'division', DIVISIONS.map((d) => [d]))}
                    {select('Conference', 'conference', conferences.map((c) => [c]))}
                    {count > 0 && (
                        <button type="button" className="dl-link" onClick={() => onChange(NO_POOL_FILTER)}>
                            Clear these filters
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}
