import { useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { ChevronDownIcon } from 'gymcord-design-system';
import { conferencesOf, inSchools, joinParts, LimitParts, partsOf, PoolCheck, PoolLimit, poolShort, schoolName, schoolsOf, schoolsShort, poolProblem } from '../lib/draftPool';
import { byConference, lineAbove } from '../lib/conferences';
import type { Gymnast } from '../lib/api';
import { MOBILE_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import { MoreOptions } from './MoreOptions';
import { PoolList } from './PoolList';
import { FullScreen, PickPage, useCloseMenu, type PickOption } from './PickPage';

/** One line that says who can be drafted. Opened, it's two pairs, with one or neither picked from each: some schools or the host's own list, then freshmen only or one per school. A leftover league goes with any of them. It says if that's enough gymnasts. */
export function PoolLimitField({
    value,
    onChange,
    onOpen,
    everyone,
    check,
    draftsOnSite,
    onPending,
    aliases,
    flat = false
}: {
    value: PoolLimit;
    onChange: (limit: PoolLimit) => void;
    /** Time to load the gymnasts. */
    onOpen: () => void;
    /** Every active gymnast, for the list of conferences. Null while loading. */
    everyone: Gymnast[] | null;
    check: PoolCheck;
    draftsOnSite: boolean;
    /** Pasted names aren't on the list yet: don't let the host save or go on without them. */
    onPending: (pending: boolean) => void;
    /** For a draft on this site: players can draft aliases, and then none of the limits apply. `need` is how many the draft takes. */
    aliases?: { on: boolean; set: (on: boolean) => void; more: ReactNode };
    /** A page of its own: nothing to open, and "Anyone" is a choice too. */
    flat?: boolean;
}) {
    // Names still in the box.
    const [pasting, setPasting] = useState(false);
    const setPending = (on: boolean) => {
        setPasting(on);
        onPending(on);
    };
    const p = partsOf(value);
    // Going to the other choice and back doesn't lose what was picked or pasted.
    const kept = useRef<{ schools: string[]; only: Set<number> }>({ schools: [], only: new Set() });
    if (p.schools.length > 0) kept.current.schools = p.schools;
    if (p.only?.size) kept.current.only = p.only;
    // Ticking the box opens the page of schools. Back out of it with nothing picked and the box is empty again.
    const [picking, setPicking] = useState(false);
    const bySchool = p.schools.length > 0 || picking;
    const schoolBox = useRef<HTMLInputElement>(null);
    function tickSchools(on: boolean) {
        setPicking(on);
        if (on) onOpen();
        set({ schools: on ? kept.current.schools : [], ...(on && { only: null }) });
    }
    function donePicking() {
        setPicking(false);
        if (p.schools.length === 0) kept.current.schools = [];
        // The page took the focus with it, unless it closed because something else was tapped.
        requestAnimationFrame(() => document.activeElement === document.body && schoolBox.current?.focus());
    }
    const set = (change: Partial<LimitParts>) => onChange(joinParts({ ...p, ...change }));
    const enough = check.text && (
        <p className={`cl-deadline${check.ok ? '' : ' cl-deadline--error'}`} role="status">
            {check.ok ? check.text : poolProblem(value, check)}
        </p>
    );
    // Ticked, with nobody on it yet.
    const empty = p.only?.size === 0;
    const short = !empty && !check.ok;
    const aliasTick = aliases && (
        <Tick
            className="pl__alias"
            label="Aliases"
            note="Draft names (e.g. Pokemon, ice skaters, female basketball players). Each is a secret gymnast."
            on={aliases.on}
            onChange={(on) => {
                setPicking(false);
                setPending(false);
                if (on) onChange(null);
                aliases.set(on);
            }}
        />
    );
    const choices = aliases?.on ? (
        <div className={`pool-limit pl${flat ? ' pl--flat' : ''}`}>
            {flat && <Tick label="Anyone" on={false} onChange={() => aliases.set(false)} />}
            {aliasTick}
            <p className="ls-fine al-more">{aliases.more}</p>
        </div>
    ) : (
        <div className={`pool-limit pl${flat ? ' pl--flat' : ''}`}>
            {flat ? (
                <>
                    <Tick
                        label="Anyone"
                        on={value === null && !picking}
                        onChange={() => {
                            setPicking(false);
                            setPending(false);
                            onChange(null);
                        }}
                    />
                    {aliasTick}
                    <p className="cl-deadline">Or set limits. Pick up to one from each group:</p>
                </>
            ) : (
                <>
                    {aliasTick}
                    <p className="cl-deadline">{value ? 'Tap a pick again to take it off.' : 'Pick one from each group, or none for anyone.'}</p>
                </>
            )}
            <div className="pl__limits">
                <SchoolsMenu
                    tick={<Tick box={schoolBox} label="Only some schools" note="By division, conference or school" on={bySchool} onChange={tickSchools} />}
                    on={bySchool}
                    open={picking}
                    setOpen={(open) => (open ? setPicking(true) : donePicking())}
                    value={p.schools}
                    everyone={everyone}
                    count={check.count}
                    short={!check.ok}
                    onChange={(schools) => set({ schools })}
                />
                <div className="pl__part">
                    <Tick
                        label="Only gymnasts on my list"
                        note={p.only?.size ? undefined : 'Paste their names'}
                        on={p.only !== null}
                        onChange={(on) => {
                            setPicking(false);
                            set(on ? { only: kept.current.only, schools: [] } : { only: null });
                        }}
                    />
                    {p.only && <PoolList ids={p.only} everyone={everyone} says={enough} onChange={(only) => set({ only })} onPending={setPending} />}
                    {empty && !pasting && <p className="ls-fine">Add at least one name, or take this off.</p>}
                </div>
            </div>
            <div className="pl__also">
                <Tick label="Freshmen only" on={p.freshmen} onChange={(freshmen) => set({ freshmen, onePerSchool: false })} />
                <Tick label="Only one gymnast per school on each team" on={p.onePerSchool} onChange={(onePerSchool) => set({ onePerSchool, freshmen: false })} />
            </div>
            <div className="pl__also">
                <Tick label="Leftover league" note="Players can only draft from gymnasts they don’t already have in other Gymcord Fantasy teams" on={p.leftovers} onChange={(leftovers) => set({ leftovers })} />
            </div>
            {!p.only && enough}
            {check.warning && <p className="ls-warn">{check.warning}</p>}
            {/* When creating a league, there's nothing to follow until something is picked, and no room to spare on a phone. */}
            {(!flat || value !== null) && <p className="ls-fine">
                Waivers and trades follow this too.{!flat && ` You can change it until ${draftsOnSite ? 'the draft starts' : 'Week 1 locks'}.`}
            </p>}
            {!flat && <AskForMore />}
        </div>
    );
    if (flat) return choices;
    return (
        <MoreOptions
            title="Who can be drafted"
            current={aliases?.on ? 'Aliases' : pasting ? 'Names not added yet' : short ? (p.onePerSchool ? 'Not enough schools' : 'Too few gymnasts') : empty ? 'No names yet' : poolShort(value)}
            alert={pasting || short}
            // Coming back to it with too few gymnasts: what to do about it is inside.
            startOpen={short}
            onToggle={(open) => {
                if (open) onOpen();
                // Folded away with nobody on the list: that's no list, and it shouldn't hold up the form.
                else if (empty && !pasting) set({ only: null });
            }}
        >
            {choices}
        </MoreOptions>
    );
}

/** The last line about who can be drafted. */
export const AskForMore = () => (
    <p className="ls-fine ask-more">
        Don’t see what you want?{' '}
        <a className="pool-limit__ask" href="#/feedback" target="_blank" rel="noreferrer">
            Request it in feedback
        </a>
    </p>
);

/** One choice, with a smaller line under it if it needs one. Tapping it again takes it off, which a radio button can't do. */
function Tick({ box, className, label, note, on, onChange }: { box?: Ref<HTMLInputElement>; className?: string; label: string; note?: string; on: boolean; onChange: (on: boolean) => void }) {
    return (
        <label className={`ls-check${className ? ` ${className}` : ''}`}>
            <input ref={box} type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
            <span>
                {label}
                {note && <small>{note}</small>}
            </span>
        </label>
    );
}

/** Tick any number of divisions, conferences and schools, on the same page as the gymnast filters. */
function SchoolsMenu({
    tick,
    on,
    open,
    setOpen,
    value,
    everyone,
    count,
    short,
    onChange
}: {
    /** The box that turns this on. */
    tick: ReactNode;
    on: boolean;
    open: boolean;
    setOpen: (open: boolean) => void;
    value: string[];
    everyone: Gymnast[] | null;
    count: string | null;
    /** Too few gymnasts. */
    short: boolean;
    onChange: (schools: string[]) => void;
}) {
    const full = useMediaQuery(MOBILE_QUERY);
    const box = useRef<HTMLDivElement>(null);
    const close = () => setOpen(false);
    useCloseMenu(open, box, close, { outside: !full });
    useEffect(() => {
        if (open && !full) box.current?.scrollIntoView({ block: 'nearest' });
    }, [open, full]);
    const divisions = value.filter((x) => x.startsWith('division:'));
    const groups = value.filter((x) => !x.startsWith('school:'));
    const schools = useMemo(() => schoolsOf(everyone ?? []), [everyone]);
    /** Every school of this conference, or this school, is already in one of these. */
    const covered = (x: string, by: string[]) => by.length > 0 && (everyone ?? []).filter((g) => inSchools(g, x)).every((g) => by.some((b) => inSchools(g, b)));
    /** Kept in the order of the menu. A conference inside a ticked division, or a school inside either, says nothing new, so it isn't saved. */
    function toggle(x: string) {
        const next = value.includes(x) ? value.filter((v) => v !== x) : [...value, x];
        const divs = next.filter((v) => v.startsWith('division:')).sort();
        const confs = next.filter((v) => v.startsWith('conference:') && !covered(v, divs)).sort((a, b) => byConference(a.slice(11), b.slice(11)));
        const ones = next.filter((v) => v.startsWith('school:') && !covered(v, [...divs, ...confs])).sort((a, b) => schoolName(a).localeCompare(schoolName(b)));
        onChange([...divs, ...confs, ...ones]);
    }
    const conferences = everyone ? conferencesOf(everyone) : [];
    const line = lineAbove(conferences);
    const within = (x: string, by: string[]) => {
        const one = by.find((b) => covered(x, [b])) ?? (covered(x, by) ? by[0] : undefined);
        return one && schoolName(one);
    };
    const option = (x: string): PickOption => ({ value: x, name: schoolName(x), within: x.startsWith('conference:') ? within(x, divisions) : undefined });
    const page = (
        <PickPage
            title="Schools"
            groups={[
                { title: 'Divisions', tab: 'Division', options: ['I', 'II', 'III'].map((d) => `division:${d}`).filter((d) => everyone?.some((g) => inSchools(g, d))).map(option) },
                { title: 'Conferences', tab: 'Conference', options: conferences.map((c) => option(`conference:${c}`)), line: line && `conference:${line}` },
                {
                    title: 'Schools',
                    tab: 'School',
                    search: `Search ${schools.length} schools`,
                    options: schools.map((t) => {
                        const x = `school:${t.shortName}`;
                        return { value: x, name: t.shortName, slug: t.slug, fullName: t.name, note: t.conference ?? undefined, within: within(x, groups) };
                    })
                }
            ].filter((g) => g.options.length > 0)}
            on={value.map((x) => ({ value: x, name: schoolName(x) }))}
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
        <div className="pl__part" ref={box}>
            {tick}
            {on && (
                <div className="gds-dropdown pl__menu">
                    <button type="button" className="gds-dropdown__trigger" aria-expanded={open} onClick={() => setOpen(!open)}>
                        <span className="gds-dropdown__label">{value.length === 0 ? 'Pick schools' : schoolsShort(value)}</span>
                        <ChevronDownIcon size={16} className={`gds-dropdown__chevron${open ? ' gds-dropdown__chevron--open' : ''}`} />
                    </button>
                    {open && (full ? <FullScreen name="Schools">{page}</FullScreen> : <div className="pl__opts">{page}</div>)}
                </div>
            )}
        </div>
    );
}
