import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { injuryLabel } from '../lib/injury';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import Sortable from 'sortablejs';
import {
    Button,
    Dialog,
    Dropdown,
    LoadingIndicator,
    DotsSixIcon,
    DownloadSimpleIcon,
    ShareFatIcon,
    CheckIcon,
    LockIcon,
    HomeIcon,
    AwayIcon,
    InjuryIcon,
    type DropdownOption
} from 'gymcord-design-system';
import { api, Gymnast, League, LeagueMembership } from '../lib/api';
import { draftWhen, isPreDraft } from '../lib/predraft';
import { useAuth } from '../lib/AuthContext';
import { useSeason } from '../lib/SeasonContext';
import { Metric } from '../lib/scoreMetrics';
import { loadSeasonMetrics, metricFor, SeasonMetrics } from '../lib/metrics';
import { formatCountdown, formatLock, isWeekLocked, lockAt, now, weekStatus, WeekStatus, meetDayLocal } from '../lib/season';
import {
    EVENTS,
    EVENT_LONG,
    EVENT_SHORT,
    Event,
    MeetScheduleEntry,
    SelectionMap,
    WeekBreakdown,
    cellKey,
    computeWeekBreakdown,
    clearWeek,
    fetchMeetSchedule,
    fetchScheduledTeamIds,
    fetchSelections,
    fetchWeekScores,
    fmtScore,
    lineupWriteErrorMessage,
    ordinal,
    replaceWeek,
    setSelection,
    weeksWithSelections
} from '../lib/lineups';
import { SchoolLogo } from '../components/SchoolLogo';
import { GymnastSheet } from '../components/GymnastSheet';
import { TeamBadge } from '../components/TeamBadge';
import { DraftedCard } from '../components/DraftedCard';
import { HostOnlyNotice } from '../components/HostOnlyNotice';
import { useToast } from '../components/Toast';
import { MOBILE_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import '../styles/lineups.css';

type ViewMetric = Metric | 'nqs';

const METRIC_OPTIONS: DropdownOption<ViewMetric>[] = [
    { value: 'average', label: 'Average' },
    { value: 'median', label: 'Median' },
    { value: 'mostRecent', label: 'Most recent' },
    { value: 'high', label: 'Season high' },
    { value: 'rolling3', label: 'Last 3 meets' },
    { value: 'avgHome', label: 'Home average' },
    { value: 'avgAway', label: 'Away average' },
    { value: 'nqs', label: 'NQS (last season)' }
];

type SortKey = 'custom' | 'name' | 'school' | Event;

interface RosterRow {
    gymnastId: number;
    gymnast: Gymnast;
}

interface GymnastStatus {
    meets: MeetScheduleEntry[];
    bye: boolean;
    double: boolean;
    location: MeetScheduleEntry['location'];
    known: boolean;
}

interface ShownValue {
    value: number | null;
    fromLastSeason: boolean;
}

const METRIC_KEY = 'gymcord-lineup-metric';

function readMetric(): ViewMetric {
    try {
        const v = window.localStorage.getItem(METRIC_KEY);
        if (v && METRIC_OPTIONS.some((o) => o.value === v)) return v as ViewMetric;
    } catch {
        // ignore
    }
    return 'average';
}

// ---------------------------------------------------------------------------

export function Lineups() {
    const { membershipId, week: weekParam } = useParams<{ membershipId: string; week?: string }>();
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const { user } = useAuth();
    const season = useSeason();
    const toast = useToast();
    const isMobile = useMediaQuery(MOBILE_QUERY);

    const parsedWeek = weekParam ? Number(weekParam) : NaN;
    const viewedWeek = Number.isFinite(parsedWeek) && parsedWeek >= 1 ? Math.min(parsedWeek, season.lastWeek) : season.week;
    const locked = isWeekLocked(season.season, viewedWeek);
    const status = weekStatus(season.season, viewedWeek);
    const viewTeamParam = searchParams.get('team');

    const [membership, setMembership] = useState<LeagueMembership | null>(null);
    const [viewing, setViewing] = useState<LeagueMembership | null>(null);
    const [roster, setRoster] = useState<RosterRow[]>([]);
    const [metrics, setMetrics] = useState<SeasonMetrics>({ current: {}, lastSeason: {} });
    const [schedule, setSchedule] = useState<Record<number, MeetScheduleEntry[]>>({});
    const [scheduledTeams, setScheduledTeams] = useState<Set<number>>(new Set());
    const [selections, setSelections] = useState<SelectionMap>(new Map());
    const [results, setResults] = useState<WeekBreakdown | null>(null);
    const [lastWeekResults, setLastWeekResults] = useState<WeekBreakdown | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const [metric, setMetricState] = useState<ViewMetric>(readMetric);
    const setMetric = (m: ViewMetric) => {
        setMetricState(m);
        try {
            window.localStorage.setItem(METRIC_KEY, m);
        } catch {
            // ignore
        }
    };
    const [sortKey, setSortKey] = useState<SortKey>('custom');
    const [mobileEvent, setMobileEvent] = useState<Event>('vault');
    const [sheetGymnast, setSheetGymnast] = useState<Gymnast | null>(null);
    const [highlight, setHighlight] = useState<string | null>(null);

    const [confirm, setConfirm] = useState<null | 'clear' | 'import' | 'fill'>(null);
    const [fillConflicts, setFillConflicts] = useState<number[]>([]);
    const [bulkBusy, setBulkBusy] = useState(false);
    const [savedAt, setSavedAt] = useState<Date | null>(null);
    const pending = useRef(0);
    const [saving, setSaving] = useState(false);

    const tbodyRef = useRef<HTMLTableSectionElement>(null);
    const rosterRef = useRef<RosterRow[]>([]);
    rosterRef.current = roster;

    const isOwnTeam = Boolean(viewing && user && viewing.userId === user.id);
    const editable = isOwnTeam && !locked;
    const league = viewing?.league ?? membership?.league;
    const upCount = league?.upCount ?? 10;
    const countScore = league?.countScore ?? 5;

    // ---- load ----------------------------------------------------------------
    useEffect(() => {
        if (!membershipId || !user) return;
        let cancelled = false;
        (async () => {
            setLoading(true);
            setError(null);
            try {
                // Start on the roster right away; it's only used once the membership checks out.
                const wantedId = Number(viewTeamParam) || Number(membershipId);
                const wantedRoster = api.rosterForMember(wantedId);
                wantedRoster.catch(() => {});
                const m = await api.getMembershipById(Number(membershipId));
                if (cancelled) return;
                if (!m || m.userId !== user.id) {
                    navigate('/home', { replace: true });
                    return;
                }
                setMembership(m);
                let target = m;
                if (viewTeamParam && Number(viewTeamParam) !== m.id) {
                    const other = await api.getMembershipById(Number(viewTeamParam));
                    if (other && other.leagueId === m.leagueId) target = other;
                }
                if (cancelled) return;
                setViewing(target);

                const rosterRows = await (target.id === wantedId ? wantedRoster : api.rosterForMember(target.id));
                if (cancelled) return;
                const ids = rosterRows.map((r) => r.gymnastId);
                const prevWeek = viewedWeek - 1;
                const showPrev = prevWeek >= 1 && isWeekLocked(season.season, prevWeek) && !locked;
                const [metricsResult, scheduleResult, teamsWithSchedule, sel, weekScores, prevSel, prevScores] = await Promise.all([
                    loadSeasonMetrics(ids, season.season),
                    fetchMeetSchedule(ids, season.season, viewedWeek),
                    fetchScheduledTeamIds(season.season),
                    fetchSelections(target.id, season.season, viewedWeek),
                    locked ? fetchWeekScores(ids, season.season, viewedWeek) : Promise.resolve([]),
                    showPrev ? fetchSelections(target.id, season.season, prevWeek) : Promise.resolve(new Map() as SelectionMap),
                    showPrev ? fetchWeekScores(ids, season.season, prevWeek) : Promise.resolve([])
                ]);
                if (cancelled) return;
                setRoster(rosterRows);
                setMetrics(metricsResult);
                setSchedule(scheduleResult);
                setScheduledTeams(teamsWithSchedule);
                setSelections(sel);
                setResults(locked ? computeWeekBreakdown(ids, sel, weekScores, target.league.countScore) : null);
                setLastWeekResults(showPrev ? computeWeekBreakdown(ids, prevSel, prevScores, target.league.countScore) : null);
            } catch {
                if (!cancelled) setError("Couldn't load this lineup. Check your connection and refresh.");
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [membershipId, viewTeamParam, viewedWeek, locked, user?.id, season.season]);

    // ---- derived ---------------------------------------------------------------
    const counts = useMemo(() => {
        const c: Record<Event, number> = { vault: 0, bars: 0, beam: 0, floor: 0 };
        for (const events of selections.values()) for (const e of events) c[e]++;
        return c;
    }, [selections]);

    const valueOf = useCallback(
        (g: Gymnast, e: Event): ShownValue => {
            if (metric === 'nqs') return { value: g.eventNqs[e], fromLastSeason: g.eventNqs[e] != null };
            return metricFor(metrics, g.id, e, metric);
        },
        [metrics, metric]
    );

    const sortedRoster = useMemo(() => {
        if (sortKey === 'custom') return roster;
        const list = [...roster];
        if (sortKey === 'name') list.sort((a, b) => `${a.gymnast.lastName} ${a.gymnast.firstName}`.localeCompare(`${b.gymnast.lastName} ${b.gymnast.firstName}`));
        else if (sortKey === 'school') list.sort((a, b) => a.gymnast.team.shortName.localeCompare(b.gymnast.team.shortName));
        else {
            const key = sortKey;
            const score = (r: RosterRow) => {
                if (results) return results.cells.get(cellKey(r.gymnastId, key))?.score ?? -1;
                return r.gymnast.events[key] ? valueOf(r.gymnast, key).value ?? -0.5 : -1;
            };
            list.sort((a, b) => score(b) - score(a));
        }
        return list;
    }, [roster, sortKey, valueOf, results]);

    const statusFor = useCallback(
        (g: Gymnast): GymnastStatus => {
            const meets = schedule[g.id] ?? [];
            const known = scheduledTeams.has(g.team.id);
            return {
                meets,
                bye: known && meets.length === 0,
                double: meets.length >= 2,
                location: meets.length === 1 ? meets[0].location : null,
                known
            };
        },
        [schedule, scheduledTeams]
    );

    const warnings = useMemo(() => {
        if (!editable) return [];
        const out: string[] = [];
        const byeUp: string[] = [];
        const injuredUp: string[] = [];
        for (const r of roster) {
            const picked = selections.get(r.gymnastId);
            if (!picked || picked.size === 0) continue;
            const name = `${r.gymnast.firstName} ${r.gymnast.lastName}`;
            if (statusFor(r.gymnast).bye) byeUp.push(name);
            if (r.gymnast.injuryStatus !== 'healthy') injuredUp.push(name);
        }
        // Name them, so nobody has to hunt through four events to find who it is.
        const list = (names: string[]) =>
            names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : new Intl.ListFormat('en-US').format(names);
        if (byeUp.length) out.push(`No meet this week: ${list(byeUp)}.`);
        if (injuredUp.length) out.push(`Listed as injured: ${list(injuredUp)}.`);
        return out;
    }, [editable, roster, selections, statusFor]);

    // Which status icons this roster shows, so the key only explains those.
    const rosterStatus = useMemo(() => {
        const st = roster.map((r) => statusFor(r.gymnast));
        return {
            home: st.some((s) => s.location === 'home'),
            away: st.some((s) => s.location === 'away'),
            double: st.some((s) => s.double),
            injured: roster.some((r) => r.gymnast.injuryStatus !== 'healthy')
        };
    }, [roster, statusFor]);

    // ---- drag to reorder (desktop, own team, custom order) --------------------
    const dragEnabled = isOwnTeam && sortKey === 'custom' && !isMobile;
    useEffect(() => {
        if (!dragEnabled || loading || !tbodyRef.current || !viewing) return;
        const tbody = tbodyRef.current;
        const sortable = Sortable.create(tbody, {
            handle: '.lu-drag',
            animation: 150,
            onEnd: () => {
                const orderedIds = Array.from(tbody.children)
                    .map((el) => Number((el as HTMLElement).dataset.gymnastId))
                    .filter((id) => !Number.isNaN(id));
                const byId = new Map(rosterRef.current.map((r) => [r.gymnastId, r]));
                setRoster(orderedIds.map((id) => byId.get(id)).filter((r): r is RosterRow => Boolean(r)));
                api.reorderRoster(viewing.leagueId, viewing.id, orderedIds).catch(() => toast("Couldn't save the new order.", 'warning'));
            }
        });
        return () => sortable.destroy();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [dragEnabled, loading, viewing?.id]);

    // ---- writes ------------------------------------------------------------------
    function beginSave() {
        pending.current++;
        setSaving(true);
    }
    function endSave(ok: boolean) {
        pending.current = Math.max(0, pending.current - 1);
        if (pending.current === 0) {
            setSaving(false);
            if (ok) setSavedAt(new Date());
        }
    }

    async function toggle(g: Gymnast, event: Event) {
        if (!viewing) return;
        if (!editable) {
            if (isOwnTeam && locked) toast(`Week ${viewedWeek} is locked.`, 'warning');
            return;
        }
        const checked = !(selections.get(g.id)?.has(event) ?? false);
        if (checked && counts[event] >= upCount) {
            toast(`You already have ${upCount} up on ${EVENT_LONG[event].toLowerCase()}. Take someone off first.`, 'warning');
            return;
        }
        if (isWeekLocked(season.season, viewedWeek, now())) {
            toast(`Week ${viewedWeek} just locked.`, 'warning');
            return;
        }
        if (checked && !g.events[event]) toast(`${g.firstName} doesn't usually compete ${EVENT_LONG[event].toLowerCase()}.`, 'info');
        setSelections((cur) => {
            const next = new Map(cur);
            const set = new Set(next.get(g.id) ?? []);
            if (checked) set.add(event);
            else set.delete(event);
            next.set(g.id, set);
            return next;
        });
        beginSave();
        try {
            await setSelection(viewing.id, viewing.leagueId, g.id, event, season.season, viewedWeek, checked);
            endSave(true);
        } catch (err) {
            setSelections((cur) => {
                const rolled = new Map(cur);
                const s = new Set(rolled.get(g.id) ?? []);
                if (checked) s.delete(event);
                else s.add(event);
                rolled.set(g.id, s);
                return rolled;
            });
            endSave(false);
            toast(lineupWriteErrorMessage(err), 'warning');
        }
    }

    async function runBulk(kind: 'clear' | 'import' | 'fill') {
        if (!viewing) return;
        setBulkBusy(true);
        try {
            if (kind === 'clear') {
                await clearWeek(viewing.id, season.season, viewedWeek);
                setSelections(new Map());
                toast(`Week ${viewedWeek} lineup cleared`, 'success');
            } else if (kind === 'import') {
                const rosterIds = new Set(roster.map((r) => r.gymnastId));
                const source = await fetchSelections(viewing.id, season.season, viewedWeek - 1);
                const filtered: SelectionMap = new Map([...source].filter(([id]) => rosterIds.has(id)));
                await replaceWeek(viewing.id, viewing.leagueId, season.season, viewedWeek, filtered);
                setSelections(await fetchSelections(viewing.id, season.season, viewedWeek));
                toast(`Copied your Week ${viewedWeek - 1} lineup`, 'success');
            } else {
                for (let w = viewedWeek + 1; w <= season.lastWeek; w++) {
                    await replaceWeek(viewing.id, viewing.leagueId, season.season, w, selections);
                }
                toast(`Copied to Weeks ${viewedWeek + 1} to ${season.lastWeek}`, 'success');
            }
            setSavedAt(new Date());
        } catch (err) {
            toast(lineupWriteErrorMessage(err), 'warning');
        } finally {
            setBulkBusy(false);
            setConfirm(null);
        }
    }

    async function askFill() {
        if (!viewing) return;
        setFillConflicts(await weeksWithSelections(viewing.id, season.season, viewedWeek));
        setConfirm('fill');
    }

    // ---- render ------------------------------------------------------------------
    if (error) {
        return (
            <main className="page">
                <p className="muted">{error}</p>
            </main>
        );
    }
    if (loading || !membership || !viewing || !league) {
        return (
            <div className="full-page-loader">
                <LoadingIndicator />
            </div>
        );
    }

    if (isOwnTeam && !membership.isPlaying) {
        return (
            <main className="page page--wide lu">
                <HostOnlyNotice membership={membership} />
            </main>
        );
    }

    const hasAny = [...selections.values()].some((s) => s.size > 0);
    const totalUp = EVENTS.reduce((a, e) => a + counts[e], 0);
    const hiddenPicks = !isOwnTeam && !locked;

    return (
        <main className={`page page--wide lu${isMobile ? ' lu--mobile' : ''}`}>
            {!isOwnTeam && (
                <div className="lu-viewing">
                    <TeamBadge color1={viewing.teamColor1} color2={viewing.teamColor2} teamName={viewing.teamName} size="sm" />
                    <span className="lu-viewing__text">{locked ? `Week ${viewedWeek} lineup` : 'Roster'}</span>
                    <Link to={`/leagues/${membership.id}/lineups/${viewedWeek}`} className="lu-viewing__back">
                        Back to my team
                    </Link>
                </div>
            )}

            {isOwnTeam && !isPreDraft(league) && roster.length > 0 && (
                <DraftedCard key={membership.id} memberId={membership.id} league={league} rosterIds={roster.map((r) => r.gymnastId)} />
            )}

            {!(isPreDraft(league) && roster.length === 0) && (
                <>
                {isMobile && isOwnTeam && (
                    <p className="lu-team">
                        <strong>{viewing.teamName}</strong> <span>{league.name}</span>
                    </p>
                )}
                <WeekRibbon
                    season={season.season}
                    week={viewedWeek}
                    status={status}
                    results={results}
                    upCount={upCount}
                    counts={counts}
                    editable={editable}
                    saving={saving}
                    savedAt={savedAt}
                />
                </>
            )}

            {roster.length === 0 ? (
                <EmptyRoster membershipId={membership.id} isOwn={isOwnTeam} league={league} />
            ) : (
                <>
                    {warnings.length > 0 && (
                        <ul className="lu-warnings">
                            {warnings.map((w) => (
                                <li key={w}>{w}</li>
                            ))}
                        </ul>
                    )}

                    <div className="lu-toolbar">
                        <div className="lu-toolbar__group">
                            {editable && (
                                <>
                                    {viewedWeek > 1 && (
                                        <Button variant="secondary" icon={<DownloadSimpleIcon size={16} />} disabled={bulkBusy} onClick={() => setConfirm('import')}>
                                            Use Week {viewedWeek - 1}
                                        </Button>
                                    )}
                                    <Button variant="secondary" icon={<ShareFatIcon size={16} />} disabled={bulkBusy || !hasAny || viewedWeek >= season.lastWeek} onClick={askFill}>
                                        Copy to later weeks
                                    </Button>
                                </>
                            )}
                        </div>
                        <div className="lu-toolbar__group lu-toolbar__group--right">
                            {!results && <Dropdown options={METRIC_OPTIONS} value={metric} onChange={setMetric} />}
                            <Dropdown<SortKey>
                                options={[
                                    { value: 'custom', label: isOwnTeam ? 'My order' : 'Their order' },
                                    { value: 'name', label: 'Name' },
                                    { value: 'school', label: 'School' },
                                    ...EVENTS.map((e) => ({ value: e as SortKey, label: `Highest on ${EVENT_SHORT[e]}` }))
                                ]}
                                value={sortKey}
                                onChange={setSortKey}
                            />
                            {editable && (
                                <Button variant="tertiary" className="lu-clear" disabled={!hasAny || bulkBusy} onClick={() => setConfirm('clear')}>
                                    Clear
                                </Button>
                            )}
                        </div>
                    </div>

                    {results &&
                        (isMobile ? (
                            <details className="lu-marks">
                                <summary>What the marks mean</summary>
                                <Legend countScore={countScore} highlight={highlight} onHighlight={setHighlight} />
                            </details>
                        ) : (
                            <Legend countScore={countScore} highlight={highlight} onHighlight={setHighlight} />
                        ))}

                    {hiddenPicks && <p className="lu-hidden-note">You can see their Week {viewedWeek} lineup once it locks, {formatLock(lockAt(season.season, viewedWeek))}.</p>}

                    {isMobile ? (
                        <MobileList
                            rows={sortedRoster}
                            event={mobileEvent}
                            onEvent={setMobileEvent}
                            counts={counts}
                            upCount={upCount}
                            selections={selections}
                            results={results}
                            lastWeek={lastWeekResults}
                            valueOf={valueOf}
                            statusFor={statusFor}
                            editable={editable}
                            hidePicks={hiddenPicks}
                            sorted={sortKey !== 'custom'}
                            onToggle={toggle}
                            onOpen={setSheetGymnast}
                        />
                    ) : (
                        <div className={`lu-matrix-card${highlight ? ` lu-matrix-card--hl lu-matrix-card--hl-${highlight}` : ''}`}>
                            <table className="lu-matrix">
                                <thead>
                                    <tr>
                                        <th className="lu-matrix__name-col">Gymnast</th>
                                        {EVENTS.map((e) => (
                                            <th key={e} className="lu-matrix__event-col">
                                                <span className="lu-ev-head">
                                                    <span className="lu-ev-head__label" title={EVENT_LONG[e]}>
                                                        {EVENT_LONG[e]}
                                                    </span>
                                                    {results ? (
                                                        <span className="lu-ev-head__total">{fmtScore(results.events[e].total)}</span>
                                                    ) : !hiddenPicks ? (
                                                        <Counter count={counts[e]} cap={upCount} />
                                                    ) : null}
                                                </span>
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody ref={tbodyRef}>
                                    {sortedRoster.map((row) => {
                                        const g = row.gymnast;
                                        const st = statusFor(g);
                                        return (
                                            <tr key={row.gymnastId} data-gymnast-id={row.gymnastId} className={g.injuryStatus === 'long_term' ? 'lu-row--out' : st.bye && !results ? 'lu-row--bye' : undefined}>
                                                <td className="lu-matrix__name-col">
                                                    <div className="lu-name">
                                                        {dragEnabled && (
                                                            <span className="lu-drag" aria-hidden="true" title="Drag to reorder">
                                                                <DotsSixIcon size={14} />
                                                            </span>
                                                        )}
                                                        <SchoolLogo team={g.team} size={30} />
                                                        <button type="button" className="lu-name__btn" onClick={() => setSheetGymnast(g)}>
                                                            <span className="lu-name__full">
                                                                {g.firstName} {g.lastName}
                                                                <StatusIcons gymnast={g} status={st} />
                                                            </span>
                                                            <MeetLine gymnast={g} status={st} />
                                                        </button>
                                                    </div>
                                                </td>
                                                {EVENTS.map((e) => (
                                                    <td key={e} className="lu-matrix__event-col">
                                                        <PickCell
                                                            gymnast={g}
                                                            event={e}
                                                            checked={!hiddenPicks && (selections.get(g.id)?.has(e) ?? false)}
                                                            atCap={counts[e] >= upCount}
                                                            editable={editable}
                                                            result={results?.cells.get(cellKey(g.id, e)) ?? null}
                                                            isResults={Boolean(results)}
                                                            value={valueOf(g, e)}
                                                            lastWeekCounted={lastWeekResults?.cells.get(cellKey(g.id, e))?.state === 'counted'}
                                                            onToggle={() => toggle(g, e)}
                                                        />
                                                    </td>
                                                ))}
                                            </tr>
                                        );
                                    })}
                                </tbody>
                                {results && (
                                    <tfoot>
                                        <tr>
                                            <th className="lu-matrix__name-col">
                                                Team total <span className="lu-total">{fmtScore(results.total)}</span>
                                            </th>
                                            {EVENTS.map((e) => (
                                                <td key={e} className="lu-matrix__event-col lu-foot">
                                                    <span className="lu-foot__total">{fmtScore(results.events[e].total)}</span>
                                                    <span className="lu-foot__best">best {fmtScore(results.events[e].best)}</span>
                                                </td>
                                            ))}
                                        </tr>
                                    </tfoot>
                                )}
                            </table>
                        </div>
                    )}

                    {results && <ResultsSummary results={results} roster={roster} status={status} isOwn={isOwnTeam} onOpen={setSheetGymnast} />}

                    {!results && (
                        <div className="lu-footnote">
                            <p>Tap a name for her schedule and stats.</p>
                            <ul className="lu-key">
                                {metric === 'nqs' ? (
                                    <li>NQS is last season’s official National Qualifying Score.</li>
                                ) : (
                                    <li>
                                        <b>9.850’</b> last season’s score, until she competes that event this year
                                    </li>
                                )}
                                {lastWeekResults && (
                                    <li>
                                        <i className="lu-key__corner" aria-hidden="true" /> marked corner: counted for {isOwnTeam ? 'you' : 'them'} last week
                                    </li>
                                )}
                                {rosterStatus.home && (
                                    <li>
                                        <span className="lu-icon lu-icon--home"><HomeIcon size={14} /></span> home meet
                                    </li>
                                )}
                                {rosterStatus.away && (
                                    <li>
                                        <span className="lu-icon lu-icon--away"><AwayIcon size={14} /></span> away meet
                                    </li>
                                )}
                                {rosterStatus.double && (
                                    <li>
                                        <span className="lu-icon lu-icon--double">2×</span> two meets this week, best score counts
                                    </li>
                                )}
                                {rosterStatus.injured && (
                                    <li>
                                        <span className="lu-icon lu-icon--injury-short_term"><InjuryIcon size={14} /></span> injured, tap her name for details
                                    </li>
                                )}
                            </ul>
                        </div>
                    )}
                </>
            )}

            <GymnastSheet
                gymnast={sheetGymnast}
                season={season.season}
                weekNumber={viewedWeek}
                meets={sheetGymnast ? schedule[sheetGymnast.id] : undefined}
                hasSchedule={sheetGymnast ? scheduledTeams.has(sheetGymnast.team.id) : false}
                onClose={() => setSheetGymnast(null)}
            />

            <Dialog
                open={confirm === 'clear'}
                onClose={() => setConfirm(null)}
                title={`Clear your Week ${viewedWeek} lineup?`}
                actions={
                    <>
                        <Button variant="tertiary" onClick={() => setConfirm(null)} disabled={bulkBusy}>
                            Keep it
                        </Button>
                        <Button className="btn-danger" onClick={() => runBulk('clear')} disabled={bulkBusy}>
                            {bulkBusy ? 'Clearing' : 'Clear lineup'}
                        </Button>
                    </>
                }
            >
                <p>This takes off {totalUp === 1 ? 'your 1 pick' : `all ${totalUp} picks`}. Your roster stays the same.</p>
            </Dialog>

            <Dialog
                open={confirm === 'import'}
                onClose={() => setConfirm(null)}
                title={`Use your Week ${viewedWeek - 1} lineup for Week ${viewedWeek}?`}
                actions={
                    <>
                        <Button variant="tertiary" onClick={() => setConfirm(null)} disabled={bulkBusy}>
                            Cancel
                        </Button>
                        <Button onClick={() => runBulk('import')} disabled={bulkBusy}>
                            {bulkBusy ? 'Copying' : 'Copy lineup'}
                        </Button>
                    </>
                }
            >
                <p>{hasAny ? `This replaces the ${totalUp} pick${totalUp === 1 ? '' : 's'} you have now. ` : ''}Anyone who has left your roster is skipped.</p>
            </Dialog>

            <Dialog
                open={confirm === 'fill'}
                onClose={() => setConfirm(null)}
                title={viewedWeek + 1 === season.lastWeek ? `Copy this lineup to Week ${season.lastWeek}?` : `Copy this lineup to Weeks ${viewedWeek + 1} to ${season.lastWeek}?`}
                actions={
                    <>
                        <Button variant="tertiary" onClick={() => setConfirm(null)} disabled={bulkBusy}>
                            Cancel
                        </Button>
                        <Button onClick={() => runBulk('fill')} disabled={bulkBusy}>
                            {bulkBusy ? 'Copying' : 'Copy lineup'}
                        </Button>
                    </>
                }
            >
                <p>
                    Then you'll have a lineup even if you forget a week. You can still change any week until it locks.
                    {fillConflicts.length > 0 && (
                        <>
                            {' '}
                            <strong>
                                This replaces the lineups you've already set for Week{fillConflicts.length > 1 ? 's' : ''} {fillConflicts.join(', ')}.
                            </strong>
                        </>
                    )}
                </p>
            </Dialog>
        </main>
    );
}

// ---------------------------------------------------------------------------

function Counter({ count, cap }: { count: number; cap: number }) {
    const cls = count > cap ? 'over' : count === cap ? 'full' : count >= cap - 2 ? 'near' : 'under';
    return (
        <span className={`lu-counter lu-counter--${cls}`} aria-label={`${count} of ${cap} up`}>
            {count === cap && <CheckIcon size={11} />}
            {count}/{cap}
        </span>
    );
}

function WeekRibbon(props: {
    season: number;
    week: number;
    status: WeekStatus;
    results: WeekBreakdown | null;
    upCount: number;
    counts: Record<Event, number>;
    editable: boolean;
    saving: boolean;
    savedAt: Date | null;
}) {
    const { season, week, status, results, editable, saving, savedAt } = props;
    const lock = lockAt(season, week);
    const msLeft = lock.getTime() - now().getTime();
    const urgent = status === 'open' && msLeft < 24 * 3600 * 1000;

    return (
        <section className={`lu-ribbon lu-ribbon--${status}${urgent ? ' lu-ribbon--urgent' : ''}`}>
            <div className="lu-ribbon__state">
                {status === 'open' ? (
                    <span>
                        Locks {formatLock(lock)} · <strong>{formatCountdown(msLeft)}</strong> left
                    </span>
                ) : (
                    <>
                        <LockIcon size={14} />
                        <span>{status === 'live' ? 'Lineups are locked. Scores update as meets finish.' : 'Week finished.'}</span>
                    </>
                )}
            </div>
            <div className="lu-ribbon__aside">
                {results ? (
                    <span className="lu-ribbon__score">
                        {fmtScore(results.total)}
                        <span className="lu-ribbon__score-label">{results.hasAnyScores ? (status === 'live' ? 'so far' : 'points') : 'no scores yet'}</span>
                    </span>
                ) : editable ? (
                    <span className="lu-ribbon__save" aria-live="polite">
                        {saving ? 'Saving' : ''}
                        {!saving && savedAt && <span className="lu-ribbon__saved">Saved</span>}
                    </span>
                ) : null}
            </div>
        </section>
    );
}

function MeetLine({ gymnast, status }: { gymnast: Gymnast; status: GymnastStatus }) {
    const school = gymnast.team.shortName;
    if (status.bye) return <span className="lu-name__meet lu-name__meet--bye">{school} · no meet this week</span>;
    if (status.meets.length === 0) return <span className="lu-name__meet">{school}</span>;
    const m = status.meets[0];
    const day = meetDayLocal(m.meetDate, m.meetTime);
    const extra = status.meets.length > 1 ? ` + ${status.meets.length - 1} more` : '';
    return (
        <span className="lu-name__meet">
            {school} · {m.location === 'away' ? '@' : 'vs'} {m.opponent ?? 'TBA'}, {day}
            {extra}
        </span>
    );
}

function StatusIcons({ gymnast, status }: { gymnast: Gymnast; status: GymnastStatus }) {
    return (
        <span className="lu-icons">
            {gymnast.injuryStatus !== 'healthy' && (
                <span
                    className={`lu-icon lu-icon--injury-${gymnast.injuryStatus}`}
                    title={`${injuryLabel(gymnast.injuryStatus, gymnast.injuryNote)}${gymnast.injuryNote ? `: ${gymnast.injuryNote}` : ''}`}
                >
                    <InjuryIcon size={14} />
                </span>
            )}
            {status.double && (
                <span className="lu-icon lu-icon--double" title="Two meets this week. Her best score on each event counts.">
                    2×
                </span>
            )}
            {status.location === 'home' && (
                <span className="lu-icon lu-icon--home" title="Home meet">
                    <HomeIcon size={14} />
                </span>
            )}
            {status.location === 'away' && (
                <span className="lu-icon lu-icon--away" title="Away meet">
                    <AwayIcon size={14} />
                </span>
            )}
        </span>
    );
}

const STATE_LABEL: Record<string, string> = {
    counted: 'Up, counted',
    missed: 'Not up, would have counted',
    dropped: 'Up, not in the top scores',
    bench: 'Not up, wouldn’t have counted'
};

function PickCell(props: {
    gymnast: Gymnast;
    event: Event;
    checked: boolean;
    atCap: boolean;
    editable: boolean;
    isResults: boolean;
    result: { state: string; score: number | null; rank?: number } | null;
    value: ShownValue;
    lastWeekCounted: boolean;
    onToggle: () => void;
    big?: boolean;
}) {
    const { gymnast: g, event, checked, atCap, editable, isResults, result, value, lastWeekCounted, onToggle, big } = props;
    const competes = g.events[event];

    if (isResults) {
        if (!result) {
            return (
                <span className={`lu-res lu-res--none${checked ? ' lu-res--dnc' : ''}`} title={checked ? 'Up, but no score this week (counts as 0)' : 'Didn’t compete'}>
                    {checked ? 'DNC' : '—'}
                </span>
            );
        }
        return (
            <span
                className={`lu-res lu-res--${result.state}`}
                title={`${STATE_LABEL[result.state]}${result.rank && result.state === 'counted' ? `, ${ordinal(result.rank)} best on ${EVENT_SHORT[event]}` : ''}`}
            >
                <span className="lu-res__mark" aria-hidden="true" />
                {fmtScore(result.score)}
                <span className="sr-only">, {STATE_LABEL[result.state]}</span>
            </span>
        );
    }

    const disabled = !editable || (!checked && atCap);
    const label = `${g.firstName} ${g.lastName}, ${EVENT_LONG[event]}${value.value != null ? `, ${value.value.toFixed(3)}` : ''}`;
    return (
        <button
            type="button"
            role="checkbox"
            aria-checked={checked}
            aria-label={label}
            aria-disabled={disabled}
            className={`lu-pick${checked ? ' lu-pick--on' : ''}${disabled ? ' lu-pick--disabled' : ''}${!competes ? ' lu-pick--off-event' : ''}${big ? ' lu-pick--big' : ''}${!editable ? ' lu-pick--readonly' : ''}`}
            onClick={onToggle}
            title={editable && !checked && atCap ? `${EVENT_LONG[event]} is full` : undefined}
        >
            <span className="lu-pick__box" aria-hidden="true">
                {checked && <CheckIcon size={big ? 17 : 15} />}
            </span>
            <span className={`lu-pick__score${value.fromLastSeason ? ' lu-pick__score--prev' : ''}`}>
                {competes || value.value != null ? fmtScore(value.value) : '—'}
                {value.fromLastSeason && <span className="lu-pick__prev-mark">’</span>}
            </span>
            {lastWeekCounted && <span
                    className="lu-pick__last"
                    role="img"
                    aria-label="Counted last week"
                    title="That gymnast's score counted for your team last week."
                />}
        </button>
    );
}

function Legend({ countScore, highlight, onHighlight }: { countScore: number; highlight: string | null; onHighlight: (s: string | null) => void }) {
    const items: { key: string; label: string }[] = [
        { key: 'counted', label: `Up, counted (top ${countScore})` },
        { key: 'missed', label: 'Not up, would have counted' },
        { key: 'dropped', label: `Up, not in the top ${countScore}` },
        { key: 'bench', label: 'Not up, wouldn’t have counted' },
        { key: 'dnc', label: 'Up, didn’t compete (0)' }
    ];
    return (
        <div className="lu-legend" role="group" aria-label="What the marks mean">
            {items.map((i) => (
                <button
                    key={i.key}
                    type="button"
                    aria-pressed={highlight === i.key}
                    className={`lu-legend__item${highlight === i.key ? ' lu-legend__item--on' : ''}`}
                    onMouseEnter={() => onHighlight(i.key)}
                    onMouseLeave={() => onHighlight(null)}
                    onClick={() => onHighlight(highlight === i.key ? null : i.key)}
                >
                    <span className={`lu-res lu-res--${i.key} lu-res--chip`}>
                        {i.key === 'dnc' ? 'DNC' : <span className="lu-res__mark" aria-hidden="true" />}
                    </span>
                    {i.label}
                </button>
            ))}
        </div>
    );
}

function ResultsSummary({ results, roster, status, isOwn, onOpen }: { results: WeekBreakdown; roster: RosterRow[]; status: WeekStatus; isOwn: boolean; onOpen: (g: Gymnast) => void }) {
    const byId = new Map(roster.map((r) => [r.gymnastId, r.gymnast]));
    if (!results.hasAnyScores) {
        return (
            <section className="lu-summary">
                <p className="muted">{status === 'live' ? 'No scores are in yet for this week. They show up here as meets finish.' : 'No scores were recorded for this week.'}</p>
            </section>
        );
    }
    const efficiency = results.maxPossible > 0 ? (results.total / results.maxPossible) * 100 : 0;
    const gap = results.maxPossible - results.total;
    return (
        <section className="lu-summary">
            <div className="lu-summary__stats">
                <div className="lu-stat">
                    <span className="lu-stat__value">{fmtScore(results.total)}</span>
                    <span className="lu-stat__label">{isOwn ? 'Your' : 'Their'} score{status === 'live' ? ' so far' : ''}</span>
                </div>
                <div className="lu-stat">
                    <span className="lu-stat__value">{fmtScore(results.maxPossible)}</span>
                    <span className="lu-stat__label">Best possible with this roster</span>
                </div>
                <div className="lu-stat">
                    <span className="lu-stat__value">{efficiency.toFixed(1)}%</span>
                    <span className="lu-stat__label">of the best possible score</span>
                    <span className="lu-meter" aria-hidden="true">
                        <span style={{ width: `${Math.min(efficiency, 100)}%` }} />
                    </span>
                </div>
            </div>
            {results.missed.length > 0 ? (
                <div className="lu-missed">
                    <h3 className="lu-section-title">
                        Not up, but would have counted <span className="lu-missed__gap">{gap.toFixed(3)} points missed</span>
                    </h3>
                    <ul>
                        {results.missed.slice(0, 6).map((m) => {
                            const g = byId.get(m.gymnastId);
                            if (!g) return null;
                            return (
                                <li key={`${m.gymnastId}-${m.event}`}>
                                    <button type="button" className="lu-link" onClick={() => onOpen(g)}>
                                        {g.firstName} {g.lastName}
                                    </button>{' '}
                                    scored <strong>{fmtScore(m.score)}</strong> on {EVENT_LONG[m.event].toLowerCase()}, {isOwn ? 'your' : 'their'} {m.wouldRank === 1 ? 'best' : `${ordinal(m.wouldRank)} best`} there.
                                </li>
                            );
                        })}
                    </ul>
                </div>
            ) : (
                <p className="lu-perfect">Perfect lineup: every score that could count did.</p>
            )}
        </section>
    );
}

function MobileList(props: {
    rows: RosterRow[];
    event: Event;
    onEvent: (e: Event) => void;
    counts: Record<Event, number>;
    upCount: number;
    selections: SelectionMap;
    results: WeekBreakdown | null;
    lastWeek: WeekBreakdown | null;
    valueOf: (g: Gymnast, e: Event) => ShownValue;
    statusFor: (g: Gymnast) => GymnastStatus;
    editable: boolean;
    hidePicks: boolean;
    sorted: boolean;
    onToggle: (g: Gymnast, e: Event) => void;
    onOpen: (g: Gymnast) => void;
}) {
    const { rows, event, onEvent, counts, upCount, selections, results, lastWeek, valueOf, statusFor, editable, hidePicks, sorted, onToggle, onOpen } = props;
    // In custom order, put this event's competitors first so the list you're picking from is the useful one.
    const ordered = sorted ? rows : [...rows].sort((a, b) => Number(b.gymnast.events[event]) - Number(a.gymnast.events[event]));
    return (
        <div className="lu-mobile">
            <div className="lu-evtabs" role="tablist" aria-label="Event">
                {EVENTS.map((e) => (
                    <button key={e} type="button" role="tab" aria-selected={e === event} className={`lu-evtab${e === event ? ' lu-evtab--on' : ''}`} onClick={() => onEvent(e)}>
                        <span className="lu-evtab__label">{EVENT_LONG[e]}</span>
                        {results ? (
                            <span className="lu-evtab__sub">{fmtScore(results.events[e].total)}</span>
                        ) : hidePicks ? null : (
                            <span className={`lu-evtab__sub lu-evtab__sub--${counts[e] === upCount ? 'full' : 'open'}`}>
                                {counts[e]}/{upCount}
                            </span>
                        )}
                    </button>
                ))}
            </div>
            <ul className="lu-mlist">
                {ordered.map(({ gymnast: g }) => {
                    const st = statusFor(g);
                    const picked = selections.get(g.id);
                    return (
                        <li key={g.id} className={`lu-mrow${!g.events[event] ? ' lu-mrow--off' : ''}${g.injuryStatus === 'long_term' ? ' lu-row--out' : ''}`}>
                            <SchoolLogo team={g.team} size={32} />
                            <button type="button" className="lu-mrow__info" onClick={() => onOpen(g)}>
                                <span className="lu-mrow__name">
                                    {g.firstName} {g.lastName}
                                    <StatusIcons gymnast={g} status={st} />
                                </span>
                                <MeetLine gymnast={g} status={st} />
                            </button>
                            <PickCell
                                gymnast={g}
                                event={event}
                                checked={!hidePicks && (picked?.has(event) ?? false)}
                                atCap={counts[event] >= upCount}
                                editable={editable}
                                isResults={Boolean(results)}
                                result={results?.cells.get(cellKey(g.id, event)) ?? null}
                                value={valueOf(g, event)}
                                lastWeekCounted={lastWeek?.cells.get(cellKey(g.id, event))?.state === 'counted'}
                                onToggle={() => onToggle(g, event)}
                                big
                            />
                        </li>
                    );
                })}
            </ul>
            {results && (
                <div className="lu-mtotal">
                    <span>Team total</span>
                    <strong>{fmtScore(results.total)}</strong>
                </div>
            )}
        </div>
    );
}

function EmptyRoster({ membershipId, isOwn, league }: { membershipId: number; isOwn: boolean; league: League }) {
    const season = useSeason();
    if (isPreDraft(league)) {
        return (
            <section className="lu-empty">
                <h2>No team yet</h2>
                <p>{draftWhen(league, season.now)} {isOwn ? "You'll get your gymnasts then." : ''}</p>
                {isOwn && (
                    <Link to={`/leagues/${membershipId}`} className="gds-button gds-button--primary">
                        Go to my draft list
                    </Link>
                )}
            </section>
        );
    }
    return (
        <section className="lu-empty">
            <h2>{isOwn ? 'No gymnasts on your roster yet' : 'This team has no gymnasts yet'}</h2>
            {isOwn && (
                <>
                    <p>Add the gymnasts you drafted first. You can paste the whole list at once.</p>
                    <Link to={`/leagues/${membershipId}`} className="gds-button gds-button--primary">
                        Add gymnasts
                    </Link>
                </>
            )}
        </section>
    );
}
