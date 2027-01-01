import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronLeftIcon, Dropdown, LoadingIndicator, SegmentedToggle } from 'gymcord-design-system';
import { useHoldPage } from '../lib/backToTab';
import { api, NcaaTeam } from '../lib/api';
import { Event, EVENT_LONG, EVENT_SHORT, EVENTS } from '../lib/lineups';
import { useLoad } from '../lib/refresh';
import { currentLineupWeek, formatShortDate, weekRangeShort } from '../lib/season';
import { useSeason } from '../lib/SeasonContext';
import { cellKey, eventTotal, findByName, isLocked, loadScore, loadSheet, looksLow, NO_SCORE, opensAt, readScore, refusal, ScoreMeet, scoreMeets, SheetGymnast, SheetScore, showScore, typeScore, usuallyUp } from '../lib/scoreSheet';
import { countPendingRows } from '../lib/scoreImport';
import { MOBILE_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import { useStickyOffset } from '../lib/useStickyOffset';
import { SchoolLogo } from './SchoolLogo';
import { ScoreAccess } from './ScoreAccess';
import { useToast } from './Toast';
import '../styles/score-sheet.css';

/**
 * A week's meets, then one meet's score sheet. The address says which, so Back works. It's Admin's Scores tab, and the
 * Scores page of people who can only type in scores. The site's owner picks those people here.
 */
export function Scores({ admin = false, owner = false }: { admin?: boolean; owner?: boolean }) {
    const { season, lastWeek } = useSeason();
    const [params, setParams] = useSearchParams();
    const week = Number(params.get('week')) || Math.min(Math.max(currentLineupWeek(season) - 1, 1), lastWeek);
    const meetId = Number(params.get('meet'));
    const [teams, setTeams] = useState<Map<number, NcaaTeam>>(new Map());
    const [loaded, setLoaded] = useState<{ week: number; meets: ScoreMeet[] } | null>(null);
    const meets = loaded?.week === week ? loaded.meets : null;
    const [toCheck, setToCheck] = useState(0);
    const [failed, setFailed] = useState(false);

    useLoad(async (run) => {
        try {
            const [schools, list, pending] = await Promise.all([api.ncaaTeams(), scoreMeets(season, week), admin ? countPendingRows() : 0]);
            if (run.stale) return;
            setTeams(new Map(schools.teams.map((t) => [t.id, t])));
            setLoaded({ week, meets: list });
            setToCheck(pending);
            setFailed(false);
        } catch (e) {
            if (run.refresh) throw e;
            setFailed(true);
        }
    }, [season, week, meetId]);

    // The next sheet opens by itself while someone waits for it. These are real times, also with a test date.
    const [tick, setTick] = useState(0);
    const next = Math.min(...(meets ?? []).filter((m) => !m.open && !m.over).map((m) => Date.parse(m.opens)));
    useEffect(() => {
        const wait = next - Date.now();
        if (wait > 24 * 3600_000) return;
        // This device's clock may be fast, so a sheet that's still closed is asked for again.
        const timer = setTimeout(async () => {
            const list = await scoreMeets(season, week).catch(() => null);
            if (list) setLoaded((was) => (was?.week === week ? { week, meets: list } : was));
            setTick((n) => n + 1);
        }, wait > 0 ? wait + 1000 : 15_000);
        return () => clearTimeout(timer);
    }, [next, season, week, tick]);

    if (failed) return <p className="ad-muted">Couldn&rsquo;t load the meets. Refresh the page to try again.</p>;
    if (!meets) return <LoadingIndicator />;
    const meet = meets.find((m) => m.id === meetId);
    const toMeets = () => setParams({ week: String(week) });
    if (meet?.open) return <Sheet key={meet.id} meet={meet} teams={teams} admin={admin} title={meetTitle(meet, teams)} onBack={toMeets} />;
    if (meet) {
        return (
            <section className="ad-card ad-card--list">
                <SheetHead title={meetTitle(meet, teams)} meet={meet} onBack={toMeets} />
                <p>
                    {meet.over
                        ? 'This meet’s scores are closed. If one is wrong or missing, tell the person who gave you access.'
                        : `This sheet opens at ${opensAt(meet)}${meet.time ? ', 5 minutes before the meet' : ''}. You can leave this page open.`}
                </p>
            </section>
        );
    }

    const days = [...new Set(meets.map((m) => m.date))];
    const list = (
        <section className="ad-card ad-card--list">
            <h2 className="sr-only">Meets</h2>
            {toCheck > 0 && (
                <Link className="ss-check" to="/admin/scores-import">
                    {toCheck === 1 ? '1 score needs' : `${toCheck} scores need`} a gymnast picked
                </Link>
            )}
            <Dropdown
                options={Array.from({ length: Math.max(lastWeek, week) }, (_, i) => ({ value: String(i + 1), label: `Week ${i + 1} · ${weekRangeShort(season, i + 1)}` }))}
                value={String(week)}
                onChange={(v) => setParams({ week: v }, { replace: true })}
            />
            {days.length === 0 && <p className="ad-muted">No meets this week.</p>}
            {days.map((d) => (
                <div key={d} className="ss-day">
                    <h3>{formatShortDate(d)}</h3>
                    <ul className="ad-list">
                        {meets
                            .filter((m) => m.date === d)
                            .map((m) => (
                                <li key={m.id}>
                                    {m.open ? (
                                        <button type="button" className="ss-meet" onClick={() => setParams({ week: String(week), meet: String(m.id) })}>
                                            <span className="ss-meet__who">{meetTitle(m, teams)}</span>
                                            <span className="ss-meet__state">{m.done ? 'All in' : m.scores ? `${m.scores} score${m.scores === 1 ? '' : 's'}` : 'No scores yet'}</span>
                                        </button>
                                    ) : (
                                        <div className="ss-meet ss-meet--closed">
                                            <span className="ss-meet__who">{meetTitle(m, teams)}</span>
                                            <span className="ss-meet__state">{m.over ? (m.done ? 'All in' : 'Closed') : `Opens ${opensAt(m)}`}</span>
                                        </div>
                                    )}
                                </li>
                            ))}
                    </ul>
                </div>
            ))}
            {admin && (
                <p className="ad-muted">
                    Is a time wrong or a meet missing? <Link to="/admin?tab=meets">Fix it in Meets</Link>. You can also <Link to="/admin/scores-import">upload a file</Link>.
                </p>
            )}
        </section>
    );
    if (!owner) return list;
    return (
        <div className="ad-grid">
            {list}
            <ScoreAccess />
        </div>
    );
}

function SheetHead({ title, meet, onBack, children }: { title: string; meet: ScoreMeet; onBack: () => void; children?: React.ReactNode }) {
    const phone = useMediaQuery(MOBILE_QUERY);
    const name = meet.name !== title && meet.name;
    return (
        <div className="ss-head">
            <button type="button" className="ss-back" onClick={onBack} aria-label="All meets">
                <ChevronLeftIcon size={20} />
            </button>
            <div>
                <h2>{title}</h2>
                {phone ? (
                    <>
                        {name && <p className="ad-muted">{name}</p>}
                        <p className="ad-muted">{formatShortDate(meet.date)}</p>
                    </>
                ) : (
                    <p className="ad-muted">{[formatShortDate(meet.date), name].filter(Boolean).join(' · ')}</p>
                )}
            </div>
            {children}
        </div>
    );
}

function meetTitle(m: ScoreMeet, teams: Map<number, NcaaTeam>): string {
    if (m.name && m.teams.length > 4) return m.name;
    const name = (id: number) => teams.get(id)?.shortName ?? 'Unknown school';
    const guests = m.teams.filter((t) => t !== m.host).map(name).sort();
    return m.host && m.teams.includes(m.host) ? (guests.length ? `${guests.join(', ')} at ${name(m.host)}` : name(m.host)) : guests.join(', ');
}

type Trouble = { kind: 'failed' | 'wrong'; text: string };

function Sheet({ meet, teams, admin, title, onBack }: { meet: ScoreMeet; teams: Map<number, NcaaTeam>; admin: boolean; title: string; onBack: () => void }) {
    const toast = useToast();
    const { season } = useSeason();
    useStickyOffset();
    const phone = useMediaQuery(MOBILE_QUERY);
    const [gymnasts, setGymnasts] = useState<SheetGymnast[] | null>(null);
    const [scores, setScores] = useState<Map<string, SheetScore>>(new Map());
    const [failed, setFailed] = useState(false);
    const [saving, setSaving] = useState(0);
    const [saved, setSaved] = useState(false);
    const [trouble, setTrouble] = useState<Map<string, Trouble>>(new Map());
    const schools = useMemo(() => [...meet.teams].sort((a, b) => Number(a === meet.host) - Number(b === meet.host) || (teams.get(a)?.shortName ?? '').localeCompare(teams.get(b)?.shortName ?? '')), [meet, teams]);
    /** On phones, who's listed first for each event. Set once, so rows never move while someone types. */
    const [up, setUp] = useState<Set<string> | null>(null);
    /** Low scores typed since the sheet opened, until someone says they're right. */
    const [low, setLow] = useState<Set<string>>(new Set());
    const [school, setSchool] = useState(schools[0]);
    const [event, setEvent] = useState<Event>('vault');
    const grid = useRef<HTMLDivElement>(null);

    useLoad(async (run) => {
        try {
            const sheet = await loadSheet(meet);
            const first = up ?? (phone ? await usuallyUp(sheet.gymnasts, season) : null);
            if (run.stale) return;
            setUp(first);
            setGymnasts(sheet.gymnasts);
            setScores(sheet.scores);
            setFailed(false);
        } catch (e) {
            if (run.refresh) throw e;
            setFailed(true);
        }
    }, [meet.id]);

    const note = useCallback((key: string, t: Trouble | null) => {
        setTrouble((was) => {
            const next = new Map(was);
            if (t) next.set(key, t);
            else next.delete(key);
            return next;
        });
    }, []);

    const open = useRef(true);
    useEffect(() => {
        open.current = true;
        return () => void (open.current = false);
    }, []);

    // One box's saves go in order, so a quick second try can't be overtaken by the first.
    const queue = useRef(new Map<string, Promise<unknown>>());
    const save = useCallback(
        (gymnast: SheetGymnast, ev: Event, text: string) => {
            const key = cellKey(gymnast.id, ev);
            const value = readScore(text);
            // Someone who already left the sheet can't see its messages.
            const lost = () => !open.current && toast(`Not saved: ${gymnast.firstName} ${gymnast.lastName}, ${EVENT_LONG[ev].toLowerCase()} ${text}`, 'warning');
            if (value === undefined) {
                lost();
                return note(key, { kind: 'wrong', text });
            }
            const run = async () => {
                setSaving((n) => n + 1);
                try {
                    const now = await typeScore(meet.id, gymnast.id, ev, value);
                    setScores((was) => new Map(was).set(key, now));
                    setLow((was) => {
                        const next = new Set(was);
                        if (value !== null && looksLow(value)) next.add(key);
                        else next.delete(key);
                        return next;
                    });
                    note(key, null);
                    if (value === null && now.score !== null) toast(`Road to Nationals has ${showScore(now.score)}, so that counts.${admin ? ' Type over it to change it.' : ''}`);
                    setSaved(true);
                } catch (e) {
                    const why = refusal(e);
                    if (why) {
                        // Trying again won't help, so the box goes back to what counts now.
                        const now = await loadScore(meet, gymnast.id, ev).catch(() => null);
                        if (now) setScores((was) => new Map(was).set(key, now));
                        note(key, null);
                        toast(`Not saved: ${gymnast.firstName} ${gymnast.lastName}, ${EVENT_LONG[ev].toLowerCase()} ${text}. ${why}.`, 'warning');
                        return;
                    }
                    lost();
                    note(key, { kind: 'failed', text });
                } finally {
                    setSaving((n) => n - 1);
                }
            };
            queue.current.set(key, (queue.current.get(key) ?? Promise.resolve()).then(run));
        },
        [meet, admin, note, toast]
    );

    // Leaving with a score that didn't save asks first.
    const unsaved = saving > 0 || trouble.size > 0;
    useHoldPage(unsaved);
    useEffect(() => {
        if (!unsaved) return;
        const ask = (e: BeforeUnloadEvent) => e.preventDefault();
        window.addEventListener('beforeunload', ask);
        return () => window.removeEventListener('beforeunload', ask);
    }, [unsaved]);

    const focusCell = (gymnastId: number, ev: Event) => {
        const box = grid.current?.querySelector<HTMLInputElement>(`input[data-cell="${cellKey(gymnastId, ev)}"]`);
        box?.focus();
        box?.select();
        return Boolean(box);
    };

    /** A school's gymnasts in the order they're shown. */
    const listFor = (teamId: number, ev: Event) => {
        const team = (gymnasts ?? []).filter((g) => g.teamId === teamId);
        if (!phone || !up) return { first: team, rest: [] };
        return { first: team.filter((g) => up.has(cellKey(g.id, ev))), rest: team.filter((g) => !up.has(cellKey(g.id, ev))) };
    };
    const locked = (id: number, ev: Event) => isLocked(scores.get(cellKey(id, ev)) ?? NO_SCORE, admin);
    const inOrder = (teamId: number, ev: Event) => Object.values(listFor(teamId, ev)).flat();

    // After the last gymnast, Enter starts the next event. On a phone that's another list, which has to be there first.
    const [goTo, setGoTo] = useState<{ id: number; ev: Event } | null>(null);
    useEffect(() => {
        if (goTo && focusCell(goTo.id, goTo.ev)) setGoTo(null);
    }, [goTo]);

    const letters = useRef({ typed: '', at: 0 });
    const onKey = (e: React.KeyboardEvent<HTMLInputElement>, g: SheetGymnast, ev: Event) => {
        const team = inOrder(g.teamId, ev);
        const at = team.findIndex((x) => x.id === g.id);
        if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const free = (x: SheetGymnast) => !locked(x.id, ev);
            const next = e.key === 'ArrowUp' ? team.slice(0, at).reverse().find(free) : team.slice(at + 1).find(free);
            const nextEvent = EVENTS.slice(EVENTS.indexOf(ev) + 1).find((x) => team.some((y) => !locked(y.id, x)));
            if (next) focusCell(next.id, ev);
            else if (e.key === 'Enter' && nextEvent) {
                setEvent(nextEvent);
                setGoTo({ id: inOrder(g.teamId, nextEvent).find((x) => !locked(x.id, nextEvent))!.id, ev: nextEvent });
            } else if (e.key === 'Enter') e.currentTarget.blur();
        } else if (/^[\p{L}'-]$/u.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
            // Letters can't be a score, so they look a gymnast up by name.
            e.preventDefault();
            const l = letters.current;
            l.typed = e.timeStamp - l.at > 1200 ? e.key : l.typed + e.key;
            l.at = e.timeStamp;
            const found = findByName(phone ? team : (gymnasts ?? []), l.typed, g.teamId);
            if (found && found.id !== g.id) focusCell(found.id, ev);
        } else {
            letters.current.typed = '';
        }
    };
    const keys = useRef(onKey);
    keys.current = onKey;
    const handleKey = useCallback((e: React.KeyboardEvent<HTMLInputElement>, g: SheetGymnast, ev: Event) => keys.current(e, g, ev), []);

    const shownSchools = phone ? [school] : schools;
    const shownEvents = phone ? [event] : EVENTS;
    const lost = [...trouble].filter(([, t]) => t.kind === 'failed').length;

    /** What to say under a gymnast about one of her scores, if anything. */
    const messageFor = (g: SheetGymnast, ev: Event): { text: string; button?: string; act?: () => void; calm?: boolean } | null => {
        const key = cellKey(g.id, ev);
        const t = trouble.get(key);
        const s = scores.get(key);
        const on = phone ? '' : `${EVENT_LONG[ev]}: `;
        if (t?.kind === 'failed') return { text: `${on}${t.text || 'that'} didn’t save.`, button: 'Try again', act: () => save(g, ev, t.text) };
        if (t) return { text: `${on}“${t.text}” isn’t a score.` };
        if (s && s.typed !== null && s.source !== null && s.typed !== s.source) {
            const [typed, theirs] = [showScore(s.typed), showScore(s.source)];
            return s.score === s.source
                ? { text: `${on}${typed} was typed, but Road to Nationals has ${theirs}, so that counts.`, ...(admin && { button: `Use ${typed}`, act: () => save(g, ev, s.typed!.toFixed(4)) }) }
                : { text: `${on}${typed} was typed and counts. Road to Nationals has ${theirs}.`, ...(admin && { button: `Use ${theirs}`, act: () => save(g, ev, '') }), calm: true };
        }
        // Road to Nationals has the whole meet without this one, so it may have been typed for the wrong gymnast.
        if (admin && meet.done && s && s.typed !== null && s.source === null) return { text: `${on}${showScore(s.typed)} was typed. Road to Nationals doesn’t have it.`, button: 'Remove', act: () => save(g, ev, '') };
        if (low.has(key) && s?.score) return { text: `${on}${showScore(s.score)} is low. Is it right?`, button: 'Yes', act: () => setLow((was) => new Set([...was].filter((k) => k !== key))) };
        return null;
    };
    const row = (g: SheetGymnast) => {
        const messages = shownEvents.flatMap((ev) => messageFor(g, ev) ?? []);
        return (
            <Fragment key={g.id}>
                <tr>
                    <th scope="row">
                        <span>{g.firstName}</span> {g.lastName}
                    </th>
                    {shownEvents.map((ev) => {
                        const key = cellKey(g.id, ev);
                        return (
                            <td key={ev}>
                                <Cell gymnast={g} event={ev} saved={scores.get(key) ?? NO_SCORE} trouble={trouble.get(key)} disabled={locked(g.id, ev)} onSave={save} onKey={handleKey} />
                            </td>
                        );
                    })}
                </tr>
                {messages.map((m) => (
                    <tr key={m.text} className={`ss-note${m.calm ? ' ss-note--calm' : ''}`}>
                        <td colSpan={shownEvents.length + 1}>
                            <div>
                                <span>{m.text}</span>
                                {m.button && (
                                    <button type="button" onClick={m.act}>
                                        {m.button}
                                    </button>
                                )}
                            </div>
                        </td>
                    </tr>
                ))}
            </Fragment>
        );
    };
    const heading = (text: string) => (
        <tr className="ss-group">
            <th scope="colgroup" colSpan={shownEvents.length + 1}>{text}</th>
        </tr>
    );
    const status = (
        <span className="ss-status" role="status">
            {saving > 0 ? 'Saving' : lost ? `${lost} not saved` : saved ? 'Saved' : ''}
        </span>
    );

    return (
        <section className="ad-card ss">
            <SheetHead title={title} meet={meet} onBack={onBack}>
                {!phone && status}
            </SheetHead>
            {!phone && <p className="ad-muted">Type 9875 for 9.875. It saves by itself. Enter goes down, Tab goes across, and typing a last name jumps to her.</p>}

            {phone && (
                <div className="ss-pick">
                    <div className="ss-hint">
                        <p className="ad-muted">Type 9875 for 9.875.</p>
                        {status}
                    </div>
                    {schools.length > 2 ? (
                        <Dropdown options={schools.map((id) => ({ value: String(id), label: teams.get(id)?.shortName ?? '' }))} value={String(school)} onChange={(v) => setSchool(Number(v))} />
                    ) : (
                        schools.length > 1 && <SegmentedToggle size="sm" value={String(school)} onChange={(v) => setSchool(Number(v))} options={schools.map((id) => ({ value: String(id), label: teams.get(id)?.shortName ?? '' }))} />
                    )}
                    <SegmentedToggle size="sm" value={event} onChange={setEvent} options={EVENTS.map((ev) => ({ value: ev, label: EVENT_LONG[ev] }))} />
                </div>
            )}

            {gymnasts?.some((g) => shownSchools.includes(g.teamId) && shownEvents.some((ev) => locked(g.id, ev))) && (
                <p className="ad-muted">Gray scores are locked because Road to Nationals has them.</p>
            )}
            {failed ? (
                <p className="ad-muted">Couldn&rsquo;t load the gymnasts. Refresh the page to try again.</p>
            ) : !gymnasts ? (
                <LoadingIndicator />
            ) : (
                <div className="ss-schools" ref={grid}>
                    {shownSchools.map((id) => {
                        const team = teams.get(id);
                        const roster = gymnasts.filter((g) => g.teamId === id);
                        const { first, rest } = listFor(id, event);
                        const on = (ev: Event) => roster.map((g) => scores.get(cellKey(g.id, ev))?.score).filter((s): s is number => typeof s === 'number');
                        const total = EVENTS.reduce((n, ev) => n + eventTotal(on(ev)), 0);
                        const totalName = EVENTS.every((ev) => on(ev).length >= 5) ? 'Total' : 'Total so far';
                        return (
                            <table key={id} className="ss-table">
                                <caption className={phone && schools.length > 1 ? 'sr-only' : undefined}>
                                    <span>
                                        {team && <SchoolLogo team={team} size={28} />}
                                        <strong>{team?.shortName}</strong>
                                        {total > 0 && <span className="ss-total"><span>{totalName}</span> {total.toFixed(3)}</span>}
                                    </span>
                                </caption>
                                <thead>
                                    <tr>
                                        <th scope="col"><span className="sr-only">Gymnast</span></th>
                                        {shownEvents.map((ev) => (
                                            <th key={ev} scope="col" aria-label={EVENT_LONG[ev]}>{phone ? '' : EVENT_SHORT[ev]}</th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {first.length > 0 && rest.length > 0 && heading(`Usually on ${EVENT_LONG[event].toLowerCase()}`)}
                                    {first.map(row)}
                                    {first.length > 0 && rest.length > 0 && heading('Everyone else')}
                                    {rest.map(row)}
                                </tbody>
                                <tfoot>
                                    <tr>
                                        <th scope="row">Best 5 added up</th>
                                        {shownEvents.map((ev) => (
                                            <td key={ev}>{on(ev).length ? eventTotal(on(ev)).toFixed(3) : '–'}</td>
                                        ))}
                                    </tr>
                                    {phone && total > 0 && (
                                        <tr>
                                            <th scope="row">{totalName}</th>
                                            <td>{total.toFixed(3)}</td>
                                        </tr>
                                    )}
                                </tfoot>
                            </table>
                        );
                    })}
                </div>
            )}
        </section>
    );
}

interface CellProps {
    gymnast: SheetGymnast;
    event: Event;
    saved: SheetScore;
    trouble?: Trouble;
    disabled: boolean;
    onSave: (g: SheetGymnast, ev: Event, text: string) => void;
    onKey: (e: React.KeyboardEvent<HTMLInputElement>, g: SheetGymnast, ev: Event) => void;
}

/** One box. It saves when you leave it, also by changing page. */
const Cell = memo(function Cell({ gymnast, event, saved, trouble, disabled, onSave, onKey }: CellProps) {
    const shown = trouble?.text ?? (saved.score === null ? '' : showScore(saved.score));
    /** What's being typed. Null when nobody is. */
    const [draft, setDraft] = useState<string | null>(null);
    const latest = useRef({ draft, shown });
    latest.current = { draft, shown };
    const leave = () => {
        const { draft: text, shown: was } = latest.current;
        latest.current.draft = null;
        if (text !== null && text.trim() !== was) onSave(gymnast, event, text);
    };
    useEffect(() => leave, []); // eslint-disable-line react-hooks/exhaustive-deps
    // Until the save answers, the box shows what was typed.
    const [sent, setSent] = useState<string | null>(null);
    useEffect(() => setSent(null), [saved, trouble]);
    return (
        <input
            data-cell={cellKey(gymnast.id, event)}
            className={`ss-box${trouble ? ' ss-box--wrong' : ''}`}
            aria-label={`${gymnast.firstName} ${gymnast.lastName}, ${EVENT_LONG[event].toLowerCase()}`}
            aria-invalid={trouble ? true : undefined}
            type="text"
            inputMode="decimal"
            enterKeyHint="next"
            autoComplete="off"
            maxLength={7}
            disabled={disabled}
            value={draft ?? sent ?? shown}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => {
                if (draft !== null && draft.trim() !== shown) {
                    const v = readScore(draft);
                    setSent(v ? showScore(v) : draft);
                }
                leave();
                setDraft(null);
            }}
            onKeyDown={(e) => onKey(e, gymnast, event)}
        />
    );
});
