import { useEffect, useMemo, useRef, useState } from 'react';
import { CloseIcon, InjuryIcon } from 'gymcord-design-system';
import type { Gymnast } from '../lib/api';

export interface PoolFilter {
    /** Any of these. Empty means everyone. */
    classYears: string[];
    divisions: string[];
    conference: string;
    /** School slugs. Any of these. Empty means everyone. */
    schools: string[];
    hideInjured: boolean;
}
export const NO_POOL_FILTER: PoolFilter = { classYears: [], divisions: [], conference: '', schools: [], hideInjured: false };
/** In the live draft room, injured gymnasts are hidden until you ask for them. */
export const DRAFT_ROOM_FILTER: PoolFilter = { ...NO_POOL_FILTER, hideInjured: true };

const CLASSES = [
    { value: 'FR', short: 'Fr', name: 'Freshman' },
    { value: 'SO', short: 'So', name: 'Sophomore' },
    { value: 'JR', short: 'Jr', name: 'Junior' },
    { value: 'SR', short: 'Sr', name: 'Senior' },
    { value: '5TH', short: '5th', name: 'Fifth year' }
];
const DIVISIONS = [
    { value: 'Div I', short: 'I', name: 'Div I' },
    { value: 'Div II', short: 'II', name: 'Div II' },
    { value: 'Div III', short: 'III', name: 'Div III' }
];

export function passesPoolFilter(g: Gymnast, f: PoolFilter): boolean {
    // Redshirts (R-SO, R-JR) count with their class.
    if (f.classYears.length > 0 && !f.classYears.includes(g.classYear?.toUpperCase().replace(/^R-/, '') ?? '')) return false;
    if (f.divisions.length > 0 && !f.divisions.includes(g.team.division ?? '')) return false;
    if (f.schools.length > 0 && !f.schools.includes(g.team.slug)) return false;
    if (f.hideInjured && g.injuryStatus && g.injuryStatus !== 'healthy') return false;
    return !f.conference || g.team.conference === f.conference;
}

/** The filters people need less often, in a menu that opens over the list. Closed, each one that's on shows as a tag to tap off. */
export function PoolFilters({
    gymnasts,
    value,
    start = NO_POOL_FILTER,
    onChange,
    total,
    pickSchools
}: {
    gymnasts: Gymnast[];
    value: PoolFilter;
    /** What Clear goes back to. */
    start?: PoolFilter;
    onChange: (f: PoolFilter) => void;
    /** How many gymnasts match right now. */
    total: number;
    /** Also offer schools. */
    pickSchools?: boolean;
}) {
    const [open, setOpen] = useState(false);
    const wrapRef = useRef<HTMLDivElement>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);

    const conferencesIn = (divisions: string[]) =>
        [...new Set(gymnasts.filter((g) => divisions.length === 0 || divisions.includes(g.team.division ?? '')).map((g) => g.team.conference))]
            .filter((c): c is string => Boolean(c))
            .sort();
    const conferences = useMemo(() => conferencesIn(value.divisions), [gymnasts, value.divisions]);

    const schools = useMemo(() => {
        const bySlug = new Map(gymnasts.map((g) => [g.team.slug, g.team]));
        return [...bySlug.values()].sort((a, b) => a.shortName.localeCompare(b.shortName));
    }, [gymnasts]);
    const schoolName = (slug: string) => schools.find((s) => s.slug === slug)?.shortName ?? slug;
    // Only schools that fit the division and conference, so a choice here always finds someone.
    const schoolsLeft = schools.filter(
        (s) =>
            !value.schools.includes(s.slug) &&
            (value.divisions.length === 0 || value.divisions.includes(s.division ?? '')) &&
            (!value.conference || s.conference === value.conference)
    );

    useEffect(() => {
        if (!open) return;
        // On click, not mousedown: closing brings the tags back, and rows moving mid-tap would lose the tap.
        const onClick = (e: MouseEvent) => {
            if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            // Close this menu only, not the pop-up it's in.
            e.stopPropagation();
            close();
        };
        document.addEventListener('click', onClick, true);
        window.addEventListener('keydown', onKey, true);
        return () => {
            document.removeEventListener('click', onClick, true);
            window.removeEventListener('keydown', onKey, true);
        };
    }, [open]);

    function close() {
        setOpen(false);
        buttonRef.current?.focus();
    }

    const flip = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
    const setClasses = (v: string) => onChange({ ...value, classYears: flip(value.classYears, v) });
    /** Schools picked earlier that no longer fit are let go, so the filters never rule each other out. */
    function narrow(divisions: string[], conference: string) {
        const fits = (slug: string) => {
            const s = schools.find((x) => x.slug === slug);
            return (divisions.length === 0 || divisions.includes(s?.division ?? '')) && (!conference || s?.conference === conference);
        };
        onChange({ ...value, divisions, conference, schools: value.schools.filter(fits) });
    }
    function setDivisions(v: string) {
        const divisions = flip(value.divisions, v);
        narrow(divisions, conferencesIn(divisions).includes(value.conference) ? value.conference : '');
    }
    const setSchools = (v: string) => onChange({ ...value, schools: flip(value.schools, v) });

    const tags = [
        ...CLASSES.filter((c) => value.classYears.includes(c.value)).map((c) => ({ name: c.name, off: () => setClasses(c.value) })),
        ...DIVISIONS.filter((d) => value.divisions.includes(d.value)).map((d) => ({ name: d.name, off: () => setDivisions(d.value) })),
        ...(value.conference ? [{ name: value.conference, off: () => onChange({ ...value, conference: '' }) }] : []),
        ...value.schools.map((slug) => ({ name: schoolName(slug), off: () => setSchools(slug) })),
        ...(value.hideInjured && !start.hideInjured ? [{ name: 'Injured hidden', off: () => onChange({ ...value, hideInjured: false }) }] : []),
        // On computers the Show injured button already says so.
        ...(!value.hideInjured && start.hideInjured ? [{ name: 'Injured shown', off: () => onChange({ ...value, hideInjured: true }), phoneOnly: true }] : [])
    ];

    const choices = (label: string, options: typeof CLASSES, on: string[], pick: (v: string) => void) => (
        <div className="pf__row" role="group" aria-label={label}>
            <span>{label}</span>
            <span className="pf__choices">
                {options.map((o) => (
                    <button key={o.value} type="button" aria-label={o.name} aria-pressed={on.includes(o.value)} onClick={() => pick(o.value)}>
                        {o.short}
                    </button>
                ))}
            </span>
        </div>
    );

    return (
        <>
            <div className="pf" ref={wrapRef}>
                <button
                    ref={buttonRef}
                    type="button"
                    className={`pf__button${open ? ' pf__button--on' : ''}`}
                    aria-label={tags.length > 0 ? `More filters, ${tags.length} on` : 'More filters'}
                    title="More filters"
                    aria-expanded={open}
                    onClick={() => setOpen(!open)}
                >
                    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                        <path d="M3 6h14M6 10h8M8.5 14h3" />
                    </svg>
                </button>
                {open && (
                    <div className="pf__panel" role="group" aria-label="More filters">
                        {choices('Class', CLASSES, value.classYears, setClasses)}
                        {choices('Division', DIVISIONS, value.divisions, setDivisions)}
                        <label className="pf__row">
                            <span>Conference</span>
                            <select value={value.conference} onChange={(e) => narrow(value.divisions, e.target.value)}>
                                <option value="">Any</option>
                                {conferences.map((c) => (
                                    <option key={c} value={c}>
                                        {c}
                                    </option>
                                ))}
                            </select>
                        </label>
                        {pickSchools && (
                            <>
                                <label className="pf__row">
                                    <span>School</span>
                                    <select value="" onChange={(e) => e.target.value && setSchools(e.target.value)}>
                                        <option value="">{value.schools.length > 0 ? 'Add another' : 'Any'}</option>
                                        {schoolsLeft.map((s) => (
                                            <option key={s.slug} value={s.slug}>
                                                {s.shortName}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                {value.schools.length > 0 && (
                                    <div className="pf__tags pf__tags--in">
                                        {value.schools.map((slug) => (
                                            <button key={slug} type="button" aria-label={`Remove school: ${schoolName(slug)}`} onClick={() => setSchools(slug)}>
                                                {schoolName(slug)}
                                                <CloseIcon />
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </>
                        )}
                        <label className="pf__row">
                            <span className="pf__injured">
                                <InjuryIcon size={18} /> Hide injured
                            </span>
                            <input type="checkbox" checked={value.hideInjured} onChange={(e) => onChange({ ...value, hideInjured: e.target.checked })} />
                        </label>
                        <div className="pf__foot">
                            {tags.length > 0 && (
                                <button type="button" className="dl-link" onClick={() => onChange(start)}>
                                    Clear
                                </button>
                            )}
                            <button type="button" className="pf__show" onClick={close}>
                                Show {total.toLocaleString()} {total === 1 ? 'gymnast' : 'gymnasts'}
                            </button>
                        </div>
                    </div>
                )}
            </div>
            {/* The menu shows what's on while it's open. Leaving these out keeps it from moving under your finger. */}
            {!open && tags.length > 0 && (
                <div className="pf__tags">
                    {tags.map((t) => (
                        <button key={t.name} type="button" className={'phoneOnly' in t ? 'pf__tag--phone' : undefined} aria-label={`Remove filter: ${t.name}`} onClick={t.off}>
                            {t.name}
                            <CloseIcon />
                        </button>
                    ))}
                </div>
            )}
        </>
    );
}
