import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDownIcon } from 'gymcord-design-system';
import { conferencesOf, inSchools, joinParts, LimitParts, partsOf, PoolCheck, PoolLimit, schoolName, schoolsOf, schoolsShort, poolProblem } from '../lib/draftPool';
import { byConference, lineAbove } from '../lib/conferences';
import type { Gymnast } from '../lib/api';
import { MOBILE_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import { clashesWith } from '../lib/everyTeam';
import { MoreOptions } from './MoreOptions';
import { PoolList } from './PoolList';
import { Radio } from './Radio';
import { FullScreen, PickPage, useCloseMenu, type PickOption } from './PickPage';

/**
 * Who can be drafted, in folded lines that show the answer. Each asks one thing: who's in the draft pool, then what each team can have.
 * Under the lines it says if that's enough gymnasts.
 */
export function PoolLimitField({
    value,
    onChange,
    onOpen,
    everyone,
    check,
    note,
    onPending,
    aliases,
    each,
    children
}: {
    value: PoolLimit;
    onChange: (limit: PoolLimit) => void;
    /** Time to load the gymnasts. */
    onOpen: () => void;
    /** Every active gymnast, for the list of conferences. Null while loading. */
    everyone: Gymnast[] | null;
    check: PoolCheck;
    /** Added to the last line, once there's a limit. */
    note?: string;
    /** Pasted names aren't on the list yet: don't let the host save or go on without them. */
    onPending: (pending: boolean) => void;
    /** For a draft on this site: players can draft aliases, and then none of the limits apply. */
    aliases?: { on: boolean; /** Why they can't be chosen here. */ blocked?: string | false; set: (on: boolean) => void; more: ReactNode };
    /** For a draft on this site: every team drafts one of each kind. */
    each?: { on: boolean; /** Why it can't be chosen here. */ blocked?: string | null; /** What stops the host from saving. */ alert?: string; set: (on: boolean) => void; /** Under it once it's on. */ more: ReactNode };
    /** More lines like these. */
    children?: ReactNode;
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
    // Choosing schools opens the page of them. Back out of it with nothing picked and it's anyone again.
    const [picking, setPicking] = useState(false);
    const bySchool = !aliases?.on && (p.schools.length > 0 || picking);
    const schoolBox = useRef<HTMLInputElement>(null);
    const set = (change: Partial<LimitParts>) => onChange(joinParts({ ...p, ...change }));
    function choose(change: Partial<LimitParts>, schools = false) {
        if (aliases?.on) aliases.set(false);
        setPicking(schools);
        setPending(false);
        set({ schools: [], only: null, ...change });
    }
    function donePicking() {
        setPicking(false);
        if (p.schools.length === 0) kept.current.schools = [];
        // The page took the focus with it, unless it closed because something else was tapped.
        requestAnimationFrame(() => document.activeElement === document.body && schoolBox.current?.focus());
    }
    // Chosen, with nobody on it yet.
    const empty = p.only?.size === 0;
    const short = !empty && !check.ok;
    const says = check.text && !empty && (
        <p className={`cl-deadline${check.ok ? '' : ' cl-deadline--error'}`} role="status">
            {check.ok ? check.text : poolProblem(value, check)}
        </p>
    );
    const whose = p.schools.length > 0 || p.only !== null;
    const who = whose || p.freshmen || p.leftovers;
    // Which gymnasts, then which of those: "SEC, freshmen", or "Freshmen only" by itself.
    const chosen = p.only ? `Your list of ${p.only.size}` : p.schools.length > 0 ? schoolsShort(p.schools) : bySchool ? 'No schools yet' : null;
    const answer = [chosen, p.freshmen && (chosen || p.leftovers ? (chosen ? 'freshmen' : 'Freshmen') : 'Freshmen only'), p.leftovers && (chosen || p.freshmen ? 'leftover league' : 'Leftover league')].filter(Boolean).join(', ') || 'Anyone';
    // A team can have one per school or one of each, not both, so choosing one lets go of the other.
    const limit = p.onePerSchool ? 'One per school' : each?.on ? 'One of each' : null;
    const eachBlocked = each && (each.blocked || clashesWith(joinParts({ ...p, onePerSchool: false })));
    // Lines that can't go together say so in both places.
    const noLeftovers = each?.on && 'Doesn’t work with one of each on every team, under Limits.';
    const noFreshmen = p.onePerSchool ? 'Doesn’t work with one gymnast per school, under Limits.' : noLeftovers;
    const noOnePerSchool = p.freshmen && 'Doesn’t work with freshmen only';
    const limitTo = (to: 'school' | 'each' | null) => {
        if (p.onePerSchool !== (to === 'school')) set({ onePerSchool: to === 'school' });
        if (to === 'each' || each?.on) each?.set(to === 'each');
    };
    return (
        <>
            <div className="who">
                <MoreOptions
                    title="Gymnasts"
                    hint={aliases?.on || who || pasting || bySchool ? undefined : 'Schools, freshmen, your own list and more'}
                    current={aliases?.on ? 'Aliases' : pasting ? 'Names not added yet' : empty ? 'No names yet' : answer}
                    alert={pasting || (short && who)}
                    // Coming back to it with too few gymnasts: what to do about it is inside.
                    startOpen={short && who}
                    onToggle={(open) => {
                        if (open) onOpen();
                        // Folded away with nobody on the list: that's no list, and it shouldn't hold up the form.
                        else if (empty && !pasting) set({ only: null });
                    }}
                >
                    <div className="pool-limit pl" role="radiogroup" aria-label="Gymnasts">
                        <Radio name="who" label="Anyone" on={!aliases?.on && !bySchool && !p.only} onChange={() => choose({})} />
                        <SchoolsMenu
                            tick={
                                <Radio
                                    box={schoolBox}
                                    name="who"
                                    label="Only some schools"
                                    note="By division, conference or school"
                                    on={bySchool}
                                    onChange={() => {
                                        onOpen();
                                        choose({ schools: kept.current.schools }, true);
                                    }}
                                />
                            }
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
                            <Radio name="who" label="Only gymnasts on my list" note={p.only?.size ? undefined : 'Paste their names'} on={!aliases?.on && p.only !== null} onChange={() => choose({ only: kept.current.only })} />
                            {p.only && <PoolList ids={p.only} everyone={everyone} says={null} onChange={(only) => set({ only })} onPending={setPending} />}
                            {empty && !pasting && <p className="ls-fine">Add at least one name, or choose Anyone.</p>}
                        </div>
                        {aliases && (
                            <div className="pl__part">
                                <Radio
                                    name="who"
                                    label="Aliases"
                                    note={aliases.blocked || 'Draft names (e.g. Pokemon, ice skaters, female basketball players). Each is a secret gymnast. Limits and themes don’t apply.'}
                                    disabled={Boolean(aliases.blocked)}
                                    on={aliases.on}
                                    onChange={() => {
                                        setPicking(false);
                                        setPending(false);
                                        onChange(null);
                                        aliases.set(true);
                                    }}
                                />
                                {aliases.on && <p className="ls-fine al-more">{aliases.more}</p>}
                            </div>
                        )}
                    </div>
                    {!aliases?.on && (
                        <div className="pool-limit pl pl__also">
                            <label className="ls-check">
                                <input type="checkbox" checked={p.freshmen} disabled={!p.freshmen && Boolean(noFreshmen)} onChange={(e) => set({ freshmen: e.target.checked })} />
                                <span>
                                    Freshmen only
                                    <small>{noFreshmen || 'From the gymnasts you chose above'}</small>
                                </span>
                            </label>
                            <label className="ls-check">
                                <input type="checkbox" checked={p.leftovers} disabled={!p.leftovers && Boolean(noLeftovers)} onChange={(e) => set({ leftovers: e.target.checked })} />
                                <span>
                                    Leftover league
                                    <small>{noLeftovers || 'Players can only draft from gymnasts they don’t already have on their other Gymcord Fantasy teams.'}</small>
                                </span>
                            </label>
                        </div>
                    )}
                </MoreOptions>
                {!aliases?.on && (
                    <MoreOptions title="Limits" hint={limit ? undefined : 'What each team can have, like one per school'} current={each?.alert ?? (limit || 'None')} alert={Boolean(each?.alert) || (short && !who)} startOpen={Boolean(each?.alert) || (short && !who)} onToggle={(open) => open && onOpen()}>
                        <div className="pool-limit pl" role="radiogroup" aria-label="Limits">
                            <Radio name="limits" label="No limits" on={!limit} onChange={() => limitTo(null)} />
                            <Radio name="limits" label="Only one gymnast per school on each team" note={noOnePerSchool || 'AKA “one and done”'} on={p.onePerSchool} disabled={!p.onePerSchool && Boolean(noOnePerSchool)} onChange={() => limitTo('school')} />
                            {each && <Radio name="limits" label="Every team has one of each" note={eachBlocked || 'One of each kind, like a senior and a transfer, in any round'} on={each.on} disabled={!each.on && Boolean(eachBlocked)} onChange={() => limitTo('each')} />}
                        </div>
                        {each?.on && each.more}
                    </MoreOptions>
                )}
                {!aliases?.on && children}
                {(says || check.warning || value !== null) && !aliases?.on && (
                    <div className="who__says">
                        {says}
                        {check.warning && <p className="ls-warn">{check.warning}</p>}
                        {value !== null && <p className="ls-fine">Waivers and trades follow this too.{note && ` ${note}`}</p>}
                    </div>
                )}
            </div>
            <AskForMore />
        </>
    );
}

/** The last line about who can be drafted. */
const AskForMore = () => (
    <p className="ls-fine ask-more">
        Don’t see what you want?{' '}
        <a className="pool-limit__ask" href="#/feedback" target="_blank" rel="noreferrer">
            Request it in feedback
        </a>
    </p>
);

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
    /** The choice that turns this on. */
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
