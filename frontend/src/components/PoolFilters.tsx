import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CheckIcon, CloseIcon, GraduationCapIcon, InjuryIcon } from 'gymcord-design-system';
import type { Gymnast, InjuryStatus } from '../lib/api';
import { byConference, lineAbove } from '../lib/conferences';
import type { StatSort } from '../lib/poolStats';
import { EVENTS, EVENT_LONG, EVENT_SHORT, type Event } from '../lib/lineups';
import { MOBILE_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import { DraftIcon } from './DraftIcons';
import { LineupIcon } from './LineupIcons';
import { FullScreen, PickPage, PageHead, PickRow, pickedText, useCloseMenu, type PickGroup } from './PickPage';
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
    /** Everyone from any of these conferences or schools. Both empty means everyone. */
    conferences: string[];
    /** School slugs. */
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

/** The scores your draft list on the Draft tab can show. They never change its order. */
export const LIST_SCORES: SortOption[] = SCORE_CHOICES.flatMap(({ value, label, icon }): SortOption[] => {
    const sort = DRAFT_SORTS.find((s) => s.value === (value === 'average' ? 'scores' : value));
    return sort ? [sort] : value === 'mostRecent' ? [{ value, label, icon }] : [];
}).concat(DRAFT_SORTS.filter((s) => s.value === 'club'));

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
    if (f.hiddenInjuries.some((i) => i === g.injuryStatus)) return false;
    // SEC and Utah means both, not Utah if it were in the SEC.
    return (f.conferences.length === 0 && f.schools.length === 0) || f.conferences.includes(g.team.conference ?? '') || f.schools.includes(g.team.slug);
}

/** Left out only because of an injury, so a search can offer to show them. */
export const hiddenByInjury = (g: Gymnast, f: PoolFilter) => !passesPoolFilter(g, f) && passesPoolFilter(g, { ...f, hiddenInjuries: [] });

/** What a set of injuries is called: one kind by its name, both together as "Injured". */
const injuriesName = (list: Injury[]) => (list.length === INJURIES.length ? 'Injured' : INJURIES.find((i) => list.includes(i.value))!.name);

/** "Season high" inside a sentence. NQS and Level 10 keep their capitals. */
const sentence = (label: string) => (/^(NQS|Level)/.test(label) ? label : label[0].toLowerCase() + label.slice(1));

/** Choices as short as SO or III are circles. Longer words need the wider shape. */
const choicesClass = (options: { short?: string; name: string }[]) => `pf__choices${options.every((o) => (o.short ?? o.name).length <= 3) ? ' pf__choices--round' : ''}`;

/** More schools or conferences than this share one tag, so the tags don't push the list down. */
const MOST_TAGS = 3;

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
export function InjuredButton({ value, onChange, label }: { /** The button's own words. */ label?: string; value: PoolFilter; onChange: (f: PoolFilter) => void }) {
    const [open, setOpen] = useState(false);
    const wrapRef = useRef<HTMLDivElement>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    useCloseMenu(open, wrapRef, () => {
        setOpen(false);
        buttonRef.current?.focus();
    });
    const hidden = INJURIES.filter((i) => value.hiddenInjuries.includes(i.value)).map((i) => i.choice.toLowerCase());
    const says = `Hide injured: ${hidden.join(', ') || 'none'}`;
    return (
        <div className="tr-fa__injured" ref={wrapRef}>
            <button
                ref={buttonRef}
                type="button"
                className={`pf__button${open ? ' pf__button--on' : ''}`}
                aria-expanded={open}
                aria-label={label ?? says}
                title={label ?? says}
                onClick={() => setOpen(!open)}
            >
                <InjuryIcon size={18} />
                <span>{label ?? 'Hide injured'}</span>
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d={open ? 'M2.5 7.5 6 4l3.5 3.5' : 'M2.5 4.5 6 8l3.5-3.5'} />
                </svg>
            </button>
            {open && (
                <div className="pf__panel pf__panel--injured">
                    <p aria-hidden="true">Hide these injuries</p>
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

/** Conferences and schools share a page and a search. */
const WHERE = 'School or conference';

/** The page to pick one sort from. */
function SortPage({ title, options, value, pick, back }: { title: string; options: SortOption[]; value: PoolSort; pick: (v: PoolSort) => void; back: () => void }) {
    const on = options.find((o) => o.value === value) ?? options[0];
    const chosen = useRef<HTMLButtonElement>(null);
    useEffect(() => chosen.current?.focus({ preventScroll: true }), []);
    return (
        <div className="pp" role="group" aria-label={title}>
            <PageHead title={title} back={back} />
            <div className="pp__list pf__sorts">
                {options.map((o) => (
                    <button key={o.value} type="button" ref={o === on ? chosen : undefined} aria-pressed={o === on} onClick={() => pick(o.value)}>
                        {o.icon}
                        <span>
                            {o.label}
                            {o.note && <span className="pf__note"> {o.note}</span>}
                        </span>
                        {o === on && <CheckIcon size={16} />}
                    </button>
                ))}
            </div>
        </div>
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
    word,
    closeWhen = false
}: {
    gymnasts: Gymnast[];
    value: PoolFilter;
    /** What Clear goes back to. */
    start?: PoolFilter;
    onChange: (f: PoolFilter) => void;
    /** How many gymnasts match right now. */
    total: number;
    /** Also offer the list's order, where nothing else on the page does. */
    sort?: { value: PoolSort; onChange: (s: PoolSort) => void; /** More to sort by than averages and name. */ options?: SortOption[]; /** The choice changes the scores rows show, not the order. */ showsOnly?: boolean };
    /** Also offer an event, where nothing else on the page does. */
    /** InjuredButton is beside this one on computers, so only phones need its switches in here. */
    injuredButton?: boolean;
    event?: { value: 'all' | Event; onChange: (e: 'all' | Event) => void };
    /** Also offer the season the scores come from. A season without scores yet can't be picked. */
    season?: { value: number; options: { year: number; soon?: boolean }[]; onChange: (year: number) => void };
    extras?: ExtraFilter[];
    /** Said beside the funnel, where there's room for it. */
    word?: string;
    /** Closes the menu once this is true: it's your turn in a live draft, and on phones the menu covers the clock. */
    closeWhen?: boolean;
}) {
    const [open, setOpen] = useState(false);
    /** The page of choices that's open, if one is. */
    const [picking, setPicking] = useState<string | null>(null);
    const full = useMediaQuery(MOBILE_QUERY);
    /** Going back puts you on the row you came from. */
    const rows = useRef(new Map<string, HTMLButtonElement>());
    const cameFrom = useRef<string | null>(null);
    const wrapRef = useRef<HTMLDivElement>(null);
    const sortTitle = sort?.showsOnly ? 'Scores' : 'Sort by';
    const panelRef = useRef<HTMLDivElement>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);

    const conferencesIn = (divisions: string[]) =>
        [...new Set(gymnasts.filter((g) => divisions.length === 0 || divisions.includes(g.team.division ?? '')).map((g) => g.team.conference))]
            .filter((c): c is string => Boolean(c))
            .sort(byConference);
    const conferences = useMemo(() => conferencesIn(value.divisions), [gymnasts, value.divisions]);

    const schools = useMemo(() => {
        const bySlug = new Map(gymnasts.map((g) => [g.team.slug, g.team]));
        return [...bySlug.values()].sort((a, b) => a.shortName.localeCompare(b.shortName));
    }, [gymnasts]);
    // A picked school leaves the list once its last gymnast is drafted, but its tag still needs a name.
    const names = useRef(new Map<string, string>());
    for (const s of schools) names.current.set(s.slug, s.shortName);
    const schoolName = (slug: string) => names.current.get(slug) ?? slug;
    // Only schools in the division, so a choice here always finds someone.
    const schoolsThatFit = schools.filter((s) => value.divisions.length === 0 || value.divisions.includes(s.division ?? ''));

    // The menu ends where its pop-up does, because on phones it stays put while the list scrolls. A page can scroll to the rest.
    useLayoutEffect(() => {
        if (!open) return;
        const fit = () => {
            const panel = panelRef.current;
            if (!panel) return;
            const popUp = panel.closest('.gds-dialog__body');
            const bottom = popUp ? popUp.getBoundingClientRect().bottom : window.innerHeight;
            const room = `${Math.min(Math.max(bottom - panel.getBoundingClientRect().top - 12, popUp ? 200 : 430), extras.length > 0 ? 640 : 520)}px`;
            panel.style.maxHeight = room;
            // A page of choices keeps its size while a search makes the list shorter.
            panel.style.height = picking && picking !== sortTitle ? room : '';
        };
        fit();
        // On a page the menu can reach past the bottom of a phone. Bring all of it into view.
        if (!panelRef.current?.closest('.gds-dialog__body')) panelRef.current?.scrollIntoView({ block: 'nearest' });
        window.addEventListener('resize', fit);
        return () => window.removeEventListener('resize', fit);
    }, [open, picking]);

    useEffect(() => {
        if (!open) setPicking(null);
    }, [open]);
    useEffect(() => {
        if (closeWhen) setOpen(false);
    }, [closeWhen]);
    useEffect(() => {
        if (open && !picking && cameFrom.current) rows.current.get(cameFrom.current)?.focus();
        cameFrom.current = picking;
    }, [open, picking]);
    const back = () => setPicking(null);
    useCloseMenu(open, wrapRef, close, { back: picking ? back : null, outside: !full });

    function close() {
        setOpen(false);
        buttonRef.current?.focus();
    }

    const flip = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
    const setClasses = (v: string) => onChange({ ...value, classYears: flip(value.classYears, v) });
    const school = (slug: string) => schools.find((s) => s.slug === slug);
    function setDivisions(v: string) {
        const divisions = flip(value.divisions, v);
        const left = conferencesIn(divisions);
        // Ones picked earlier that aren't in the division are let go, so the filters never rule each other out.
        onChange({
            ...value,
            divisions,
            conferences: value.conferences.filter((c) => left.includes(c)),
            schools: value.schools.filter((s) => divisions.length === 0 || divisions.includes(school(s)?.division ?? ''))
        });
    }
    const setConferences = (v: string) => onChange({ ...value, conferences: flip(value.conferences, v) });
    const setSchools = (v: string) => onChange({ ...value, schools: flip(value.schools, v) });

    /** What the list goes back to. */
    const firstSort = sort?.options?.[0].value ?? 'scores';
    const byName = sort?.value === 'name' && !sort.options;
    const statSort = sort && !byName && sort.value !== firstSort ? sort.options?.find((o) => o.value === sort.value) : undefined;
    const statTag = statSort && (sort?.showsOnly ? `Showing ${sentence(statSort.label)}` : `Sorted by ${sentence(statSort.label)}`);
    const label = sort ? (sort.showsOnly ? 'Scores and filters' : 'Sort and filters') : 'More filters';
    const nowShown = start.hiddenInjuries.filter((i) => !value.hiddenInjuries.includes(i));
    const nowHidden = value.hiddenInjuries.filter((i) => !start.hiddenInjuries.includes(i));
    const tags = [
        ...(event && event.value !== 'all' ? [{ name: EVENT_LONG[event.value], off: () => event.onChange('all') }] : []),
        ...CLASSES.filter((c) => value.classYears.includes(c.value)).map((c) => ({ name: c.name, off: () => setClasses(c.value) })),
        ...DIVISIONS.filter((d) => value.divisions.includes(d.value)).map((d) => ({ name: d.name, off: () => setDivisions(d.value) })),
        ...(value.conferences.length > MOST_TAGS
            ? [{ name: `${value.conferences.length} conferences`, off: () => onChange({ ...value, conferences: [] }) }]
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
        ...(sort && statTag ? [{ name: statTag, says: `Stop ${sort.showsOnly ? 'showing' : 'sorting by'} ${sentence(statSort!.label)}`, off: () => sort.onChange(firstSort) }] : [])
    ];

    const choices = (label: string, options: typeof CLASSES, on: string[], pick: (v: string) => void) => (
        <div className="pf__row" role="group" aria-label={label}>
            <span>{label}</span>
            <span className={choicesClass(options)}>
                {options.map((o) => (
                    <button key={o.value} type="button" aria-label={o.name} aria-pressed={on.includes(o.value)} onClick={() => pick(o.value)}>
                        {o.short}
                    </button>
                ))}
            </span>
        </div>
    );

    const show = `Show ${total.toLocaleString()} ${total === 1 ? 'gymnast' : 'gymnasts'}`;
    const row = (label: string, text: ReactNode, says?: string) => (
        <PickRow
            key={label}
            label={label}
            value={text}
            says={says}
            open={() => setPicking(label)}
            buttonRef={(el) => {
                if (el) rows.current.set(label, el);
                else rows.current.delete(label);
            }}
        />
    );
    const listRow = (label: string, names: string[]) => row(label, pickedText(names, 'All'), names.join(', ') || 'All');

    /** Schools with someone left in the other filters. The rest say so before you pick them. */
    const others = { ...value, conferences: [], schools: [] };
    const withSomeone = new Set(picking === WHERE ? gymnasts.filter((g) => passesPoolFilter(g, others)).map((g) => g.team.slug) : []);
    const wherePicked = [...value.conferences.map((c) => ({ value: `conference:${c}`, name: c })), ...value.schools.map((s) => ({ value: `school:${s}`, name: schoolName(s) }))];
    const whereGroups: PickGroup[] = [
        { title: 'Conferences', options: conferences.map((c) => ({ value: `conference:${c}`, name: c })), line: lineAbove(conferences) && `conference:${lineAbove(conferences)}` },
        {
            title: 'Schools',
            options: schoolsThatFit.map((s) => ({
                value: `school:${s.slug}`,
                name: s.shortName,
                slug: s.slug,
                fullName: s.name,
                note: s.conference ?? undefined,
                empty: !withSomeone.has(s.slug),
                within: s.conference && value.conferences.includes(s.conference) ? s.conference : undefined
            }))
        }
    ];
    const extra = extras.find((f) => f.kind === 'list' && f.label === picking);
    const sortOptions = sort?.options;
    const sortOn = sortOptions?.find((o) => o.value === sort?.value) ?? sortOptions?.[0];
    const pageProps = { back, done: { label: show, onClick: close }, focusSearch: !full };

    const page = !picking ? null : picking === sortTitle && sort && sortOptions ? (
        <SortPage
            title={sortTitle}
            options={sortOptions}
            value={sort.value}
            pick={(v) => {
                sort.onChange(v);
                back();
            }}
            back={back}
        />
    ) : picking === WHERE ? (
        <PickPage
            {...pageProps}
            title={WHERE}
            hint={`Search ${schoolsThatFit.length} schools`}
            groups={whereGroups}
            on={wherePicked}
            toggle={(v) => (v.startsWith('conference:') ? setConferences(v.slice(11)) : setSchools(v.slice(7)))}
            clear={() => onChange({ ...value, conferences: [], schools: [] })}
        />
    ) : extra ? (
        <PickPage
            {...pageProps}
            key={extra.label}
            title={extra.label}
            groups={[{ options: extra.options }]}
            on={extra.options.filter((o) => extra.on.includes(o.value))}
            toggle={(v) => extra.set(flip(extra.on, v))}
            clear={() => extra.set([])}
        />
    ) : null;

    const filters = (
        <>
            <div className="pf__body">
                {sortOn && row(sortTitle, <span className="pf__sort">{sortOn.icon}{sortOn.label}</span>, sortOn.label)}
                {sort && !sort.options && (
                    <div className="pf__row" role="group" aria-label="Sort by">
                        <span>Sort by</span>
                        <span className="pf__choices pf__choices--bar">
                            <button type="button" aria-pressed={!byName} onClick={() => sort.onChange('scores')}>
                                Scores
                            </button>
                            <button type="button" aria-label="Last name, A to Z" aria-pressed={byName} onClick={() => sort.onChange('name')}>
                                A to Z
                            </button>
                        </span>
                    </div>
                )}
                {season && (
                    <div className="pf__row" role="group" aria-label="Season">
                        <span>Season</span>
                        <span className="pf__choices pf__choices--bar">
                            {season.options.map((o) => (
                                <button key={o.year} type="button" disabled={o.soon} aria-pressed={season.value === o.year} onClick={() => season.onChange(o.year)}>
                                    {o.year}
                                    {o.soon && <small>Coming soon</small>}
                                </button>
                            ))}
                        </span>
                    </div>
                )}
                {event && (
                    <div className="pf__row" role="group" aria-label="Event">
                        <span>Event</span>
                        <span className="pf__choices pf__choices--bar">
                            <button type="button" aria-pressed={event.value === 'all'} onClick={() => event.onChange('all')}>
                                All
                            </button>
                            {EVENTS.map((e) => (
                                <button key={e} type="button" aria-label={EVENT_LONG[e]} aria-pressed={event.value === e} onClick={() => event.onChange(e)}>
                                    {EVENT_SHORT[e]}
                                </button>
                            ))}
                        </span>
                    </div>
                )}
                {choices('Class', CLASSES, value.classYears, setClasses)}
                {choices('Division', DIVISIONS, value.divisions, setDivisions)}
                {listRow(WHERE, wherePicked.map((o) => o.name))}
                {extras.map((f) =>
                    f.kind === 'list' ? (
                        listRow(f.label, f.options.filter((o) => f.on.includes(o.value)).map((o) => o.name))
                    ) : (
                        <div className="pf__row" role="group" aria-label={f.label} key={f.label}>
                            <span>{f.label}</span>
                            <span className={f.kind === 'one' ? 'pf__choices pf__choices--bar' : choicesClass(f.options)}>
                                {f.kind === 'one' && (
                                    <button type="button" aria-pressed={f.on.length === 0} onClick={() => f.set([])}>
                                        All
                                    </button>
                                )}
                                {f.options.map((o) => (
                                    <button key={o.value} type="button" aria-label={o.name} aria-pressed={f.on.includes(o.value)} onClick={() => f.set(f.kind === 'one' ? [o.value] : flip(f.on, o.value))}>
                                        {o.short ?? o.name}
                                    </button>
                                ))}
                            </span>
                        </div>
                    )
                )}
                <div className={`pf__hide${injuredButton ? ' pf__hide--phone' : ''}`}>
                    <span className="pf__injured">
                        <InjuryIcon size={18} /> Hide these injuries
                    </span>
                    <InjurySwitches value={value} onChange={onChange} short />
                </div>
            </div>
            <div className="pf__foot">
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
                        Clear all
                    </button>
                )}
                <button type="button" className="pf__show" onClick={close}>
                    {show}
                </button>
            </div>
        </>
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
                    {word && (
                        <span className="pf__word">
                            {word}
                            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d={open ? 'M2.5 7.5 6 4l3.5 3.5' : 'M2.5 4.5 6 8l3.5-3.5'} />
                            </svg>
                        </span>
                    )}
                </button>
                {open &&
                    (full ? (
                        <FullScreen title={page ? undefined : 'Filters'} name={picking ?? label} onClose={page ? undefined : close}>
                            {page ?? <div className="pf__fill" role="group" aria-label={label}>{filters}</div>}
                        </FullScreen>
                    ) : (
                        <div className="pf__panel" ref={panelRef} role="group" aria-label={label}>
                            {page ?? filters}
                        </div>
                    ))}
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
