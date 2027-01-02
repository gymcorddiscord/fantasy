import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDownIcon } from 'gymcord-design-system';
import { bothWords, categoriesLabel, conferencesOf, inSchools, kindsLabel, joinParts, LimitParts, partsOf, PoolCheck, PoolLimit, schoolName, schoolsOf, poolProblem } from '../lib/draftPool';
import { byConference, lineAbove } from '../lib/conferences';
import type { Gymnast } from '../lib/api';
import { MOBILE_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import { isKind, isPoolKind, kindName, kindsInOrder, needsFacts, POOL_KINDS, useThemeFacts } from '../lib/kinds';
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
    byDivision,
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
    /** A wheelie league: it starts with Division I, and the host can turn on the other two right under Anyone. */
    byDivision?: boolean;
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
    const kept = useRef<{ schools: string[]; kinds: string[]; only: Set<number> }>({ schools: [], kinds: [], only: new Set() });
    const certain = p.schools.length + p.kinds.length > 0;
    if (certain && !p.only) kept.current = { ...kept.current, schools: p.schools, kinds: p.kinds };
    if (p.only?.size) kept.current.only = p.only;
    // Choosing this opens the page of categories. Back out of it with nothing picked and it's anyone again.
    const [picking, setPicking] = useState(false);
    // In a wheelie league, whole divisions are ticked under Anyone.
    const divisions = byDivision && !p.only && !picking && p.kinds.length === 0 && p.schools.every((x) => DIVISIONS.includes(x)) ? (p.schools.length === 0 ? DIVISIONS : p.schools) : null;
    const byCategory = !aliases?.on && !p.only && !divisions && (certain || picking);
    const categoryBox = useRef<HTMLInputElement>(null);
    const set = (change: Partial<LimitParts>) => onChange(joinParts({ ...p, ...change }));
    function choose(change: Partial<LimitParts>, categories = false) {
        if (aliases?.on) aliases.set(false);
        setPicking(categories);
        setPending(false);
        set({ schools: [], kinds: [], only: null, ...change });
    }
    function donePicking() {
        setPicking(false);
        if (!certain) kept.current = { ...kept.current, schools: [], kinds: [] };
        // The page took the focus with it, unless it closed because something else was tapped.
        requestAnimationFrame(() => document.activeElement === document.body && categoryBox.current?.focus());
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
    const who = whose || p.kinds.length > 0 || p.leftovers;
    const chosen = divisions?.length === 2 ? `Divisions ${divisions.map((d) => d.slice(9)).join(' and ')}` : p.only ? `Your list of ${p.only.size}${p.kinds.length > 0 ? `, ${kindsLabel(p.kinds).replace(/^./, (c) => c.toLowerCase())}` : ''}` : certain ? (p.freshmen && p.schools.length === 0 && !p.leftovers ? 'Freshmen only' : categoriesLabel(p.schools, p.kinds)) : byCategory ? 'Nothing picked yet' : null;
    const answer = [chosen, p.leftovers && (chosen ? 'leftover league' : 'Leftover league')].filter(Boolean).join(', ') || 'Anyone';
    // A team can have one per school or one of each, not both, so choosing one lets go of the other.
    const limit = p.onePerSchool ? 'One per school' : each?.on ? 'One of each' : null;
    const eachBlocked = each && (each.blocked || clashesWith(joinParts({ ...p, onePerSchool: false })));
    // Lines that can't go together say so in both places.
    const noLeftovers = each?.on && 'Doesn’t work with one of each on every team, under Limits.';
    const noTypes = p.onePerSchool ? 'Doesn’t work with one gymnast per school, under Limits.' : noLeftovers;
    const noOnePerSchool = p.kinds.length > 0 && `Doesn’t work with ${p.freshmen ? 'freshmen only' : 'types of gymnasts'}`;
    const limitTo = (to: 'school' | 'each' | null) => {
        if (p.onePerSchool !== (to === 'school')) set({ onePerSchool: to === 'school' });
        if (to === 'each' || each?.on) each?.set(to === 'each');
    };
    return (
        <>
            <div className="who">
                <MoreOptions
                    title="Gymnasts"
                    hint={divisions?.join() === DIVISIONS[0] && !aliases?.on && !p.leftovers ? 'You can add Divisions II and III' : aliases?.on || who || pasting || byCategory ? undefined : 'Schools, freshmen, transfers and more'}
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
                        <div className="pl__part">
                            <Radio name="who" label={byDivision ? 'Anyone in these divisions' : 'Anyone'} on={!aliases?.on && !byCategory && !p.only} onChange={() => choose(byDivision ? { schools: [DIVISIONS[0]] } : {})} />
                            {divisions && !aliases?.on && <Divisions on={divisions} everyone={everyone} onChange={(schools) => set({ schools })} />}
                        </div>
                        <CategoriesMenu
                            tick={
                                <Radio
                                    box={categoryBox}
                                    name="who"
                                    label="Only certain gymnasts"
                                    note={certain && !p.only ? undefined : 'Select categories, like freshmen or SEC'}
                                    on={byCategory}
                                    onChange={() => {
                                        onOpen();
                                        choose({ schools: kept.current.schools, kinds: noTypes ? [] : kept.current.kinds }, true);
                                    }}
                                />
                            }
                            on={byCategory}
                            open={picking}
                            setOpen={(open) => (open ? setPicking(true) : donePicking())}
                            schools={p.schools}
                            kinds={p.kinds}
                            noTypes={noTypes || null}
                            everyone={everyone}
                            count={certain ? check.count : null}
                            short={!check.ok}
                            onChange={set}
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

const DIVISIONS = ['division:I', 'division:II', 'division:III'];
/** Which divisions are in the draft pool. One always stays on, and all three is the same as no limit. */
function Divisions({ on, everyone, onChange }: { on: string[]; everyone: Gymnast[] | null; onChange: (schools: string[]) => void }) {
    return (
        <div className="pl__divs" role="group" aria-label="Divisions">
            {DIVISIONS.map((d) => {
                const ticked = on.includes(d);
                const next = DIVISIONS.filter((x) => (x === d ? !ticked : on.includes(x)));
                return (
                    <label className="ls-check" key={d}>
                        <input type="checkbox" checked={ticked} disabled={ticked && on.length === 1} onChange={() => onChange(next.length === DIVISIONS.length ? [] : next)} />
                        <span>
                            {schoolName(d)}
                            {everyone && <small>{everyone.filter((g) => inSchools(g, d)).length.toLocaleString('en-US')} gymnasts{ticked && on.length === 1 && '. At least one division stays on.'}</small>}
                        </span>
                    </label>
                );
            })}
        </div>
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

/** Tick any number of types, divisions, conferences and schools, on the same page as the gymnast filters. Fitting one type is enough, and so is one school or conference. With both, it's both. */
function CategoriesMenu({
    tick,
    on,
    open,
    setOpen,
    schools: value,
    kinds,
    noTypes,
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
    schools: string[];
    kinds: string[];
    /** Why types can't be picked. */
    noTypes: string | null;
    everyone: Gymnast[] | null;
    count: string | null;
    /** Too few gymnasts. */
    short: boolean;
    onChange: (change: { schools?: string[]; kinds?: string[] }) => void;
}) {
    const full = useMediaQuery(MOBILE_QUERY);
    const close = () => setOpen(false);
    const divisions = value.filter((x) => x.startsWith('division:'));
    const groups = value.filter((x) => !x.startsWith('school:'));
    const schools = useMemo(() => schoolsOf(everyone ?? []), [everyone]);
    /** Every school of this conference, or this school, is already in one of these. */
    const covered = (x: string, by: string[]) => by.length > 0 && (everyone ?? []).filter((g) => inSchools(g, x)).every((g) => by.some((b) => inSchools(g, b)));
    /** Kept in the order of the menu. A conference inside a ticked division, or a school inside either, says nothing new, so it isn't saved. */
    function toggle(x: string) {
        if (isPoolKind(x)) return onChange({ kinds: kindsInOrder(kinds.includes(x) ? kinds.filter((k) => k !== x) : [...kinds, x]) });
        const next = value.includes(x) ? value.filter((v) => v !== x) : [...value, x];
        const divs = next.filter((v) => v.startsWith('division:')).sort();
        const confs = next.filter((v) => v.startsWith('conference:') && !covered(v, divs)).sort((a, b) => byConference(a.slice(11), b.slice(11)));
        const ones = next.filter((v) => v.startsWith('school:') && !covered(v, [...divs, ...confs])).sort((a, b) => schoolName(a).localeCompare(schoolName(b)));
        onChange({ schools: [...divs, ...confs, ...ones] });
    }
    const facts = useThemeFacts(open);
    const inside = useMemo(() => (everyone ?? []).filter((g) => value.length === 0 || value.some((x) => inSchools(g, x))), [everyone, value]);
    const ofTypes = useMemo(() => (everyone ?? []).filter((g) => kinds.length === 0 || kinds.some((k) => isKind(g, k))), [everyone, kinds, facts]);
    /** Until it's known who transferred and so on, a number would be wrong. */
    const known = facts !== null || !needsFacts(kinds);
    const conferences = everyone ? conferencesOf(everyone) : [];
    const line = lineAbove(conferences);
    const within = (x: string, by: string[]) => {
        const one = by.find((b) => covered(x, [b])) ?? (covered(x, by) ? by[0] : undefined);
        return one && schoolName(one);
    };
    const option = (x: string): PickOption => ({ value: x, name: schoolName(x), note: known ? ofTypes.filter((g) => inSchools(g, x)).length.toLocaleString('en-US') : undefined, within: x.startsWith('conference:') ? within(x, divisions) : undefined });
    const page = (
        <PickPage
            title="Select categories"
            intro="Pick freshmen and transfers to get both. Add SEC to keep only SEC gymnasts."
            groups={[
                ...(noTypes
                    ? [{ tab: 'Type', options: [], body: <p className="pp__none">{noTypes}</p> }]
                    : POOL_KINDS.map((g) => ({ title: g.title, tab: 'Type', options: g.kinds.map((k) => ({ ...k, note: inside.length > 0 && (facts || !needsFacts([k.value])) ? inside.filter((x) => isKind(x, k.value)).length.toLocaleString('en-US') : undefined })) }))),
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
            ].filter((g) => g.options.length > 0 || 'body' in g)}
            on={[...kinds.map((k) => ({ value: k, name: kindName(k) })), ...value.map((x) => ({ value: x, name: schoolName(x) }))]}
            toggle={toggle}
            clear={() => onChange({ schools: [], kinds: [] })}
            back={close}
            bare={!full}
            status={
                count && (
                    <p className={`pp__status${short ? ' pp__status--short' : ''}`} role="status">
                        {value.length > 0 && kinds.length > 0 && <span className="pp__both">{bothWords(value, kinds)} </span>}
                        {count}
                    </p>
                )
            }
            done={{ label: 'Done', onClick: close }}
            focusSearch={!full}
        />
    );
    return <Menu tick={tick} on={on} open={open} setOpen={setOpen} says={value.length + kinds.length > 0 ? categoriesLabel(value, kinds) : 'Select categories'} name="Select categories" page={page} />;
}

/** A choice with a page to pick from under it: over everything on a phone, in the form on a computer. */
function Menu({ tick, on, open, setOpen, says, name, page }: { tick: ReactNode; on: boolean; open: boolean; setOpen: (open: boolean) => void; says: string; name: string; page: ReactNode }) {
    const full = useMediaQuery(MOBILE_QUERY);
    const box = useRef<HTMLDivElement>(null);
    useCloseMenu(open, box, () => setOpen(false), { outside: !full });
    useEffect(() => {
        if (open && !full) box.current?.scrollIntoView({ block: 'nearest' });
    }, [open, full]);
    return (
        <div className="pl__part" ref={box}>
            {tick}
            {on && (
                <div className="gds-dropdown pl__menu">
                    <button type="button" className="gds-dropdown__trigger" aria-expanded={open} onClick={() => setOpen(!open)}>
                        <span className="gds-dropdown__label">{says}</span>
                        <ChevronDownIcon size={16} className={`gds-dropdown__chevron${open ? ' gds-dropdown__chevron--open' : ''}`} />
                    </button>
                    {open && (full ? <FullScreen name={name}>{page}</FullScreen> : <div className="pl__opts">{page}</div>)}
                </div>
            )}
        </div>
    );
}
