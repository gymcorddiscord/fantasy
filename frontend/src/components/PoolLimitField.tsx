import { useEffect, useRef, useState } from 'react';
import { ChevronDownIcon, SegmentedToggle } from 'gymcord-design-system';
import { conferencesOf, inSchools, joinParts, LimitParts, partsOf, PoolCheck, PoolLimit, schoolsLabel } from '../lib/draftPool';
import { byConference, lineAbove } from '../lib/conferences';
import type { Gymnast } from '../lib/api';
import { MOBILE_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import { FullScreen, PickPage, useCloseMenu, type PickOption } from './PickPage';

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
    // A list can't be made here, so turning the limit off and on again brings it back.
    const [list] = useState(p.only);
    const set = (change: Partial<LimitParts>) => onChange(joinParts({ ...p, ...change }));
    return (
        <div className="ls-field">
            <label className="ls-check">
                <input
                    type="checkbox"
                    checked={open}
                    onChange={(e) => {
                        setOpen(e.target.checked);
                        if (e.target.checked) {
                            onOpen();
                            if (list) set({ only: list });
                        } else onChange(null);
                    }}
                />
                Limit who can be drafted
            </label>
            {open && (
                <div className="pool-limit pl">
                    {p.only && <p className="ls-fine">Only {p.only.size} gymnasts from this league’s list can be drafted.</p>}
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

/** Tick any number of divisions and conferences, on the same page as the gymnast filters. */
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
    const full = useMediaQuery(MOBILE_QUERY);
    const box = useRef<HTMLDivElement>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    function close() {
        setOpen(false);
        trigger.current?.focus();
    }
    useCloseMenu(open, box, close, { outside: !full });
    useEffect(() => {
        if (open && !full) box.current?.scrollIntoView({ block: 'nearest' });
    }, [open, full]);
    const divisions = value.filter((x) => x.startsWith('division:'));
    /** Every school of this conference is already in one of these divisions. */
    const inDivisions = (c: string, divs: string[]) => divs.length > 0 && (everyone ?? []).filter((g) => inSchools(g, c)).every((g) => divs.some((d) => inSchools(g, d)));
    /** Kept in the order of the menu. A conference inside a ticked division says nothing new, so it isn't saved. */
    function toggle(x: string) {
        const next = value.includes(x) ? value.filter((v) => v !== x) : [...value, x];
        const divs = next.filter((v) => v.startsWith('division:')).sort();
        const confs = next.filter((v) => v.startsWith('conference:') && !inDivisions(v, divs)).sort((a, b) => byConference(a.slice(11), b.slice(11)));
        onChange([...divs, ...confs]);
    }
    const conferences = everyone ? conferencesOf(everyone) : [];
    const line = lineAbove(conferences);
    const within = (x: string) => divisions.find((d) => inDivisions(x, [d])) ?? (inDivisions(x, divisions) ? divisions[0] : undefined);
    const option = (x: string): PickOption => {
        const d = x.startsWith('conference:') ? within(x) : undefined;
        return { value: x, name: schoolsLabel([x]), within: d && schoolsLabel([d]) };
    };
    const page = (
        <PickPage
            title="Schools"
            groups={[
                { title: 'Divisions', options: ['I', 'II', 'III'].map((d) => `division:${d}`).filter((d) => everyone?.some((g) => inSchools(g, d))).map(option) },
                { title: 'Conferences', options: conferences.map((c) => option(`conference:${c}`)), line: line && `conference:${line}` }
            ].filter((g) => g.options.length > 0)}
            on={value.map((x) => ({ value: x, name: schoolsLabel([x]) }))}
            toggle={toggle}
            clear={() => onChange([])}
            back={close}
            bare={!full}
            status={
                count && (
                    <p className={`pp__status${short ? ' pp__status--short' : ''}`} role="status">
                        {count}
                    </p>
                )
            }
            done={{ label: 'Done', onClick: close }}
            focusSearch={!full}
        />
    );
    return (
        <div className="gds-dropdown pl__menu" ref={box}>
            <button type="button" ref={trigger} className="gds-dropdown__trigger" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
                <span className="gds-dropdown__label">{value.length === 0 ? 'Every school' : value.length > 3 ? `${schoolsLabel(value.slice(0, 1))} and ${value.length - 1} more` : schoolsLabel(value)}</span>
                <ChevronDownIcon size={16} className={`gds-dropdown__chevron${open ? ' gds-dropdown__chevron--open' : ''}`} />
            </button>
            {open &&
                (full ? (
                    <FullScreen name="Schools">
                        {page}
                    </FullScreen>
                ) : (
                    <div className="pl__opts">{page}</div>
                ))}
        </div>
    );
}
