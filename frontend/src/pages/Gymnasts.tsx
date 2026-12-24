import { DotsMenu } from '../components/DotsMenu';
import { LineupIcon } from '../components/LineupIcons';
import { SchoolLogo } from '../components/SchoolLogo';
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDownIcon, ChevronLeftIcon, CloseIcon, DownloadSimpleIcon, InjuryIcon, LoadingIndicator, SegmentedToggle } from 'gymcord-design-system';
import { DRAFT_ROOM_FILTER, passesPoolFilter, PoolFilters, type PoolFilter } from '../components/PoolFilters';
import { ScoreList, meetCount } from '../components/ScoreList';
import { TakenGymnastsDialog } from '../components/TakenGymnastsDialog';
import { useToast } from '../components/Toast';
import { loadTaken, saveTaken } from '../lib/takenList';
import { api, Division, Gymnast, NcaaTeam, refreshGymnastPool } from '../lib/api';
import { injuryLabel } from '../lib/injury';
import { SeasonScores, loadSeasonScores, summarize } from '../lib/gymnastScores';
import { useLoad } from '../lib/refresh';
import { GYMNAST_HEADINGS, gymnastCells, saveSpreadsheet } from '../lib/spreadsheet';
import { Category, MetricSet } from '../lib/scoreMetrics';
import { pageBeforeStats } from '../lib/lastPage';
import { useClubHighs, type ClubHighs } from '../lib/clubHighs';
import { useClubSeasons, type ClubSeason } from '../lib/clubSeason';
import { rankBySearch, rankSchools } from '../lib/search';
import { MOBILE_QUERY, useMediaQuery } from '../lib/useMediaQuery';

// Plain geometric glyph, not an emoji — every other icon in this table
// (⌄ ▲ ▼ × → ↗ ↘) is a monochrome character that inherits currentColor,
// and a colorful 🔍 would be the one icon that doesn't fit that language.
function SearchIcon() {
    return (
        <svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="7" cy="7" r="5" stroke="currentColor" strokeWidth="1.6" />
            <line x1="11" y1="11" x2="15" y2="15" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
    );
}

// Multi-select filter dropdown used on the University and Division column
// headers. Each instance owns its own open/search state — clicking the
// trigger must not also fire the header's onClick (which sorts).
function ColumnFilterPopover({
    options,
    selected,
    onToggle,
    onClear,
    searchable
}: {
    options: { value: string; label: string }[];
    selected: Set<string>;
    onToggle: (value: string) => void;
    onClear: () => void;
    searchable?: boolean;
}) {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState('');
    const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
    const wrapRef = useRef<HTMLSpanElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (!open) return;
        function reposition() {
            const rect = triggerRef.current?.getBoundingClientRect();
            if (rect) setCoords({ top: rect.bottom + 6, left: rect.left });
        }
        reposition();
        function onPointerDown(e: MouseEvent) {
            const target = e.target as Node;
            if (
                wrapRef.current && !wrapRef.current.contains(target) &&
                !document.querySelector('.col-filter__panel')?.contains(target)
            ) {
                setOpen(false);
            }
        }
        function onKey(e: KeyboardEvent) {
            if (e.key === 'Escape') setOpen(false);
        }
        document.addEventListener('mousedown', onPointerDown);
        document.addEventListener('keydown', onKey);
        window.addEventListener('scroll', reposition, true);
        window.addEventListener('resize', reposition);
        return () => {
            document.removeEventListener('mousedown', onPointerDown);
            document.removeEventListener('keydown', onKey);
            window.removeEventListener('scroll', reposition, true);
            window.removeEventListener('resize', reposition);
        };
    }, [open]);

    const visibleOptions = searchable
        ? rankSchools(options.map(o => ({ ...o, slug: o.value, name: o.label, shortName: o.label })), search)
        : options;

    return (
        <span className="col-filter" ref={wrapRef} onClick={(e) => e.stopPropagation()}>
            <button
                ref={triggerRef}
                type="button"
                className="col-filter__trigger"
                onClick={() => setOpen(o => !o)}
                aria-label="Filter this column"
                aria-expanded={open}
            >
                {searchable ? <SearchIcon /> : '⌄'}
                {selected.size > 0 && <span className="col-filter__badge">{selected.size}</span>}
            </button>
            {open && coords && (
                <div className="col-filter__panel card" style={{ position: 'fixed', top: coords.top, left: coords.left }}>
                    {searchable && (
                        <input
                            type="text"
                            className="col-filter__search"
                            placeholder="Search"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            autoFocus
                        />
                    )}
                    <div className="col-filter__options">
                        {visibleOptions.map(o => (
                            <label className="col-filter__option" key={o.value}>
                                <input type="checkbox" checked={selected.has(o.value)} onChange={() => onToggle(o.value)} />
                                {o.label}
                            </label>
                        ))}
                        {visibleOptions.length === 0 && <div className="col-filter__empty">No matches</div>}
                    </div>
                    {selected.size > 0 && (
                        <button type="button" className="btn-link col-filter__clear" onClick={onClear}>
                            Clear
                        </button>
                    )}
                </div>
            )}
        </span>
    );
}

type ApparatusKey = 'vault' | 'bars' | 'beam' | 'floor';
type MetricKey = 'avg' | 'high' | 'last' | 'nqs';
type ColumnId = `${ApparatusKey}-${MetricKey}`;

const EVENT_ROW: { key: ApparatusKey; label: string }[] = [
    { key: 'vault', label: 'VT' },
    { key: 'bars',  label: 'UB' },
    { key: 'beam',  label: 'BB' },
    { key: 'floor', label: 'FX' }
];

const METRICS: { key: MetricKey; label: string; title: string }[] = [
    { key: 'avg',  label: 'Avg',  title: 'Season average' },
    { key: 'high', label: 'High', title: 'Highest score last season. For freshmen, their highest club score' },
    { key: 'last', label: 'Last', title: 'Most recent meet score' },
    { key: 'nqs',  label: 'NQS',  title: 'National Qualifying Score, the official ranking average' }
];

function columnId(event: ApparatusKey, metric: MetricKey): ColumnId {
    return `${event}-${metric}`;
}

// Derived "if N of her events counted" totals, built from the Avg column
// across apparatus — not stored data, computed per row.
type CompositeKey = 'aa4' | 'top3' | 'top2' | 'top1';
const COMPOSITE_COLUMNS: { key: CompositeKey; n: number; label: string; title: string }[] = [
    { key: 'aa4',  n: 4, label: 'AA',    title: 'All-around: her four event averages added up' },
    { key: 'top3', n: 3, label: 'Best 3', title: 'Her 3 highest event averages added up' },
    { key: 'top2', n: 2, label: 'Best 2', title: 'Her 2 highest event averages added up' },
    { key: 'top1', n: 1, label: 'Best 1', title: 'Her highest event average' }
];

/** Season averages by event, from college or from club. */
type EventAverages = Partial<Record<ApparatusKey, { average: number | null }>>;

/** Club numbers only stand in for a gymnast with no college numbers at all, so a row never mixes the two. */
function hasCollegeNumbers(g: Gymnast, metrics: Record<Category, MetricSet> | undefined): boolean {
    return EVENT_ROW.some(({ key }) => g.eventNqs[key] !== null || (metrics?.[key]?.average ?? null) !== null);
}

/** Whether her row shows anything for this event. */
function hasScoresOn(g: Gymnast, metrics: Record<Category, MetricSet> | undefined, club: ClubSeason | undefined, event: ApparatusKey): boolean {
    if (club) return club.events[event].meets > 0;
    return g.eventNqs[event] !== null || (metrics?.[event]?.average ?? null) !== null;
}

// Requires at least `n` non-null apparatus averages — a specialist with
// only 2 events can't produce a real "3 highest" sum, so that cell is
// null (—) rather than a misleadingly partial total.
function topNAverageSum(metrics: EventAverages | undefined, n: number): number | null {
    const vals = EVENT_ROW
        .map(({ key }) => metrics?.[key]?.average ?? null)
        .filter((v): v is number => v !== null)
        .sort((a, b) => b - a);
    if (vals.length < n) return null;
    return vals.slice(0, n).reduce((sum, v) => sum + v, 0);
}

const COLUMNS_STORAGE_KEY = 'gymcordGymnastsColumns';

// Identity columns beyond Name — togglable like any stat column, just
// rendered outside the per-apparatus grid.
const INFO_COLUMNS: { key: 'university' | 'division'; label: string }[] = [
    { key: 'university', label: 'School' },
    { key: 'division', label: 'Division' }
];

const HIGH_COLUMNS = ['vault-high', 'bars-high', 'beam-high', 'floor-high'];

// First-run defaults: University/Division and every apparatus's "Last" and
// "High" columns start hidden to keep the table dense — the user can turn any of
// them back on via the Columns menu, and that choice then persists.
const DEFAULT_HIDDEN_COLUMNS = ['university', 'division', 'vault-last', 'bars-last', 'beam-last', 'floor-last', ...HIGH_COLUMNS];

// Phones start with only NQS for each event, so all four events fit without
// scrolling sideways. The rest is one tap away. They keep their own choices,
// apart from bigger screens.
const PHONE_COLUMNS_STORAGE_KEY = 'gymcordGymnastsColumnsPhone';
const PHONE_DEFAULT_HIDDEN_COLUMNS = [...DEFAULT_HIDDEN_COLUMNS, 'vault-avg', 'bars-avg', 'beam-avg', 'floor-avg', 'aa4', 'top3', 'top2', 'top1'];

function loadHiddenColumns(phone: boolean): Set<string> {
    try {
        const raw = localStorage.getItem(phone ? PHONE_COLUMNS_STORAGE_KEY : COLUMNS_STORAGE_KEY);
        if (raw) {
            const saved: string[] | { hidden: string[] } = JSON.parse(raw);
            // A plain list was saved before High existed and before the school moved under the name,
            // so both start hidden there too. Anyone can turn them back on.
            return new Set(Array.isArray(saved) ? [...saved, 'university', ...HIGH_COLUMNS] : saved.hidden);
        }
    } catch {
        // fall through to defaults
    }
    return new Set(phone ? PHONE_DEFAULT_HIDDEN_COLUMNS : DEFAULT_HIDDEN_COLUMNS);
}

const EVENT_DETAIL_ROW: { key: keyof Gymnast['eventAverages']; label: string }[] = [
    { key: 'vault', label: 'Vault' },
    { key: 'bars',  label: 'Bars' },
    { key: 'beam',  label: 'Beam' },
    { key: 'floor', label: 'Floor' }
];

// Realistic NCAA scoring band — scores rarely fall outside 9.0-10.0, so
// scaling to this window (instead of 0-10) makes differences between
// events actually visible instead of every value reading as ~95% of scale.
const CHART_MIN = 9.0;
const CHART_MAX = 10.0;

function trendDirection(scores: number[]): 'up' | 'down' | 'flat' {
    if (scores.length < 2) return 'flat';
    const mid = Math.ceil(scores.length / 2);
    const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
    const diff = avg(scores.slice(mid)) - avg(scores.slice(0, mid));
    if (diff > 0.03) return 'up';
    if (diff < -0.03) return 'down';
    return 'flat';
}

const TREND_ICON: Record<'up' | 'down' | 'flat', string> = { up: '↗', down: '↘', flat: '→' };

function Sparkline({ scores }: { scores: number[] }) {
    const width = 200;
    const height = 32;
    const points = scores.map((s, i) => {
        const clamped = Math.min(Math.max(s, CHART_MIN), CHART_MAX);
        const x = scores.length > 1 ? (i / (scores.length - 1)) * width : width / 2;
        const y = height - ((clamped - CHART_MIN) / (CHART_MAX - CHART_MIN)) * height;
        return [x, y];
    });
    const linePath = points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    const areaPath = `${linePath} L${width},${height} L0,${height} Z`;
    const [lastX, lastY] = points[points.length - 1];

    return (
        <svg viewBox={`0 0 ${width} ${height}`} className="sparkline" preserveAspectRatio="none" aria-hidden="true">
            <path d={areaPath} className="sparkline__area" />
            <path d={linePath} className="sparkline__line" />
            <circle cx={lastX} cy={lastY} r={2.5} className="sparkline__dot" />
        </svg>
    );
}

/** A freshman's last club season, in place of the college numbers she doesn't have yet. */
function ClubSeasonStats({ club }: { club: ClubSeason }) {
    const show = (v: number | null) => (v === null ? '—' : v.toFixed(2));
    const fewScores = EVENT_ROW.some(({ key }) => club.events[key].meets >= 3 && club.events[key].meets < 6);
    return (
        <section className="club-season">
            <h3 className="club-season__title">{club.season} club season, Level {club.level}</h3>
            <table className="club-season__table">
                <thead>
                    <tr>
                        <th scope="col">Event</th>
                        <th scope="col">NQS</th>
                        <th scope="col">Avg</th>
                        <th scope="col">Last</th>
                        <th scope="col">Scores</th>
                    </tr>
                </thead>
                <tbody>
                    {EVENT_DETAIL_ROW.map(({ key, label }) => {
                        const e = club.events[key];
                        return (
                            <tr key={key}>
                                <th scope="row">{label}</th>
                                <td>{show(e.nqs)}</td>
                                <td>{show(e.average)}</td>
                                <td>{show(e.last)}</td>
                                <td>{e.meets || '—'}</td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
            <p className="club-season__note">
                No college scores yet. NQS here is worked out from her club meets: her six best scores, minus the top one,
                averaged.{fewScores && " With three to five scores, it's the average of all but the top one."}
            </p>
            <p className="club-season__note">
                Scores from{' '}
                <a href={club.sourceUrl} target="_blank" rel="noopener noreferrer">Meet Scorebook</a>.
            </p>
        </section>
    );
}

function GymnastDetailModal({
    gymnast,
    metrics,
    club,
    onClose
}: {
    gymnast: Gymnast;
    metrics: Record<Category, MetricSet> | undefined;
    /** Her last club season, if she has no college numbers yet. */
    club: ClubSeason | undefined;
    onClose: () => void;
}) {
    // Undefined while loading, null if she has no scores.
    const [stats, setStats] = useState<SeasonScores | null | undefined>();
    const [failed, setFailed] = useState(false);
    const summaries = stats?.season === LAST_SEASON ? summarize(stats.meets) : [];

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    useEffect(() => {
        if (club) return;
        let cancelled = false;
        setStats(undefined);
        setFailed(false);
        loadSeasonScores(gymnast.id, gymnast.team.id, LAST_SEASON).then(
            (s) => { if (!cancelled) setStats(s); },
            () => { if (!cancelled) setFailed(true); }
        );
        return () => { cancelled = true; };
    }, [gymnast.id, club]);

    const bestEvent = useMemo(() => {
        let best: { key: string; label: string; value: number } | null = null;
        for (const { key, label } of EVENT_DETAIL_ROW) {
            const value = metrics?.[key]?.average ?? null;
            if (value !== null && (!best || value > best.value)) best = { key, label, value };
        }
        return best;
    }, [metrics]);

    return (
        <div className="gymnast-modal-backdrop" onClick={onClose}>
            <div
                className="gymnast-modal card"
                role="dialog"
                aria-modal="true"
                aria-label={`${gymnast.firstName} ${gymnast.lastName} performance detail`}
                onClick={(e) => e.stopPropagation()}
            >
                <button type="button" className="gymnast-modal__close" onClick={onClose} aria-label="Close">
                    <CloseIcon />
                </button>

                <div className="gymnast-modal__head">
                    <div className="gymnast-card__team">
                        <div className="gymnast-card__team-name">{gymnast.team.shortName}</div>
                        <div className="gymnast-card__team-conf">{gymnast.team.conference || ''}</div>
                    </div>
                </div>

                <div className="gymnast-modal__name-row">
                    <h2 className="gymnast-modal__name">
                        {gymnast.firstName} {gymnast.lastName}
                    </h2>
                    {gymnast.classYear && <span className="class-pill">{gymnast.classYear}</span>}
                </div>

                {club ? (
                    <ClubSeasonStats club={club} />
                ) : (
                    <>
                        <div className="gymnast-modal__season">
                            <div className="gymnast-modal__season-value">
                                {gymnast.seasonAverage !== null ? gymnast.seasonAverage.toFixed(2) : '—'}
                            </div>
                            <div className="gymnast-modal__season-label">Season average</div>
                        </div>

                        <div className="gymnast-modal__events">
                            {EVENT_DETAIL_ROW.map(({ key, label }) => {
                                const value = metrics?.[key]?.average ?? null;
                                const competes = gymnast.events[key];
                                const summary = summaries.find((s) => s.event === key);
                                const scores = summary?.scores;
                                const trend = scores ? trendDirection(scores) : null;
                                return (
                                    <div className="event-bar-row" key={key}>
                                        <div className="event-bar-row__label">
                                            {label}
                                            {bestEvent?.key === key && (
                                                <span className="event-bar-row__best">Best event</span>
                                            )}
                                            {stats && summary && <span className="event-bar-row__meets">{meetCount(stats, summary)} meets</span>}
                                        </div>
                                        <div className="event-bar-row__track">
                                            {scores && <Sparkline scores={scores} />}
                                            {!scores && stats !== undefined && competes && (
                                                <span className="event-bar-row__no-data">No scores last season</span>
                                            )}
                                        </div>
                                        <div className="event-bar-row__value">
                                            {value !== null ? (
                                                <>
                                                    {trend && (
                                                        <span className={`event-bar-row__trend event-bar-row__trend--${trend}`}>
                                                            {TREND_ICON[trend]}
                                                        </span>
                                                    )}
                                                    {value.toFixed(2)}
                                                </>
                                            ) : competes ? '—' : 'N/A'}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>

                        {failed && <p className="gymnast-modal__note">Couldn't load her scores. Check your connection and try again.</p>}
                        {stats && summaries.length > 0 && (
                            <>
                                <p className="gymnast-modal__note">
                                    Lines show her scores meet by meet last season ({LAST_SEASON}){stats.school && ` at ${stats.school}`}.
                                </p>
                                <ScoreList stats={stats} summaries={summaries} />
                            </>
                        )}
                    </>
                )}

                {gymnast.events.allAround && (
                    <div className="gymnast-modal__aa-note">Competes all-around</div>
                )}
            </div>
        </div>
    );
}

type SortKey = 'name' | 'university' | 'division' | ColumnId | CompositeKey;
type SortState = { key: SortKey; dir: 'asc' | 'desc' };

const COMPOSITE_KEYS = new Set<string>(COMPOSITE_COLUMNS.map(c => c.key));

function getSortValue(
    g: Gymnast,
    metrics: Record<number, Record<Category, MetricSet>>,
    key: SortKey
): string | number | null {
    if (key === 'name') return `${g.lastName} ${g.firstName}`;
    if (key === 'university') return g.team.shortName;
    if (key === 'division') return g.team.division;
    if (COMPOSITE_KEYS.has(key)) {
        const c = COMPOSITE_COLUMNS.find(c => c.key === key)!;
        return topNAverageSum(metrics[g.id], c.n);
    }
    const [event, metric] = key.split('-') as [ApparatusKey, MetricKey];
    if (metric === 'avg') return metrics[g.id]?.[event]?.average ?? null;
    if (metric === 'high') return metrics[g.id]?.[event]?.high ?? null;
    if (metric === 'last') return metrics[g.id]?.[event]?.mostRecent ?? null;
    return g.eventNqs[event];
}

/** The same column from her club season. Text columns never need it. */
function getClubSortValue(club: ClubSeason, highs: ClubHighs | undefined, key: SortKey): number | null {
    if (COMPOSITE_KEYS.has(key)) {
        return topNAverageSum(club.events, COMPOSITE_COLUMNS.find(c => c.key === key)!.n);
    }
    const [event, metric] = key.split('-') as [ApparatusKey, MetricKey];
    return clubValue(club, highs, event, metric);
}

function clubValue(club: ClubSeason, highs: ClubHighs | undefined, event: ApparatusKey, metric: MetricKey): number | null {
    if (metric === 'high') return highs?.events[event] ?? null;
    const e = club.events[event];
    return metric === 'avg' ? e.average : metric === 'last' ? e.last : e.nqs;
}

function compareValues(a: string | number | null, b: string | number | null, dir: 'asc' | 'desc'): number {
    if (a === null && b === null) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    if (typeof a === 'string' || typeof b === 'string') {
        return dir === 'asc' ? String(a).localeCompare(String(b)) : String(b).localeCompare(String(a));
    }
    return dir === 'asc' ? a - b : b - a;
}

/** The season this page's numbers come from. */
const LAST_SEASON = 2026;

const DIVISION_OPTIONS: Division[] = ['Div I', 'Div II', 'Div III'];

/** One table row. Memoized so opening a menu or a gymnast doesn't redraw hundreds of rows. */
const GymnastRow = memo(function GymnastRow({
    g,
    metrics,
    club,
    clubHighs,
    hiddenCols,
    visibleMetricsByEvent,
    visibleComposite,
    lineBefore,
    onOpen
}: {
    g: Gymnast;
    metrics: Record<Category, MetricSet> | undefined;
    /** Her last club season, if she has no college numbers yet. */
    club: ClubSeason | undefined;
    clubHighs: ClubHighs | undefined;
    hiddenCols: Set<string>;
    visibleMetricsByEvent: Record<ApparatusKey, MetricKey[]>;
    visibleComposite: typeof COMPOSITE_COLUMNS;
    /** Columns that start a new group, which get a thin line before them. */
    lineBefore: Set<string>;
    onOpen: (g: Gymnast) => void;
}) {
    return (
        // The whole row can be tapped. Keyboards and screen readers use the button on her name,
        // whose click reaches the row, so the scores still read as a table.
        <tr onClick={() => onOpen(g)}>
            <td className="td-sticky td-sticky--name td-name">
                <span className="gt-g">
                    <SchoolLogo team={g.team} size={24} />
                    <span className="gt-g__text">
                        <span>
                            <button type="button" className="gt-g__name gt-g__open" aria-label={`View performance detail for ${g.firstName} ${g.lastName}`}>
                                {g.firstName} {g.lastName}
                            </button>
                            {g.injuryStatus && g.injuryStatus !== 'healthy' && (
                                <span className="gt-g__injured" title={injuryLabel(g.injuryStatus, g.injuryNote)}>
                                    <InjuryIcon size={14} />
                                    <span className="sr-only">Injured</span>
                                </span>
                            )}
                        </span>
                        {club && (
                            <span className="gt-g__sub gt-g__sub--club">
                                Level {club.level} club{club.season < LAST_SEASON ? `, ${club.season}` : ''}
                            </span>
                        )}
                    </span>
                </span>
            </td>
            {!hiddenCols.has('university') && (
                <td className="td-sticky td-sticky--team">{g.team.shortName}</td>
            )}
            {!hiddenCols.has('division') && (
                <td className={`td-division${g.team.division === null ? ' td-muted' : ''}`}>{g.team.division ?? '—'}</td>
            )}
            {EVENT_ROW.map(({ key: eventKey }) =>
                visibleMetricsByEvent[eventKey].map(metric => {
                    const id = columnId(eventKey, metric);
                    let value: number | null;
                    let extraClass = '';
                    if (club) {
                        value = clubValue(club, clubHighs, eventKey, metric);
                    } else if (metric === 'avg') {
                        value = metrics?.[eventKey]?.average ?? null;
                    } else if (metric === 'high') {
                        value = metrics?.[eventKey]?.high ?? null;
                    } else if (metric === 'last') {
                        value = metrics?.[eventKey]?.mostRecent ?? null;
                        extraClass = ' td-last';
                    } else {
                        value = g.eventNqs[eventKey];
                    }
                    return (
                        <td key={id} className={`stat-figure${lineBefore.has(id) ? ' col-line' : ''}${extraClass}${value === null ? ' td-muted' : club ? ' td-club' : ''}`}>
                            {value !== null ? value.toFixed(2) : '—'}
                        </td>
                    );
                })
            )}
            {visibleComposite.map(c => {
                const value = topNAverageSum(club ? club.events : metrics, c.n);
                return (
                    <td key={c.key} className={`stat-figure${lineBefore.has(c.key) ? ' col-line' : ''}${value === null ? ' td-muted' : club ? ' td-club' : ''}`}>
                        {value !== null ? value.toFixed(2) : '—'}
                    </td>
                );
            })}
        </tr>
    );
});

/** Rows drawn at a time; drawing all 1,700+ froze phones. */
const PAGE_SIZE = 200;
/** Rows drawn before the first paint: enough to fill a screen. The rest of the page follows right after. */
const FIRST_ROWS = 30;

export function Gymnasts() {
    const [teams, setTeams]       = useState<NcaaTeam[]>([]);
    const [filter, setFilter] = useState<PoolFilter>(DRAFT_ROOM_FILTER);
    const [event, setEvent] = useState<'all' | ApparatusKey>('all');
    const selectedTeams = useMemo(() => new Set(filter.schools), [filter.schools]);
    const selectedDivisions = useMemo(() => new Set(filter.divisions), [filter.divisions]);
    const [searchText, setSearchText] = useState<string>('');
    const [everyone, setAll]      = useState<Gymnast[]>([]);
    // Gymnasts already drafted somewhere else, pasted in by the person looking.
    const [taken, setTaken] = useState(loadTaken);
    const [takenOpen, setTakenOpen] = useState(false);
    const all = useMemo(() => (taken.size > 0 ? everyone.filter((g) => !taken.has(g.id)) : everyone), [everyone, taken]);
    const takenCount = everyone.length - all.length;
    const toast = useToast();
    function changeTaken(next: Set<number>, message: string) {
        const before = taken;
        const set = (ids: Set<number>) => {
            setTaken(ids);
            saveTaken(ids);
        };
        set(next);
        toast(message, 'info', { label: 'Undo', onClick: () => set(before) });
    }
    const [loading, setLoading]   = useState(true);
    const [error, setError]       = useState<string | null>(null);
    const [selected, setSelected] = useState<Gymnast | null>(null);
    const [metrics, setMetrics] = useState<Record<number, Record<Category, MetricSet>>>({});
    const [sort, setSort]         = useState<SortState | null>({ key: 'aa4', dir: 'desc' });
    const isPhone = useMediaQuery(MOBILE_QUERY);
    const [phoneHidden, setPhoneHidden] = useState(() => loadHiddenColumns(true));
    const [wideHidden, setWideHidden] = useState(() => loadHiddenColumns(false));
    const [hiddenCols, setHiddenCols] = isPhone ? [phoneHidden, setPhoneHidden] : [wideHidden, setWideHidden];
    const [columnsMenuOpen, setColumnsMenuOpen] = useState(false);

    // Load teams once.
    useEffect(() => {
        (async () => {
            try {
                const { teams } = await api.ncaaTeams();
                setTeams(teams);
            } catch {
                // Non-fatal — the team filter just won't be populated.
            }
        })();
    }, []);

    // Every gymnast and their numbers load once, side by side. Searching and
    // filtering then happen here, with nothing to wait for.
    useLoad(async (run) => {
        if (run.refresh) refreshGymnastPool();
        try {
            // Without the numbers the list is still useful, so don't fail the page.
            const [{ gymnasts }, computed] = await Promise.all([api.gymnasts(), api.allScoreMetrics().catch(() => null)]);
            if (run.stale) return;
            setAll(gymnasts);
            if (computed) setMetrics(computed);
            setError(null);
        } catch (e) {
            if (run.refresh) throw e;
            if (!run.stale) setError("Couldn't load gymnasts. Check your connection and try again.");
        } finally {
            if (!run.stale) setLoading(false);
        }
    }, []);

    // Freshmen have no college numbers, so their last club season fills the gap.
    const clubSeasons = useClubSeasons();
    const clubHighs = useClubHighs();
    const clubOnly = useMemo(() => {
        const map = new Map<number, ClubSeason>();
        for (const g of all) {
            const club = clubSeasons.get(g.id);
            if (club && !hasCollegeNumbers(g, metrics[g.id])) map.set(g.id, club);
        }
        return map;
    }, [all, metrics, clubSeasons]);

    // Typing stays smooth: the box updates first and the table catches up.
    const search = useDeferredValue(searchText);
    const items = useMemo(
        () => all.filter((g) => passesPoolFilter(g, filter) && (event === 'all' || hasScoresOn(g, metrics[g.id], clubOnly.get(g.id), event))),
        [all, filter, event, metrics, clubOnly]
    );

    // Injured gymnasts start out hidden here. Say so when a search is for one of them.
    const hiddenInjured = useMemo(
        () =>
            search.trim() && filter.hideInjured
                ? rankBySearch(all.filter((g) => !passesPoolFilter(g, filter) && passesPoolFilter(g, { ...filter, hideInjured: false }) && (event === 'all' || hasScoresOn(g, metrics[g.id], clubOnly.get(g.id), event))), search).length
                : 0,
        [all, filter, event, metrics, clubOnly, search]
    );

    const searchedTaken = useMemo(
        () => (search.trim() && taken.size > 0 ? rankBySearch(everyone.filter((g) => taken.has(g.id)), search).length : 0),
        [everyone, taken, search]
    );

    // Picking a column while searching sorts the results by it, until the search changes.
    const [sortedSearch, setSortedSearch] = useState<string | null>(null);
    const bestMatchFirst = Boolean(search.trim()) && sortedSearch !== search;

    const [shown, setShown] = useState(PAGE_SIZE);
    const sortedItems = useMemo(() => {
        const matches = rankBySearch(items, search);
        if (!sort) return matches;
        // Club scores aren't comparable with college ones, so they get their own group after every college score.
        const isText = sort.key === 'name' || sort.key === 'university' || sort.key === 'division';
        const sorted = matches
            .map(g => {
                const club = isText ? undefined : clubOnly.get(g.id);
                const value = club ? getClubSortValue(club, clubHighs.get(g.id), sort.key) : getSortValue(g, metrics, sort.key);
                // Too few events for this total? Then her best three, two or one, instead of the alphabet.
                const n = COMPOSITE_COLUMNS.find(c => c.key === sort.key)?.n ?? 0;
                const fewer = value === null ? Array.from({ length: Math.max(0, n - 1) }, (_, i) => topNAverageSum(club ? club.events : metrics[g.id], n - 1 - i)) : [];
                return { g, values: [value, ...fewer], group: club ? 1 : 0 };
            })
            .sort((a, b) => {
                for (let i = 0; i < Math.max(a.values.length, b.values.length); i++) {
                    const x = a.values[i] ?? null;
                    const y = b.values[i] ?? null;
                    if (x === null && y === null) continue;
                    return x !== null && y !== null && a.group !== b.group ? a.group - b.group : compareValues(x, y, sort.dir);
                }
                return 0;
            })
            .map(({ g }) => g);
        // Best matches come first, each group in the table's order, unless a column was picked for this search.
        return bestMatchFirst ? rankBySearch(sorted, search) : sorted;
    }, [items, metrics, clubOnly, clubHighs, sort, search, bestMatchFirst]);

    const resultsLabel = useMemo(() => {
        if (error) return null;
        if (sortedItems.length === 0) return 'No matches. Try a different name or clear the filters.';
        const count = `${sortedItems.length.toLocaleString()} gymnast${sortedItems.length === 1 ? '' : 's'}`;
        // Phones hide the all-around column at first, so say what the order is.
        const hiddenOrder = sort?.key === 'aa4' && sort.dir === 'desc' && hiddenCols.has('aa4') && !bestMatchFirst;
        return hiddenOrder ? `${count} by all-around` : count;
    }, [error, sortedItems.length, sort, hiddenCols, bestMatchFirst]);
    useEffect(() => setShown(PAGE_SIZE), [sortedItems]);

    // Paint a screenful first, then fill in the rest of the page in the background.
    const wanted = Math.min(shown, sortedItems.length);
    const drawn = Math.max(useDeferredValue(wanted), Math.min(FIRST_ROWS, wanted));

    function handleSort(key: SortKey) {
        setSortedSearch(searchText);
        setSort(prev => {
            // Results in best-match order show no arrow, so the first tap sorts instead of reversing.
            if (prev?.key === key && !bestMatchFirst) return { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' };
            return { key, dir: key === 'name' || key === 'university' || key === 'division' ? 'asc' : 'desc' };
        });
    }

    function sortIndicator(key: SortKey) {
        if (sort?.key !== key || bestMatchFirst) return null;
        return <span className="th-sort-arrow" aria-hidden="true">{sort.dir === 'asc' ? '▲' : '▼'}</span>;
    }

    function toggleColumn(id: ColumnId | CompositeKey | 'university' | 'division') {
        setHiddenCols(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id); else next.add(id);
            localStorage.setItem(isPhone ? PHONE_COLUMNS_STORAGE_KEY : COLUMNS_STORAGE_KEY, JSON.stringify({ hidden: [...next] }));
            return next;
        });
    }

    /** Shows one event's gymnasts, best first, by a column that's on screen. */
    function pickEvent(next: 'all' | ApparatusKey) {
        setEvent(next);
        const metric = (['nqs', 'avg', 'high', 'last'] as const).find((m) => next !== 'all' && !hiddenCols.has(columnId(next, m))) ?? 'nqs';
        setSort({ key: next === 'all' ? 'aa4' : columnId(next, metric), dir: 'desc' });
    }

    // The column headers and the filter menu share one set of choices.
    const flip = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
    const toggleTeam = (slug: string) => setFilter((f) => ({ ...f, schools: flip(f.schools, slug) }));
    const toggleDivision = (division: string) => setFilter((f) => ({ ...f, divisions: flip(f.divisions, division) }));

    const teamOptions = useMemo(
        () => teams.map(t => ({ value: t.slug, label: t.shortName })),
        [teams]
    );
    const divisionOptions = useMemo(
        () => DIVISION_OPTIONS.map(d => ({ value: d, label: d })),
        []
    );

    const visibleMetricsByEvent = useMemo(() => {
        const map = {} as Record<ApparatusKey, MetricKey[]>;
        for (const { key: event } of EVENT_ROW) {
            map[event] = METRICS.filter(m => !hiddenCols.has(columnId(event, m.key))).map(m => m.key);
        }
        return map;
    }, [hiddenCols]);

    const visibleComposite = useMemo(
        () => COMPOSITE_COLUMNS.filter(c => !hiddenCols.has(c.key)),
        [hiddenCols]
    );

    // A thin line before each event and before the totals. The pinned name and school columns already end in one.
    const lineBefore = useMemo(() => {
        const starts: string[] = EVENT_ROW.flatMap(({ key }) => visibleMetricsByEvent[key].slice(0, 1).map((m) => columnId(key, m)));
        starts.push(...visibleComposite.slice(0, 1).map((c) => c.key));
        return new Set(hiddenCols.has('division') ? starts.slice(1) : starts);
    }, [hiddenCols, visibleMetricsByEvent, visibleComposite]);

    /** Everyone in the list, in this order, with the score columns that are on. */
    async function download() {
        const events = EVENT_ROW.flatMap(({ key, label }) => visibleMetricsByEvent[key].map((m) => ({ id: columnId(key, m), label: `${label} ${METRICS.find((x) => x.key === m)!.label}` })));
        const columns: { id: ColumnId | CompositeKey; label: string }[] = [...events, ...visibleComposite.map((c) => ({ id: c.key, label: c.label }))];
        const saved = await saveSpreadsheet(['gymnast stats'], [
            [...GYMNAST_HEADINGS, ...columns.map((c) => c.label), 'Scores from'],
            ...sortedItems.map((g) => {
                const club = clubOnly.get(g.id);
                const from = club ? `Level ${club.level} club, ${club.season}` : hasCollegeNumbers(g, metrics[g.id]) ? `College, ${LAST_SEASON}` : null;
                return [...gymnastCells(g), ...columns.map((c) => (club ? getClubSortValue(club, clubHighs.get(g.id), c.id) : (getSortValue(g, metrics, c.id) as number | null))), from];
            })
        ]);
        if (saved) toast(saved, 'success');
    }

    const columnsMenuRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!columnsMenuOpen) return;
        function onPointerDown(e: MouseEvent) {
            if (columnsMenuRef.current && !columnsMenuRef.current.contains(e.target as Node)) {
                setColumnsMenuOpen(false);
            }
        }
        function onKey(e: KeyboardEvent) {
            if (e.key === 'Escape') setColumnsMenuOpen(false);
        }
        document.addEventListener('mousedown', onPointerDown);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', onPointerDown);
            document.removeEventListener('keydown', onKey);
        };
    }, [columnsMenuOpen]);

    if (loading) {
        return (
            <div className="full-page-loader">
                <LoadingIndicator />
            </div>
        );
    }

    return (
        <main className="page page--wide gt-page">
            <div className="gt-top">
                <Link to={pageBeforeStats()} className="gt-back" aria-label="Back" title="Back"><ChevronLeftIcon size={20} /></Link>
                <div className="gt-top__title">
                    <h1 className="page-title">Gymnast stats</h1>
                    <span className="gt-season">{LAST_SEASON} season</span>
                </div>
                <DotsMenu
                    label="More options"
                    items={[
                        { icon: <LineupIcon name="hide" size={20} />, label: 'Hide taken gymnasts', onSelect: () => setTakenOpen(true) },
                        { icon: <DownloadSimpleIcon size={20} />, label: 'Download as a spreadsheet', disabled: sortedItems.length === 0, onSelect: download }
                    ]}
                />
            </div>

            <div className="gt-bar">
                <div className="gt-search">
                    <SearchIcon />
                    <input
                        type="search"
                        className="gt-search__input"
                        placeholder="Search gymnasts or schools"
                        aria-label="Search gymnasts or schools"
                        value={searchText}
                        onChange={(e) => setSearchText(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                        enterKeyHint="search"
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                    />
                    {searchText && (
                        <button type="button" className="gt-search__clear" onClick={() => setSearchText('')} aria-label="Clear search"><CloseIcon /></button>
                    )}
                </div>

                <div className="tr-fa__row gt-filters">
                    <SegmentedToggle
                        size="sm"
                        value={event}
                        onChange={pickEvent}
                        options={[{ value: 'all' as 'all' | ApparatusKey, label: 'All' }, ...EVENT_ROW.map((e) => ({ value: e.key, label: e.label }))]}
                    />
                    <button
                        type="button"
                        className={`pf__button tr-fa__injured${filter.hideInjured ? '' : ' pf__button--on'}`}
                        aria-pressed={!filter.hideInjured}
                        aria-label="Show injured gymnasts"
                        title={filter.hideInjured ? 'Injured gymnasts are hidden. Show them.' : 'Hide injured gymnasts'}
                        onClick={() => setFilter({ ...filter, hideInjured: !filter.hideInjured })}
                    >
                        <InjuryIcon size={18} />
                        <span>Show injured</span>
                    </button>
                    <PoolFilters gymnasts={all} value={filter} start={DRAFT_ROOM_FILTER} onChange={setFilter} total={sortedItems.length} />
                </div>

                <div className="results-row">
                    <div className="results-count">
                        {resultsLabel}
                        {takenCount > 0 && (
                            <button type="button" className="dl-link gt-taken" onClick={() => setTakenOpen(true)}>
                                {takenCount} taken {takenCount === 1 ? 'gymnast' : 'gymnasts'} hidden
                            </button>
                        )}
                    </div>
                    <div className="columns-menu" ref={columnsMenuRef}>
                        <button
                            type="button"
                            className="columns-menu__trigger"
                            onClick={() => setColumnsMenuOpen(o => !o)}
                            aria-expanded={columnsMenuOpen}
                        >
                            {isPhone ? 'More stats' : 'Columns'} <ChevronDownIcon size={16} />
                        </button>
                        {columnsMenuOpen && (
                            <div className="columns-menu__panel card">
                                <div className="columns-menu__group">
                                    <div className="columns-menu__group-label">Info</div>
                                    {INFO_COLUMNS.map(c => (
                                        <label className="columns-menu__option" key={c.key}>
                                            <input
                                                type="checkbox"
                                                checked={!hiddenCols.has(c.key)}
                                                onChange={() => toggleColumn(c.key)}
                                            />
                                            {c.label}
                                        </label>
                                    ))}
                                </div>
                                {EVENT_ROW.map(({ key: eventKey, label }) => (
                                    <div className="columns-menu__group" key={eventKey}>
                                        <div className="columns-menu__group-label">{label}</div>
                                        {METRICS.map(m => {
                                            const id = columnId(eventKey, m.key);
                                            return (
                                                <label className="columns-menu__option" key={id}>
                                                    <input
                                                        type="checkbox"
                                                        checked={!hiddenCols.has(id)}
                                                        onChange={() => toggleColumn(id)}
                                                    />
                                                    {m.label}
                                                </label>
                                            );
                                        })}
                                    </div>
                                ))}
                                <div className="columns-menu__group">
                                    <div className="columns-menu__group-label">Totals</div>
                                    {COMPOSITE_COLUMNS.map(c => (
                                        <label className="columns-menu__option" key={c.key}>
                                            <input
                                                type="checkbox"
                                                checked={!hiddenCols.has(c.key)}
                                                onChange={() => toggleColumn(c.key)}
                                            />
                                            {c.label}
                                        </label>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </div>

            </div>

            {hiddenInjured > 0 && (
                <p className="gt-injured-note">
                    {hiddenInjured === 1 ? '1 injured gymnast matches too.' : `${hiddenInjured} injured gymnasts match too.`}{' '}
                    <button type="button" className="dl-link" onClick={() => setFilter({ ...filter, hideInjured: false })}>
                        Show {hiddenInjured === 1 ? 'her' : 'them'}
                    </button>
                </p>
            )}

            {searchedTaken > 0 && (
                <p className="gt-injured-note">
                    {searchedTaken === 1 ? '1 gymnast you marked taken matches too.' : `${searchedTaken} gymnasts you marked taken match too.`}{' '}
                    <button type="button" className="dl-link" onClick={() => setTakenOpen(true)}>
                        See your taken list
                    </button>
                </p>
            )}

            {error && <div className="form-error" data-load-failed>{error}</div>}

            <div className="table-scroll">
                <table className="gymnast-table">
                    <thead>
                        <tr>
                            <th rowSpan={2} className="th-sticky th-sticky--name th-sortable" onClick={() => handleSort('name')}>
                                Name{sortIndicator('name')}
                            </th>
                            {!hiddenCols.has('university') && (
                                <th rowSpan={2} className="th-sticky th-sticky--team th-sortable" onClick={() => handleSort('university')}>
                                    School{sortIndicator('university')}
                                    <ColumnFilterPopover
                                        options={teamOptions}
                                        selected={selectedTeams}
                                        onToggle={toggleTeam}
                                        onClear={() => setFilter((f) => ({ ...f, schools: [] }))}
                                        searchable
                                    />
                                </th>
                            )}
                            {!hiddenCols.has('division') && (
                                <th rowSpan={2} className="th-sortable th-division" onClick={() => handleSort('division')}>
                                    Division{sortIndicator('division')}
                                    <ColumnFilterPopover
                                        options={divisionOptions}
                                        selected={selectedDivisions}
                                        onToggle={toggleDivision}
                                        onClear={() => setFilter((f) => ({ ...f, divisions: [] }))}
                                    />
                                </th>
                            )}
                            {EVENT_ROW.map(({ key, label }) => (
                                visibleMetricsByEvent[key].length > 0 && (
                                    <th key={key} colSpan={visibleMetricsByEvent[key].length} className={`th-group${lineBefore.has(columnId(key, visibleMetricsByEvent[key][0])) ? ' col-line' : ''}`}>{label}</th>
                                )
                            ))}
                            {visibleComposite.length > 0 && (
                                <th colSpan={visibleComposite.length} className={`th-group${lineBefore.has(visibleComposite[0].key) ? ' col-line' : ''}`}>Totals</th>
                            )}
                        </tr>
                        <tr>
                            {EVENT_ROW.map(({ key: eventKey }) => (
                                visibleMetricsByEvent[eventKey].map(metric => {
                                    const id = columnId(eventKey, metric);
                                    const m = METRICS.find(x => x.key === metric)!;
                                    return (
                                        <th key={id} className={`th-sortable${lineBefore.has(id) ? ' col-line' : ''}`} title={m.title} onClick={() => handleSort(id)}>
                                            {m.label}{sortIndicator(id)}
                                        </th>
                                    );
                                })
                            ))}
                            {visibleComposite.map(c => (
                                <th key={c.key} className={`th-sortable${lineBefore.has(c.key) ? ' col-line' : ''}`} title={c.title} onClick={() => handleSort(c.key)}>
                                    {c.label}{sortIndicator(c.key)}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {sortedItems.slice(0, drawn).map(g => (
                            <GymnastRow
                                key={g.id}
                                g={g}
                                metrics={metrics[g.id]}
                                club={clubOnly.get(g.id)}
                                clubHighs={clubHighs.get(g.id)}
                                hiddenCols={hiddenCols}
                                visibleMetricsByEvent={visibleMetricsByEvent}
                                visibleComposite={visibleComposite}
                                lineBefore={lineBefore}
                                onOpen={setSelected}
                            />
                        ))}
                    </tbody>
                </table>
            </div>
            {sortedItems.length > shown && (
                <div className="gt-more">
                    <button type="button" className="gds-button gds-button--secondary" onClick={() => setShown((n) => n + PAGE_SIZE)}>
                        Show {Math.min(PAGE_SIZE, sortedItems.length - shown)} more
                    </button>
                    <span>{shown} of {sortedItems.length}</span>
                </div>
            )}

            {takenOpen && (
                <TakenGymnastsDialog
                    gymnasts={everyone}
                    taken={taken}
                    onAdd={(gs) => {
                        changeTaken(new Set([...taken, ...gs.map((g) => g.id)]), `${gs.length} taken ${gs.length === 1 ? 'gymnast' : 'gymnasts'} hidden`);
                        setTakenOpen(false);
                    }}
                    onPutBack={(g) => changeTaken(new Set([...taken].filter((id) => id !== g.id)), `${g.firstName} ${g.lastName} is back in the list`)}
                    onClear={() => {
                        changeTaken(new Set(), 'Everyone is back in the list');
                        setTakenOpen(false);
                    }}
                    onClose={() => setTakenOpen(false)}
                />
            )}

            {selected && (
                <GymnastDetailModal gymnast={selected} metrics={metrics[selected.id]} club={clubOnly.get(selected.id)} onClose={() => setSelected(null)} />
            )}
        </main>
    );
}
