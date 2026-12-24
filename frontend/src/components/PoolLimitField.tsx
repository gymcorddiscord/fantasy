import { useEffect, useRef, useState } from 'react';
import { ChevronDownIcon, SegmentedToggle } from 'gymcord-design-system';
import { conferencesOf, inSchools, joinParts, LimitParts, partsOf, PoolCheck, PoolLimit, schoolsLabel } from '../lib/draftPool';
import type { Gymnast } from '../lib/api';

/** Off unless the host turns it on. Then class, schools and one per school can be combined, and it says if that's enough gymnasts. */
export function PoolLimitField({
    value,
    onChange,
    onOpen,
    everyone,
    check,
    draftsOnSite
}: {
    value: PoolLimit;
    onChange: (limit: PoolLimit) => void;
    /** Time to load the gymnasts. */
    onOpen: () => void;
    /** Every active gymnast, for the list of conferences. Null while loading. */
    everyone: Gymnast[] | null;
    check: PoolCheck;
    draftsOnSite: boolean;
}) {
    const [open, setOpen] = useState(value !== null);
    const p = partsOf(value);
    const set = (change: Partial<LimitParts>) => onChange(joinParts({ ...p, ...change }));
    return (
        <div className="ls-field">
            <label className="ls-check">
                <input
                    type="checkbox"
                    checked={open}
                    onChange={(e) => {
                        setOpen(e.target.checked);
                        if (e.target.checked) onOpen();
                        else onChange(null);
                    }}
                />
                Limit who can be drafted
            </label>
            {open && (
                <div className="pool-limit pl">
                    <div className="pl__row">
                        <span className="ls-label">Class</span>
                        <SegmentedToggle
                            size="sm"
                            value={p.freshmen ? 'freshmen' : 'all'}
                            onChange={(v) => set({ freshmen: v === 'freshmen' })}
                            options={[
                                { value: 'all', label: 'Every class' },
                                { value: 'freshmen', label: 'Freshmen only' }
                            ]}
                        />
                    </div>
                    <div className="pl__row">
                        <span className="ls-label">Schools</span>
                        <SchoolsMenu value={p.schools} everyone={everyone} count={check.count} short={!check.ok} onChange={(schools) => set({ schools })} />
                    </div>
                    <label className="ls-check">
                        <input type="checkbox" checked={p.onePerSchool} onChange={(e) => set({ onePerSchool: e.target.checked })} />
                        Only one gymnast per school on each team
                    </label>
                    {check.text && (
                        <p className={`cl-deadline${check.ok ? '' : ' cl-deadline--error'}`} role="status">
                            {check.text}
                            {!check.ok && ` Let more gymnasts in${check.fits ? `, or make teams ${check.fits} or smaller` : ''}.`}
                        </p>
                    )}
                    {check.warning && <p className="ls-warn">{check.warning}</p>}
                    <p className="ls-fine">
                        Waivers and trades follow this too. You can change it until {draftsOnSite ? 'the draft starts' : 'Week 1 locks'}. Don’t see what you want?{' '}
                        <a className="pool-limit__ask" href="#/feedback" target="_blank" rel="noreferrer">
                            Request it in feedback
                        </a>
                    </p>
                </div>
            )}
        </div>
    );
}

/** Tick any number of divisions and conferences. It stays open until you tap Done or outside it. */
function SchoolsMenu({
    value,
    everyone,
    count,
    short,
    onChange
}: {
    value: string[];
    everyone: Gymnast[] | null;
    count: string | null;
    /** Too few gymnasts. */
    short: boolean;
    onChange: (schools: string[]) => void;
}) {
    const [open, setOpen] = useState(false);
    const box = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        box.current?.scrollIntoView({ block: 'nearest' });
        const outside = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
        document.addEventListener('mousedown', outside);
        return () => document.removeEventListener('mousedown', outside);
    }, [open]);
    const divisions = value.filter((x) => x.startsWith('division:'));
    /** Every school of this conference is already in one of these divisions. */
    const inDivisions = (c: string, divs: string[]) => divs.length > 0 && (everyone ?? []).filter((g) => inSchools(g, c)).every((g) => divs.some((d) => inSchools(g, d)));
    /** Kept in the order of the menu. A conference inside a ticked division says nothing new, so it isn't saved. */
    function toggle(x: string) {
        const next = value.includes(x) ? value.filter((v) => v !== x) : [...value, x];
        const divs = next.filter((v) => v.startsWith('division:')).sort();
        const confs = next.filter((v) => v.startsWith('conference:') && !inDivisions(v, divs)).sort((a, b) => a.localeCompare(b));
        onChange([...divs, ...confs]);
    }
    const row = (x: string, label: string) => {
        const included = x.startsWith('conference:') && inDivisions(x, divisions);
        return (
            <label key={x} className="ls-check pl__opt">
                <input type="checkbox" checked={included || value.includes(x)} disabled={included} onChange={() => toggle(x)} />
                {label}
            </label>
        );
    };
    return (
        <div className="gds-dropdown pl__menu" ref={box} onKeyDown={(e) => e.key === 'Escape' && open && (e.stopPropagation(), setOpen(false))}>
            <button type="button" className="gds-dropdown__trigger" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
                <span className="gds-dropdown__label">{value.length === 0 ? 'Every school' : value.length > 3 ? `${schoolsLabel(value.slice(0, 1))} and ${value.length - 1} more` : schoolsLabel(value)}</span>
                <ChevronDownIcon size={16} className={`gds-dropdown__chevron${open ? ' gds-dropdown__chevron--open' : ''}`} />
            </button>
            {open && (
                <div className="pl__opts">
                    <div className="pl__optlist">
                        <fieldset>
                            <legend>Divisions</legend>
                            {['I', 'II', 'III'].filter((d) => everyone?.some((g) => inSchools(g, `division:${d}`))).map((d) => row(`division:${d}`, `Division ${d}`))}
                        </fieldset>
                        <fieldset>
                            <legend>Conferences</legend>
                            {(everyone ? conferencesOf(everyone) : []).map((c) => row(`conference:${c}`, c))}
                        </fieldset>
                    </div>
                    <div className="pl__optfoot">
                        <button type="button" disabled={value.length === 0} onClick={() => onChange([])}>
                            Clear
                        </button>
                        <span className={short ? 'pl__short' : undefined} role="status">
                            {count}
                        </span>
                        <button type="button" onClick={() => setOpen(false)}>
                            Done
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
