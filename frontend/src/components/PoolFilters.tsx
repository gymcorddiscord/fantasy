import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { CheckIcon, CloseIcon, Dialog, GraduationCapIcon, InjuryIcon } from 'gymcord-design-system';
import type { Gymnast, InjuryStatus } from '../lib/api';
import type { StatSort } from '../lib/poolStats';
import { EVENTS, EVENT_LONG, EVENT_SHORT, type Event } from '../lib/lineups';
import { MOBILE_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import { DraftIcon } from './DraftIcons';
import { LineupIcon } from './LineupIcons';
import { SCORE_CHOICES } from './scoreChoices';

type Injury = Exclude<InjuryStatus, 'healthy'>;
/** Most injuries come with no timeline and are saved as short term, so the choice says so. */
const INJURIES: { value: Injury; choice: string; short: string; name: string }[] = [
    { value: 'short_term', choice: 'Short term or unknown', short: 'Short or unknown', name: 'Short term or unknown injuries' },
    { value: 'long_term', choice: 'Long term', short: 'Long', name: 'Long term injuries' }
];

export interface PoolFilter {
    /** Any of these. Empty means everyone. */
    classYears: string[];
    divisions: string[];
    /** Any of these. Empty means everyone. */
    conferences: string[];
    /** School slugs. Any of these. Empty means everyone. */
    schools: string[];
    /** Injuries that keep a gymnast out of the list. */
    hiddenInjuries: Injury[];
}
/** Best averages first, by last name, your own order on a draft list, or by another score where the page offers it. */
export type PoolSort = 'scores' | 'name' | 'order' | StatSort;

interface SortOption {
    value: PoolSort;
    label: string;
    /** After the label, in the open list only. */
    note?: string;
    icon: ReactNode;
}
/** For drafting: the scores on Lineups that sum up a season, in the same order, and freshmen's Level 10 highs. */
export const DRAFT_SORTS: SortOption[] = SCORE_CHOICES.flatMap(({ value, label, icon }): SortOption[] => {
    if (value === 'average') return [{ value: 'scores', label, icon }];
    // Every score here is from last season, so NQS doesn't need to say so.
    if (value === 'nqs') return [{ value, label: 'NQS', icon }];
    if (value === 'median' || value === 'high') return [{ value, label, icon }];
    return [];
}).concat({ value: 'club', label: 'Level 10 high', note: 'FR only', icon: <GraduationCapIcon size={18} /> });

/** On your own draft list. Without stats, only the ones that don't give any away. */
export const listSorts = (statsHidden: boolean): SortOption[] => [
    { value: 'order', label: 'Your order', icon: <DraftIcon name="bookmark" size={18} /> },
    ...(statsHidden ? [] : DRAFT_SORTS),
    { value: 'name', label: 'Last name, A to Z', icon: <LineupIcon name="name" /> }
];

/** A filter only one page has, for something it was asked to show. */
export interface ExtraFilter {
    label: string;
    /** `name` is what its tag says. */
    options: { value: string; short?: string; name: string }[];
    /** Any of these. Empty means everyone. */
    on: string[];
    set: (on: string[]) => void;
    /** Buttons where one is on at a time, buttons, or a list of checkboxes. */
    kind: 'one' | 'any' | 'list';
}

export const NO_POOL_FILTER: PoolFilter = { classYears: [], divisions: [], conferences: [], schools: [], hiddenInjuries: [] };
/** Where people pick gymnasts, long term injuries are hidden until you ask for them. */
export const DRAFT_ROOM_FILTER: PoolFilter = { ...NO_POOL_FILTER, hiddenInjuries: ['long_term'] };

export const CLASSES = [
    { value: 'FR', short: 'FR', name: 'Freshman' },
    { value: 'SO', short: 'SO', name: 'Sophomore' },
    { value: 'JR', short: 'JR', name: 'Junior' },
    { value: 'SR', short: 'SR', name: 'Senior' },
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
    if (f.hiddenInjuries.some((i) => i === g.injuryStatus)) return false;
    return f.conferences.length === 0 || f.conferences.includes(g.team.conference ?? '');
}

/** Left out only because of an injury, so a search can offer to show them. */
export const hiddenByInjury = (g: Gymnast, f: PoolFilter) => !passesPoolFilter(g, f) && passesPoolFilter(g, { ...f, hiddenInjuries: [] });

/** What a set of injuries is called: one kind by its name, both together as "Injured". */
const injuriesName = (list: Injury[]) => (list.length === INJURIES.length ? 'Injured' : INJURIES.find((i) => list.includes(i.value))!.name);

/** "Season high" inside a sentence. NQS and Level 10 keep their capitals. */
const sentence = (label: string) => (/^(NQS|Level)/.test(label) ? label : label[0].toLowerCase() + label.slice(1));

/** More schools or conferences than this share one tag, so the tags don't push the list down. */
const MOST_TAGS = 3;

/** Closes an open menu on a tap outside it or Escape. */
function useCloseMenu(open: boolean, wrapRef: RefObject<HTMLElement | null>, buttonRef: RefObject<HTMLElement | null>, setOpen: (open: boolean) => void) {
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
            setOpen(false);
            buttonRef.current?.focus();
        };
        document.addEventListener('click', onClick, true);
        window.addEventListener('keydown', onKey, true);
        return () => {
            document.removeEventListener('click', onClick, true);
            window.removeEventListener('keydown', onKey, true);
        };
    }, [open]);
}

/** Hides a kind of injury, or shows it again. */
const flipInjury = (f: PoolFilter, i: Injury): PoolFilter => ({ ...f, hiddenInjuries: f.hiddenInjuries.includes(i) ? f.hiddenInjuries.filter((x) => x !== i) : [...f.hiddenInjuries, i] });

/** A switch for each kind of injury. On hides them. */
function InjurySwitches({ value, onChange, short }: { value: PoolFilter; onChange: (f: PoolFilter) => void; /** Shorter names, so both fit on one line of a phone. */ short?: boolean }) {
    return (
        <div className={`pf__switches${short ? ' pf__switches--line' : ''}`} role="group" aria-label="Hide injured">
            {INJURIES.map((i) => (
                <button key={i.value} type="button" role="switch" aria-checked={value.hiddenInjuries.includes(i.value)} className="an-switch" onClick={() => onChange(flipInjury(value, i.value))}>
                    <span>{short ? i.short : i.choice}</span>
                    <span className="an-switch__track" aria-hidden="true" />
                </button>
            ))}
        </div>
    );
}

/** On computers, beside the filter button. Phones have the same choices in the filter menu. */
export function InjuredButton({ value, onChange }: { value: PoolFilter; onChange: (f: PoolFilter) => void }) {
    const [open, setOpen] = useState(false);
    const wrapRef = useRef<HTMLDivElement>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    useCloseMenu(open, wrapRef, buttonRef, setOpen);
    const hidden = INJURIES.filter((i) => value.hiddenInjuries.includes(i.value)).map((i) => i.choice.toLowerCase());
    const says = `Hide injured: ${hidden.join(', ') || 'none'}`;
    return (
        <div className="tr-fa__injured" ref={wrapRef}>
            <button
                ref={buttonRef}
                type="button"
                className={`pf__button${open ? ' pf__button--on' : ''}`}
                aria-expanded={open}
                aria-label={says}
                title={says}
                onClick={() => setOpen(!open)}
            >
                <InjuryIcon size={18} />
                <span>Hide injured</span>
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d={open ? 'M2.5 7.5 6 4l3.5 3.5' : 'M2.5 4.5 6 8l3.5-3.5'} />
                </svg>
            </button>
            {open && (
                <div className="pf__panel pf__panel--injured">
                    {/* Only where there's no room for the button's own words. */}
                    <p aria-hidden="true">Hide injured</p>
                    <InjurySwitches value={value} onChange={onChange} />
                </div>
            )}
        </div>
    );
}

/** Under a search that only an injured gymnast matches: says so, and shows the kinds of injury the matches have. */
export function InjuredMatches({ matches, value, onChange, className }: { matches: Gymnast[]; value: PoolFilter; onChange: (f: PoolFilter) => void; className: string }) {
    if (matches.length === 0) return null;
    const one = matches.length === 1;
    return (
        <p className={className}>
            {one ? '1 injured gymnast matches too.' : `${matches.length} injured gymnasts match too.`}{' '}
            <button type="button" className="dl-link" onClick={() => onChange({ ...value, hiddenInjuries: value.hiddenInjuries.filter((i) => !matches.some((g) => g.injuryStatus === i)) })}>
                Show {one ? 'her' : 'them'}
            </button>
        </p>
    );
}

/** With more choices than this, the list can be searched. */
const SEARCH_FROM = 60;

/** A row that opens a list of checkboxes. The list takes the menu's place, so there's only one thing to scroll. */
function PickSeveral({ label, options, on, pick, open, setOpen }: { label: string; options: { value: string; name: string }[]; on: string[]; pick: (v: string) => void; open: boolean; setOpen: (open: boolean) => void }) {
    const names = options.filter((o) => on.includes(o.value)).map((o) => o.name);
    const [search, setSearch] = useState('');
    const words = search.trim().toLowerCase();
    const listed = options.filter((o) => o.name.toLowerCase().includes(words));
    return (
        <>
            <div className={`pf__row${open ? ' pf__row--open' : ''}`}>
                <span>{label}</span>
                <button type="button" className="pf__several" aria-expanded={open} aria-label={`${label}: ${names.length > 0 ? names.join(', ') : 'Any'}`} onClick={() => setOpen(!open)}>
                    <span>{names.length > 2 ? `${names.length} picked` : names.join(', ') || 'Any'}</span>
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d={open ? 'M2.5 7.5 6 4l3.5 3.5' : 'M2.5 4.5 6 8l3.5-3.5'} />
                    </svg>
                </button>
            </div>
            {open && (
                <div className="pf__list" role="group" aria-label={label}>
                    {options.length > SEARCH_FROM && <input type="search" className="pf__find" placeholder={`Search ${options.length}`} aria-label={`Search ${label.toLowerCase()}`} value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" />}
                    {listed.length === 0 && <p>No matches.</p>}
                    {listed.map((o) => (
                        <label key={o.value}>
                            <input type="checkbox" checked={on.includes(o.value)} onChange={() => pick(o.value)} />
                            {o.name}
                        </label>
                    ))}
                </div>
            )}
        </>
    );
}

/** A row that opens a list to pick one sort from, the way the lists of checkboxes do. */
function PickSort({ options, value, pick, open, setOpen }: { options: SortOption[]; value: PoolSort; pick: (v: PoolSort) => void; open: boolean; setOpen: (open: boolean) => void }) {
    const on = options.find((o) => o.value === value) ?? options[0];
    return (
        <>
            <div className={`pf__row${open ? ' pf__row--open' : ''}`}>
                <span>Sort by</span>
                <button type="button" className="pf__several" aria-expanded={open} aria-label={`Sort by: ${on.label}`} onClick={() => setOpen(!open)}>
                    <span className="pf__sort">
                        {on.icon}
                        {on.label}
                    </span>
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d={open ? 'M2.5 7.5 6 4l3.5 3.5' : 'M2.5 4.5 6 8l3.5-3.5'} />
                    </svg>
                </button>
            </div>
            {open && (
                <div className="pf__sorts" role="group" aria-label="Sort by">
                    {options.map((o) => (
                        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => pick(o.value)}>
                            {o.icon}
                            <span>
                                {o.label}
                                {o.note && <span className="pf__note"> {o.note}</span>}
                            </span>
                            {o.value === value && <CheckIcon size={16} />}
                        </button>
                    ))}
                </div>
            )}
        </>
    );
}

/** The filters people need less often, in a menu that opens over the list. Closed, each one that's on shows as a tag to tap off. */
export function PoolFilters({
    gymnasts,
    value,
    start = NO_POOL_FILTER,
    onChange,
    total,
    sort,
    event,
    injuredButton,
    season,
    extras = [],
    more,
    fullScreen
}: {
    gymnasts: Gymnast[];
    value: PoolFilter;
    /** What Clear goes back to. */
    start?: PoolFilter;
    onChange: (f: PoolFilter) => void;
    /** How many gymnasts match right now. */
    total: number;
    /** Also offer the list's order, where nothing else on the page does. */
    sort?: { value: PoolSort; onChange: (s: PoolSort) => void; /** More to sort by than averages and name. */ options?: SortOption[] };
    /** Also offer an event, where nothing else on the page does. */
    /** InjuredButton is beside this one on computers, so only phones need its switches in here. */
    injuredButton?: boolean;
    event?: { value: 'all' | Event; onChange: (e: 'all' | Event) => void };
    /** Also offer the season the scores come from. A season without scores yet can't be picked. */
    season?: { value: number; options: { year: number; soon?: boolean }[]; onChange: (year: number) => void };
    extras?: ExtraFilter[];
    /** Where the page's other filters can be turned on. */
    more?: { label: string; onOpen: () => void };
    /** Fill the screen on phones, for a page with a lot to filter by. */
    fullScreen?: boolean;
}) {
    const [open, setOpen] = useState(false);
    /** The list of checkboxes that's open, if one is. */
    const [picking, setPicking] = useState<string | null>(null);
    const full = useMediaQuery(MOBILE_QUERY) && Boolean(fullScreen);
    const wrapRef = useRef<HTMLDivElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);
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
    // A picked school leaves the list once its last gymnast is drafted, but its tag still needs a name.
    const names = useRef(new Map<string, string>());
    for (const s of schools) names.current.set(s.slug, s.shortName);
    const schoolName = (slug: string) => names.current.get(slug) ?? slug;
    // Only schools that fit the division and conference, so a choice here always finds someone.
    const schoolsThatFit = schools.filter(
        (s) =>
            (value.divisions.length === 0 || value.divisions.includes(s.division ?? '')) &&
            (value.conferences.length === 0 || value.conferences.includes(s.conference ?? ''))
    );

    // The menu ends where its pop-up does, because on phones it stays put while the list scrolls. A page can scroll to the rest.
    useLayoutEffect(() => {
        if (!open) return;
        const fit = () => {
            const panel = panelRef.current;
            if (!panel) return;
            const popUp = panel.closest('.gds-dialog__body');
            const bottom = popUp ? popUp.getBoundingClientRect().bottom : window.innerHeight;
            panel.style.maxHeight = `${Math.min(Math.max(bottom - panel.getBoundingClientRect().top - 12, popUp ? 200 : 430), extras.length > 0 ? 640 : 520)}px`;
        };
        fit();
        // On a page the menu can reach past the bottom of a phone. Bring all of it into view.
        if (!panelRef.current?.closest('.gds-dialog__body')) panelRef.current?.scrollIntoView({ block: 'nearest' });
        window.addEventListener('resize', fit);
        return () => window.removeEventListener('resize', fit);
    }, [open]);

    useEffect(() => {
        if (!open) setPicking(null);
    }, [open]);
    useCloseMenu(open && !full, wrapRef, buttonRef, setOpen);
    // On a page of its own, a list opens at its top, however far down its row was.
    const fullRef = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        if (picking) fullRef.current?.closest('.gds-dialog__body')?.scrollTo(0, 0);
    }, [picking]);

    function close() {
        setOpen(false);
        buttonRef.current?.focus();
    }

    const flip = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
    const setClasses = (v: string) => onChange({ ...value, classYears: flip(value.classYears, v) });
    /** Schools picked earlier that no longer fit are let go, so the filters never rule each other out. */
    function narrow(divisions: string[], conferences: string[]) {
        const fits = (slug: string) => {
            const s = schools.find((x) => x.slug === slug);
            return (divisions.length === 0 || divisions.includes(s?.division ?? '')) && (conferences.length === 0 || conferences.includes(s?.conference ?? ''));
        };
        onChange({ ...value, divisions, conferences, schools: value.schools.filter(fits) });
    }
    function setDivisions(v: string) {
        const divisions = flip(value.divisions, v);
        const left = conferencesIn(divisions);
        narrow(divisions, value.conferences.filter((c) => left.includes(c)));
    }
    const setConferences = (v: string) => narrow(value.divisions, flip(value.conferences, v));
    const setSchools = (v: string) => onChange({ ...value, schools: flip(value.schools, v) });

    /** What the list goes back to. */
    const firstSort = sort?.options?.[0].value ?? 'scores';
    const byName = sort?.value === 'name' && !sort.options;
    const statSort = sort && !byName && sort.value !== firstSort ? sort.options?.find((o) => o.value === sort.value) : undefined;
    const statTag = statSort && `Sorted by ${sentence(statSort.label)}`;
    const label = sort ? 'Sort and filters' : 'More filters';
    const nowShown = start.hiddenInjuries.filter((i) => !value.hiddenInjuries.includes(i));
    const nowHidden = value.hiddenInjuries.filter((i) => !start.hiddenInjuries.includes(i));
    const tags = [
        ...(event && event.value !== 'all' ? [{ name: EVENT_LONG[event.value], off: () => event.onChange('all') }] : []),
        ...CLASSES.filter((c) => value.classYears.includes(c.value)).map((c) => ({ name: c.name, off: () => setClasses(c.value) })),
        ...DIVISIONS.filter((d) => value.divisions.includes(d.value)).map((d) => ({ name: d.name, off: () => setDivisions(d.value) })),
        ...(value.conferences.length > MOST_TAGS
            ? [{ name: `${value.conferences.length} conferences`, off: () => narrow(value.divisions, []) }]
            : value.conferences.map((c) => ({ name: c, off: () => setConferences(c) }))),
        ...(value.schools.length > MOST_TAGS
            ? [{ name: `${value.schools.length} schools`, off: () => onChange({ ...value, schools: [] }) }]
            : value.schools.map((slug) => ({ name: schoolName(slug), off: () => setSchools(slug) }))),
        ...extras.flatMap((f) => f.on.length > MOST_TAGS
            ? [{ name: `${f.on.length} picked: ${f.label.toLowerCase()}`, off: () => f.set([]) }]
            : f.on.map((v) => ({ name: f.options.find((o) => o.value === v)?.name ?? v, off: () => f.set(flip(f.on, v)) }))),
        // Only what's different from how the list starts.
        ...(nowShown.length > 0 ? [{ name: `${injuriesName(nowShown)} shown`, off: () => onChange({ ...value, hiddenInjuries: [...value.hiddenInjuries, ...nowShown] }) }] : []),
        ...(nowHidden.length > 0 ? [{ name: `${injuriesName(nowHidden)} hidden`, off: () => onChange({ ...value, hiddenInjuries: value.hiddenInjuries.filter((i) => !nowHidden.includes(i)) }) }] : []),
        ...(sort && byName ? [{ name: 'A to Z', says: 'Stop sorting A to Z', off: () => sort.onChange(firstSort) }] : []),
        ...(sort && statTag ? [{ name: statTag, says: `Stop sorting by ${statTag.slice(10)}`, off: () => sort.onChange(firstSort) }] : [])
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

    /** The choices, and what's under them: in a menu, or on phones in a page of their own. */
    const frame = (body: ReactNode, foot: ReactNode) =>
        full ? (
            createPortal(
                <Dialog open title="Filters" onClose={close}>
                    <div className="pf__full" ref={fullRef} role="group" aria-label={label}>
                        <div className="pf__body pf__body--full">{body}</div>
                        <div className="pf__foot pf__foot--full">{foot}</div>
                    </div>
                </Dialog>,
                document.body
            )
        ) : (
            <div className="pf__panel" ref={panelRef} role="group" aria-label={label}>
                <div className="pf__body">{body}</div>
                <div className="pf__foot">{foot}</div>
            </div>
        );

    return (
        <>
            <div className="pf" ref={wrapRef}>
                <button
                    ref={buttonRef}
                    type="button"
                    className={`pf__button${open ? ' pf__button--on' : ''}`}
                    aria-label={tags.length > 0 ? `${label}, ${tags.length} on` : label}
                    title={label}
                    aria-expanded={open}
                    onClick={() => setOpen(!open)}
                >
                    <LineupIcon name="filter" size={20} />
                </button>
                {open && frame(
                    <>
                            {sort?.options && (!picking || picking === 'Sort') && (
                                <PickSort
                                    options={sort.options}
                                    value={sort.value}
                                    pick={(v) => {
                                        sort.onChange(v);
                                        setPicking(null);
                                    }}
                                    open={picking === 'Sort'}
                                    setOpen={(o) => setPicking(o ? 'Sort' : null)}
                                />
                            )}
                            {sort && !sort.options && !picking && (
                                <div className="pf__row" role="group" aria-label="Sort by">
                                    <span>Sort by</span>
                                    <span className="pf__choices">
                                        <button type="button" aria-pressed={!byName} onClick={() => sort.onChange('scores')}>
                                            Scores
                                        </button>
                                        <button type="button" aria-label="Last name, A to Z" aria-pressed={byName} onClick={() => sort.onChange('name')}>
                                            A to Z
                                        </button>
                                    </span>
                                </div>
                            )}
                            {!picking && season && (
                                <div className="pf__row" role="group" aria-label="Season">
                                    <span>Season</span>
                                    <span className="pf__choices pf__choices--season">
                                        {season.options.map((o) => (
                                            <button key={o.year} type="button" disabled={o.soon} aria-pressed={season.value === o.year} onClick={() => season.onChange(o.year)}>
                                                {o.year}
                                                {o.soon && <small>Coming soon</small>}
                                            </button>
                                        ))}
                                    </span>
                                </div>
                            )}
                            {!picking && event && (
                                <div className="pf__row" role="group" aria-label="Event">
                                    <span>Event</span>
                                    <span className="pf__choices">
                                        {EVENTS.map((e) => (
                                            <button key={e} type="button" aria-label={EVENT_LONG[e]} aria-pressed={event.value === e} onClick={() => event.onChange(event.value === e ? 'all' : e)}>
                                                {EVENT_SHORT[e]}
                                            </button>
                                        ))}
                                    </span>
                                </div>
                            )}
                            {!picking && choices('Class', CLASSES, value.classYears, setClasses)}
                            {!picking && choices('Division', DIVISIONS, value.divisions, setDivisions)}
                            {(!picking || picking === 'Conference') && (
                                <PickSeveral
                                    label="Conference"
                                    options={conferences.map((c) => ({ value: c, name: c }))}
                                    on={value.conferences}
                                    pick={setConferences}
                                    open={picking === 'Conference'}
                                    setOpen={(o) => setPicking(o ? 'Conference' : null)}
                                />
                            )}
                            {(!picking || picking === 'School') && (
                                <PickSeveral
                                    label="School"
                                    options={schoolsThatFit.map((s) => ({ value: s.slug, name: s.shortName }))}
                                    on={value.schools}
                                    pick={setSchools}
                                    open={picking === 'School'}
                                    setOpen={(o) => setPicking(o ? 'School' : null)}
                                />
                            )}
                            {extras.map((f) =>
                                f.kind === 'list'
                                    ? (!picking || picking === f.label) && (
                                          <PickSeveral
                                              key={f.label}
                                              label={f.label}
                                              options={f.options}
                                              on={f.on}
                                              pick={(v) => f.set(flip(f.on, v))}
                                              open={picking === f.label}
                                              setOpen={(o) => setPicking(o ? f.label : null)}
                                          />
                                      )
                                    : !picking && (
                                          <div className="pf__row" role="group" aria-label={f.label} key={f.label}>
                                              <span>{f.label}</span>
                                              <span className="pf__choices">
                                                  {f.options.map((o) => (
                                                      <button key={o.value} type="button" aria-label={o.name} aria-pressed={f.on.includes(o.value)} onClick={() => f.set(f.kind === 'one' ? (f.on.includes(o.value) ? [] : [o.value]) : flip(f.on, o.value))}>
                                                          {o.short ?? o.name}
                                                      </button>
                                                  ))}
                                              </span>
                                          </div>
                                      )
                            )}
                            {!picking && more && (
                                <button type="button" className="pf__more" onClick={() => { setOpen(false); more.onOpen(); }}>
                                    <LineupIcon name="more" size={16} /> {more.label}
                                </button>
                            )}
                            {!picking && (
                                <div className={`pf__hide${injuredButton ? ' pf__hide--phone' : ''}`}>
                                    <span className="pf__injured">
                                        <InjuryIcon size={18} /> Hide injured
                                    </span>
                                    <InjurySwitches value={value} onChange={onChange} short />
                                </div>
                            )}
                    </>,
                    <>
                            {tags.length > 0 && (
                                <button
                                    type="button"
                                    className="dl-link"
                                    onClick={() => {
                                        onChange(start);
                                        sort?.onChange(firstSort);
                                        event?.onChange('all');
                                        for (const f of extras) if (f.on.length > 0) f.set([]);
                                    }}
                                >
                                    Clear
                                </button>
                            )}
                            <button type="button" className="pf__show" onClick={close}>
                                Show {total.toLocaleString()} {total === 1 ? 'gymnast' : 'gymnasts'}
                            </button>
                    </>
                )}
            </div>
            {/* The menu shows what's on while it's open. Leaving these out keeps it from moving under your finger. */}
            {!open && tags.length > 0 && (
                <div className="pf__tags">
                    {tags.map((t) => (
                        <button key={t.name} type="button" aria-label={'says' in t ? t.says : `Remove filter: ${t.name}`} onClick={t.off}>
                            {t.name}
                            <CloseIcon />
                        </button>
                    ))}
                </div>
            )}
        </>
    );
}
