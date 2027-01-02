import { useEffect, useMemo, useRef, useState } from 'react';
import { SegmentedToggle, TextField } from 'gymcord-design-system';
import type { Gymnast } from '../lib/api';
import { byConference, lineAbove } from '../lib/conferences';
import { conferencesOf, inSchools, schoolName, schoolsOf } from '../lib/draftPool';
import { checkRounds, countTheme, fillRounds, fitRounds, joinTheme, KINDS, NAME_MAX, roundName, themeName, themeParts, type Round, type RoundCheck, type ThemeFacts } from '../lib/roundThemes';
import { useDragToReorder } from '../lib/useDragToReorder';
import { needsFacts, THEME_KINDS } from '../lib/kinds';
import { MOBILE_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import type { Wheel } from '../lib/wheel';
import { FullScreen, PickPage, useCloseMenu, type PickOption } from './PickPage';
import { PoolList } from './PoolList';
import { DragIcon } from './RowIcons';
import '../styles/round-themes.css';

export const Chevron = () => (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4.5 2.5 8 6l-3.5 3.5" />
    </svg>
);
const many = (n: number, one: string) => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`;

/** For the league host: a theme for each round, in order or on a wheel. Used when creating a league and in League settings. */
export function RoundThemes({ value, onChange, size, teams, wheel, spun, own, pool, facts }: {
    value: Round[];
    onChange: (rounds: Round[]) => void;
    /** Gymnasts on a team, so that many rounds. */
    size: number;
    teams: number;
    /** What's on the wheel in the rest of a wheelie draft. */
    wheel: Wheel | null;
    spun: boolean;
    /** Every team gets each one, so they're themes and not rounds. */
    own?: boolean;
    /** Everyone in the league's draft pool. Null while loading. */
    pool: Gymnast[] | null;
    facts: ThemeFacts | null;
}) {
    const rounds = useMemo(() => fitRounds(value, size), [value, size]);
    const checks = useMemo(() => checkRounds(rounds, pool, facts, teams), [rounds, pool, facts, teams]);
    const [open, setOpen] = useState<number | null>(null);
    const [spoken, setSpoken] = useState('');
    const listRef = useRef<HTMLOListElement>(null);
    const focusRef = useRef<number | null>(null);
    const opened = useRef<number | null>(null);
    const drag = !spun;
    function move(from: number, to: number, focus = false) {
        if (to < 0 || to >= rounds.length || from === to) return;
        const next = [...rounds];
        const [r] = next.splice(from, 1);
        next.splice(to, 0, r);
        focusRef.current = focus ? to : null;
        onChange(next);
        setSpoken(`${roundName(r)} is now round ${to + 1}.`);
    }
    useDragToReorder(listRef, drag, move);
    useEffect(() => {
        if (focusRef.current !== null) listRef.current?.querySelector<HTMLElement>(`[data-grip="${focusRef.current}"]`)?.focus();
        focusRef.current = null;
    }, [rounds]);
    function close() {
        const row = opened.current;
        setOpen(null);
        requestAnimationFrame(() => row !== null && listRef.current?.querySelector<HTMLElement>(`[data-row="${row}"]`)?.focus({ preventScroll: true }));
    }
    const empty = rounds.filter((r) => !r.t).length;
    /** What was there before Clear all, until something else changes. */
    const [before, setBefore] = useState<Round[] | null>(null);
    const cleared = before !== null && empty === rounds.length;
    /** The two links share a place, so a second tap a moment later was meant for the first one. */
    const tapped = useRef(0);
    /** The rounds as Fill them in left them. A small draft pool can leave some empty, and then a second tap wouldn't do more. */
    const [filled, setFilled] = useState<Round[] | null>(null);
    function link(go: () => void) {
        if (Date.now() - tapped.current < 600) return;
        tapped.current = Date.now();
        go();
    }
    return (
        <div className="rt">
            <div className="rt__head">
                <span role="status">
                    {cleared ? (
                        <>
                            Cleared the themes.{' '}
                            <button type="button" className="dl-link" onClick={() => (onChange(before), setBefore(null))}>
                                Undo
                            </button>
                        </>
                    ) : empty > 0 && empty < rounds.length ? (
                        `${empty} of ${rounds.length} ${own ? 'themes' : 'rounds'} ${empty === 1 ? 'is' : 'are'} for anyone`
                    ) : (
                        `${rounds.length} ${own ? 'themes' : 'rounds'}`
                    )}
                </span>
                {empty > 0 && value !== filled ? (
                    <button type="button" className="dl-link" disabled={!pool || !facts} onClick={() => link(() => {
                        if (!pool) return;
                        const next = fillRounds(rounds, pool, facts, teams);
                        setFilled(next);
                        onChange(next);
                    })}>
                        Fill them in for me
                    </button>
                ) : (
                    <button type="button" className="dl-link" onClick={() => link(() => (setBefore(rounds), onChange(rounds.map(({ w }) => ({ ...(w && { w }) }))))) }>
                        Clear all
                    </button>
                )}
            </div>
            <ol className="rt__list" ref={listRef}>
                {rounds.map((r, i) => {
                    const c = checks[i];
                    const on = r.w ?? wheel;
                    return (
                        <li key={i}>
                            <button
                                type="button"
                                className="rt__row"
                                data-row={i}
                                onClick={() => {
                                    opened.current = i;
                                    setOpen(i);
                                }}
                            >
                                {!spun && <span className="rt__n">{i + 1}</span>}
                                <span className={r.t ? 'rt__name' : 'rt__name rt__name--any'}>
                                    {roundName(r)}
                                    {c.nobody && <small className="rt__few">Nobody in the draft pool fits</small>}
                                    {c.few && <small className="rt__few">Might run out with {many(teams, 'team')}</small>}
                                </span>
                                <span className="rt__count">{c.waiting ? '' : on === 'school' ? many(c.schools, 'school') : many(c.gymnasts, 'gymnast')}</span>
                                <Chevron />
                            </button>
                            {drag && (
                                <button
                                    type="button"
                                    className="dls__grip"
                                    data-grip={i}
                                    aria-label={`Move ${roundName(r)}, round ${i + 1} of ${rounds.length}. Use the up and down arrow keys.`}
                                    onKeyDown={(e) => {
                                        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                                        e.preventDefault();
                                        move(i, i + (e.key === 'ArrowUp' ? -1 : 1), true);
                                    }}
                                >
                                    <DragIcon />
                                </button>
                            )}
                        </li>
                    );
                })}
            </ol>
            <p className="sr-only" aria-live="polite">
                {spoken}
            </p>
            {open !== null && (
                <FullScreen name={spun ? 'Theme' : `Round ${open + 1}`}>
                    <Picker
                        title={spun ? 'Theme' : `Round ${open + 1}`}
                        round={rounds[open]}
                        check={checks[open]}
                        wheel={wheel}
                        teams={teams}
                        pool={pool}
                        facts={facts}
                        onChange={(r) => onChange(rounds.map((x, i) => (i === open ? r : x)))}
                        back={close}
                    />
                </FullScreen>
            )}
        </div>
    );
}

/** One round's theme: any conferences, schools and kinds of gymnasts, or the host's own list. */
function Picker({ title, round, check, wheel, teams, pool, facts, onChange, back }: { title: string; round: Round; check: RoundCheck; wheel: Wheel | null; teams: number; pool: Gymnast[] | null; facts: ThemeFacts | null; onChange: (r: Round) => void; back: () => void }) {
    const full = useMediaQuery(MOBILE_QUERY);
    const box = useRef<HTMLDivElement>(null);
    const [pending, setPending] = useState(false);
    const [leaving, setLeaving] = useState(false);
    useCloseMenu(true, box, back, { outside: false });
    const p = themeParts(round.t);
    const everyone = pool ?? [];
    const counted = useMemo(() => new Map(KINDS.map((k) => [k.value, countTheme(k.value, pool ?? [], facts).gymnasts])), [pool, facts]);
    const size = (x: string) => everyone.filter((g) => inSchools(g, x)).length;
    const conferences = conferencesOf(everyone);
    const line = lineAbove(conferences);
    const divisions = ['I', 'II', 'III'].map((d) => `division:${d}`).filter((d) => size(d) > 0 && size(d) < everyone.length);
    const schools = schoolsOf(everyone);
    const within = (x: string, conference: string | null) => {
        const by = p.schools.find((v) => v !== x && (v === `conference:${conference}` || (v.startsWith('division:') && everyone.some((g) => inSchools(g, x) && inSchools(g, v)))));
        return by && schoolName(by);
    };
    /** Picking from the lists leaves the pasted names, and the other way around. A name the host typed goes with its list. */
    function set(next: Partial<ReturnType<typeof themeParts>>) {
        const t = joinTheme({ ...p, only: null, ...next });
        onChange({ ...(round.w && { w: round.w }), ...(t && { t, n: next.only && p.only && round.n ? round.n : themeName(t) }) });
    }
    function toggle(x: string) {
        if (x in KIND) return set({ kinds: p.kinds.includes(x) ? p.kinds.filter((k) => k !== x) : [...p.kinds, x] });
        const next = p.schools.includes(x) ? p.schools.filter((v) => v !== x) : [...p.schools, x];
        const rank = (v: string) => (v.startsWith('division:') ? 0 : v.startsWith('conference:') ? 1 : 2);
        set({ schools: next.sort((a, b) => rank(a) - rank(b) || (rank(a) === 1 ? byConference(a.slice(11), b.slice(11)) : schoolName(a).localeCompare(schoolName(b)))) });
    }
    const picked = [...p.schools.map((x) => ({ value: x, name: schoolName(x) })), ...KINDS.filter((k) => p.kinds.includes(k.value))];
    const option = (x: string, note?: string): PickOption => ({ value: x, name: schoolName(x), note: note ?? size(x).toLocaleString('en-US') });
    const says = check.waiting
        ? ' '
        : !round.t
          ? 'Anyone in the draft pool'
          : check.nobody
            ? 'Nobody in the draft pool fits'
            : `${many(check.gymnasts, 'gymnast')}, ${(round.w ?? wheel) === 'school' ? many(check.schools, 'school') : `${check.few ? 'might run out with' : 'enough for'} ${many(teams, 'team')}`}`;
    /** Names still in the box aren't in the theme yet. */
    const leave = () => (pending && !leaving ? setLeaving(true) : back());
    return (
        <div className="rt__pick" ref={box}>
            <PickPage
                title={title}
                groups={[
                    {
                        title: 'Conferences and divisions',
                        tab: 'Conference',
                        options: [...divisions.map((d) => option(d)), ...conferences.map((c) => ({ ...option(`conference:${c}`), within: within(`conference:${c}`, null) }))],
                        line: line && `conference:${line}`
                    },
                    {
                        title: 'Schools',
                        tab: 'School',
                        search: `Search ${schools.length} schools`,
                        options: schools.map((t) => ({ ...option(`school:${t.shortName}`, t.conference ?? undefined), slug: t.slug, fullName: t.name, within: within(`school:${t.shortName}`, t.conference) }))
                    },
                    ...THEME_KINDS.map((g) => ({ title: g.title, tab: 'Type', options: g.kinds.map((k) => ({ ...k, note: facts || !needsFacts([k.value]) ? (counted.get(k.value) ?? 0).toLocaleString('en-US') : undefined })) })),
                    {
                        title: 'My list',
                        tab: 'My list',
                        options: [],
                        picked: Boolean(p.only),
                        body: (
                            <div className="rt__mine">
                                {p.only && <TextField label="Name this theme" value={round.n ?? ''} onChange={(n: string) => onChange({ ...round, n: n.slice(0, NAME_MAX) })} />}
                                <PoolList ids={new Set(p.only ?? [])} everyone={pool} says={null} onChange={(ids) => set({ schools: [], kinds: [], only: ids.size ? [...ids] : null })} onPending={(on) => (setPending(on), on || setLeaving(false))} />
                            </div>
                        )
                    }
                ]}
                on={picked}
                toggle={toggle}
                clear={() => onChange(round.w ? { w: round.w } : {})}
                back={leave}
                status={
                    <>
                        {wheel && (
                            <div className="rt__spin">
                                <span>Spin for</span>
                                <SegmentedToggle
                                    size="sm"
                                    value={round.w ?? wheel}
                                    onChange={(v: Wheel) => onChange({ ...round, w: v })}
                                    options={[
                                        { value: 'school', label: 'Schools' },
                                        { value: 'gymnast', label: 'Gymnasts' }
                                    ]}
                                />
                            </div>
                        )}
                        <p className={`pp__status${check.nobody || leaving ? ' pp__status--short' : ''}`} role="status">
                            {leaving ? 'The names you pasted aren’t on the list yet. Tap again to leave without them.' : says}
                        </p>
                    </>
                }
                done={{ label: 'Done', onClick: leave }}
                focusSearch={!full}
            />
        </div>
    );
}
const KIND = Object.fromEntries(KINDS.map((k) => [k.value, true]));
