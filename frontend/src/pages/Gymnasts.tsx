import { memo, useDeferredValue, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeftIcon, CloseIcon, Dialog, DownloadSimpleIcon, Dropdown, InfoIcon, InjuryIcon, LoadingIndicator, SegmentedToggle, type DropdownOption } from 'gymcord-design-system';
import { DotsMenu } from '../components/DotsMenu';
import { MoreStatsDialog, type Fact, type Extra } from '../components/MoreStatsDialog';
import { GymnastSheet } from '../components/GymnastSheet';
import { LineupIcon } from '../components/LineupIcons';
import { CLASSES, DRAFT_ROOM_FILTER, hiddenByInjury, InjuredButton, InjuredMatches, passesPoolFilter, PoolFilters, type ExtraFilter, type PoolFilter } from '../components/PoolFilters';
import { SCORE_CHOICES } from '../components/scoreChoices';
import { SchoolLogo } from '../components/SchoolLogo';
import { TakenGymnastsDialog } from '../components/TakenGymnastsDialog';
import { useToast } from '../components/Toast';
import { api, refreshGymnastPool, type Gymnast } from '../lib/api';
import { useClubHighs } from '../lib/clubHighs';
import { useClubSeasons } from '../lib/clubSeason';
import { loadAllFacts, type PageFacts } from '../lib/gymnastFacts';
import { injuryLabel } from '../lib/injury';
import { pageBeforeStats } from '../lib/lastPage';
import { EVENTS, EVENT_SHORT, fmtScore, type Event } from '../lib/lineups';
import { useLoad } from '../lib/refresh';
import { rankBySearch } from '../lib/search';
import { useSeason } from '../lib/SeasonContext';
import { buildRows, isCount, isPlace, isTotal, LAST_SEASON, loadSeason, refreshSeasons, seasonHasScores, sortRows, type SeasonStats, type Stat, type StatsRow, type StatsSort } from '../lib/seasonStats';
import { GYMNAST_HEADINGS, gymnastCells, saveSpreadsheet } from '../lib/spreadsheet';
import { loadTaken, saveTaken } from '../lib/takenList';
import { transfersOf } from '../lib/transfers';
import { MOBILE_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import '../styles/stats.css';

const icon = (value: string) => SCORE_CHOICES.find((c) => c.value === value)?.icon;

/** Every stat, in the order the menus list them. `col` is its heading when one event shows. */
const STATS: (DropdownOption<Stat> & { col: string; short?: string })[] = [
    { value: 'average', label: 'Average', col: 'Average', icon: icon('average') },
    { value: 'nqs', label: 'NQS', col: 'NQS', icon: icon('nqs') },
    { value: 'median', label: 'Median', col: 'Median', icon: icon('median') },
    { value: 'mostRecent', label: 'Most recent', col: 'Most recent', icon: icon('mostRecent') },
    { value: 'high', label: 'Season high', col: 'High', icon: icon('high') },
    { value: 'n99', label: '9.9+ scores', col: '9.9+', icon: <LineupIcon name="star" /> },
    { value: 'n995', label: '9.95+ scores', col: '9.95+', icon: <LineupIcon name="shootingStar" /> },
    { value: 'rank', label: 'Rank', col: 'Rank', icon: <LineupIcon name="rank" /> },
    { value: 'meets', label: 'Meets competed %', col: 'Meets competed\u00a0%', icon: <LineupIcon name="competed" /> },
    { value: 'training', label: 'Spotted training', col: 'Spotted training', icon: <LineupIcon name="spotted" /> },
    // Only on the menus once they're picked under More stats.
    { value: 'improving', label: 'Improving', col: 'Improving', icon: <LineupIcon name="improving" /> },
    { value: 'teamRank', label: 'School rank', col: 'School rank', short: 'School\nrank', icon: <LineupIcon name="teamRank" /> }
];
const isExtra = (s: Stat): s is Extra & Stat => s === 'improving' || s === 'teamRank';
const statOf = (s: Stat) => STATS.find((x) => x.value === s)!;
const EVENT_NAMES: Record<Event, string> = { vault: 'Vault', bars: 'Bars', beam: 'Beam', floor: 'Floor' };
/** Headings that wrap onto two lines, so their columns stay narrow. */
const NARROW: Stat[] = ['mostRecent', 'meets', 'training', 'teamRank'];
const lastColumn = (s: Stat) => (s === 'meets' ? 'Any' : s === 'improving' ? 'Events' : isTotal(s) ? 'Total' : 'AA');

const MONTHS = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const classOf = (g: Gymnast) => CLASSES.find((c) => c.value === g.classYear?.toUpperCase().replace(/^R-/, ''))?.short ?? '';

const SOURCES: { what: string; who: string; only?: 'training' }[] = [
    { what: 'Scores and NQS', who: 'Road to Nationals' },
    { what: 'Rosters and class years', who: 'The 2027 roster spreadsheet by welcometomunity, kale, Gymfan95, enna, Bruin_Hokie and sl' },
    { what: 'Fall training', who: 'cosmiclovecat’s training spreadsheet', only: 'training' },
    { what: 'Injuries', who: 'Gymfan95’s injury spreadsheet and College Gym News' },
    { what: 'Elite, home states and majors', who: 'Bruin_Hokie’s hometowns spreadsheet' },
    { what: 'Transfers', who: 'College Gym News' },
    { what: 'Level 10 scores', who: 'Ally and Meet Scorebook' }
];

const STATE_CODES: Record<string, string> = Object.fromEntries(
    'Alabama AL,Alaska AK,Arizona AZ,Arkansas AR,California CA,Colorado CO,Connecticut CT,Delaware DE,District of Columbia DC,Florida FL,Georgia GA,Hawaii HI,Idaho ID,Illinois IL,Indiana IN,Iowa IA,Kansas KS,Kentucky KY,Louisiana LA,Maine ME,Maryland MD,Massachusetts MA,Michigan MI,Minnesota MN,Mississippi MS,Missouri MO,Montana MT,Nebraska NE,Nevada NV,New Hampshire NH,New Jersey NJ,New Mexico NM,New York NY,North Carolina NC,North Dakota ND,Ohio OH,Oklahoma OK,Oregon OR,Pennsylvania PA,Puerto Rico PR,Rhode Island RI,South Carolina SC,South Dakota SD,Tennessee TN,Texas TX,Utah UT,Vermont VT,Virginia VA,Washington WA,West Virginia WV,Wisconsin WI,Wyoming WY'
        .split(',')
        .map((s) => [s.slice(0, -3), s.slice(-2)])
);

/** Rows drawn at a time; drawing all 1,700+ froze phones. */
const PAGE_SIZE = 200;
/** Rows drawn before the first paint: enough to fill a screen. The rest of the page follows right after. */
const FIRST_ROWS = 30;

const PICKS_KEY = 'gymcordStatsPicked';
/** The stats picked last time: the one or two for all events, and phones' fourth column for one event. */
function loadPicks(): Stat[] {
    const start: Stat[] = ['average', 'nqs', 'n99'];
    try {
        const saved: unknown = JSON.parse(localStorage.getItem(PICKS_KEY) ?? 'null');
        if (Array.isArray(saved)) return start.map((s, i) => (STATS.some((x) => x.value === saved[i]) ? (saved[i] as Stat) : s));
    } catch {
        // Fall through to the first choices.
    }
    return start;
}

const EXTRAS_KEY = 'gymcordStatsMore';
const EXTRAS: Extra[] = ['improving', 'teamRank', 'elite', 'home', 'transfer', 'major'];
/** What was picked under More stats last time. */
function loadExtras(): Extra[] {
    try {
        const saved: unknown = JSON.parse(localStorage.getItem(EXTRAS_KEY) ?? '[]');
        return Array.isArray(saved) ? EXTRAS.filter((e) => saved.includes(e)) : [];
    } catch {
        return [];
    }
}

/** The best numbers get a hint of green, by the number itself: 9.9 and up the most, 9.85 and up a little. */
function shade(row: StatsRow, stat: Stat, value: number | null, digits: number): string {
    if (value == null || row.club || stat === 'meets' || stat === 'training') return '';
    // By the number on screen, so two 9.90s never look different.
    const seen = Number(fmtScore(value, digits));
    const [top, good] = stat === 'rank' ? [value <= 10, value <= 25] : stat === 'teamRank' ? [value <= 6, false] : stat === 'improving' ? [Number(value.toFixed(2)) >= 0.1, false] : isCount(stat) ? [value >= 10, value >= 5] : [seen >= 9.9, seen >= 9.85];
    return top ? ' st-n--top' : good ? ' st-n--good' : '';
}

function show(value: number | null, stat: Stat, digits: number, percent: boolean): string {
    if (value == null) return '—';
    if (stat === 'training') return MONTHS[value];
    if (isPlace(stat)) return `#${value}`;
    if (stat === 'improving') return value ? `+${digits === 2 ? value.toFixed(2).slice(1) : value.toFixed(2)}` : digits === 2 ? '=' : 'Steady';
    if (stat === 'meets') return percent ? `${value}%` : String(value);
    return isCount(stat) ? String(value) : fmtScore(value, digits);
}

/** Her scores through the season. The word is the one in her pop-up: Improving, Steady, or nothing. */
function Trend({ scores, by }: { scores: number[]; by: number | null }) {
    const [w, h, low] = [100, 26, 9.7];
    const points = scores.map((s, i) => [3 + (i / (scores.length - 1)) * (w - 6), 3 + (1 - (Math.max(s, low) - low) / (10 - low)) * (h - 6)]);
    const label = `${scores.length} scores, ${fmtScore(Math.min(...scores))} to ${fmtScore(Math.max(...scores))}`;
    return (
        <span className="st-trend__both">
            <svg width={w} height={h} className="st-line" role="img" aria-label={label}>
                <title>{label}</title>
                <polyline points={points.map((p) => p.map((n) => n.toFixed(1)).join()).join(' ')} />
            </svg>
            <span className="st-trend__word">{by == null ? '' : by > 0 ? 'Improving' : 'Steady'}</span>
        </span>
    );
}

function SortHeading({ on, dir, onClick, className, children }: { on: boolean; dir: StatsSort['dir']; onClick: () => void; className?: string; children: ReactNode }) {
    return (
        <th scope="col" className={className} aria-sort={on ? (dir === 'desc' ? 'descending' : 'ascending') : undefined}>
            <button type="button" className={`st-th${on ? ' st-th--on' : ''}`} onClick={onClick}>
                {on && <i className="st-arrow" aria-hidden="true">{dir === 'desc' ? '▼' : '▲'}</i>}
                {children}
            </button>
        </th>
    );
}

/** One table row. Memoized so opening a menu or a gymnast doesn't redraw hundreds of rows. */
const Row = memo(function Row({ row, place, event, stats, sort, phone, about, onOpen }: { row: StatsRow; about: ReactNode; place: number | null; event: number | 'all'; stats: Stat[]; sort: StatsSort; phone: boolean; onOpen: (g: Gymnast) => void }) {
    const { g, club } = row;
    const digits = phone && event === 'all' ? 2 : 3;
    const cell = (stat: Stat, at: number | 'all', key: string, className?: string) => {
        const value = at === 'all' ? row.all[stat] : row.values[stat][at];
        const sorted = (sort.stat === stat || (stat === 'rank' && sort.stat === 'average' && !stats.includes('average'))) && sort.event === at;
        // An all-around score is out of 40, so only its rank gets a color.
        const green = at === 'all' && !isPlace(stat) ? '' : shade(row, stat, value, digits);
        const seenOn = isTotal(stat) && !isCount(stat) && stat !== 'meets' && at === 'all';
        return (
            <td key={key} className={className}>
                <span className={`st-n${green}${value || (stat === 'improving' && value === 0) ? '' : ' st-n--none'}${stat === 'improving' && value === 0 && digits === 3 ? ' st-n--word' : ''}${sorted ? ' st-n--by' : ''}`}>
                    {stat === 'training' && value == null && event !== 'all' && !phone ? 'Not spotted' : seenOn ? (value ?? '—') : show(value, stat, digits, !phone || event !== 'all')}
                </span>
            </td>
        );
    };
    return (
        // The whole row can be tapped. Keyboards and screen readers use the button on her name,
        // whose click reaches the row, so the scores still read as a table.
        <tr className={`${club ? 'st-club' : ''}${about ? ' st-facts' : ''}` || undefined} onClick={() => onOpen(g)}>
            <td className="st-place">{place}</td>
            <td className="st-who">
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
                        {about && <span className="gt-g__sub st-about">{about}</span>}
                    </span>
                </span>
            </td>
            {!phone && <td className="st-class">{classOf(g)}</td>}
            {event === 'all'
                ? stats.flatMap((stat, i) => [...EVENTS.map((e, at) => cell(stat, at, `${i}${e}`, at === 0 ? 'st-first' : undefined)), cell(stat, 'all', `${i}all`)])
                : stats.map((stat) => cell(stat, event, stat))}
            {event !== 'all' && !phone && <td className="st-trend">{(row.scores[event]?.length ?? 0) > 1 && <Trend scores={row.scores[event]!} by={row.values.improving[event]} />}</td>}
        </tr>
    );
});

export function Gymnasts() {
    const phone = useMediaQuery(MOBILE_QUERY);
    const narrow = useMediaQuery('(max-width: 1100px)');
    const tiny = useMediaQuery('(max-width: 350px)');
    const toast = useToast();
    const { season: thisSeason } = useSeason();

    const [everyone, setEveryone] = useState<Gymnast[]>([]);
    // The season on screen is the one these scores are from. `wanted` runs ahead of it while another season loads.
    const [stats, setStats] = useState<SeasonStats & { season: number }>({ season: LAST_SEASON, gymnasts: new Map(), training: new Map() });
    const { season } = stats;
    const [wantedSeason, setWantedSeason] = useState(LAST_SEASON);
    const [started, setStarted] = useState(false);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    // Every gymnast and their scores load at once. Searching and filtering then happen here, with nothing to wait for.
    useLoad(async (run) => {
        if (run.refresh) {
            refreshGymnastPool();
            refreshSeasons();
        }
        try {
            const { gymnasts } = await api.gymnasts();
            const teams = new Map(gymnasts.map((g) => [g.id, g.team.id]));
            // Without the scores the list is still useful, so don't fail the page.
            const [loaded, hasStarted] = await Promise.all([loadSeason(wantedSeason, teams).catch(() => null), thisSeason > LAST_SEASON && seasonHasScores(thisSeason)]);
            if (run.stale) return;
            setEveryone(gymnasts);
            if (loaded) {
                setStats({ ...loaded, season: wantedSeason });
                setError(null);
            } else if (run.refresh) throw new Error('Scores didn’t load');
            else if (wantedSeason !== season) {
                toast(`Couldn't load ${wantedSeason}. Check your connection and try again.`, 'warning');
                setWantedSeason(season);
            } else setError("Couldn't load the scores. Check your connection and try again.");
            setStarted(hasStarted);
        } catch (e) {
            if (run.refresh) throw e;
            if (!run.stale) setError("Couldn't load gymnasts. Check your connection and try again.");
        } finally {
            if (!run.stale) setLoading(false);
        }
    }, [wantedSeason]);
    const clubs = useClubSeasons();
    const clubHighs = useClubHighs();
    const rows = useMemo(() => buildRows(everyone, season, stats, clubs, clubHighs), [everyone, season, stats, clubs, clubHighs]);
    const hasTraining = stats.training.size > 0;

    // What the table shows.
    const [picked, setPicked] = useState(loadPicks);
    // Picked under More stats: each one shows on the page and can be filtered by.
    const [extras, setExtras] = useState(loadExtras);

    const picks = picked.map((s, i): Stat => (s === 'training' && !hasTraining ? (['average', 'nqs', 'n99'] as const)[i] : s));
    const [event, setEvent] = useState<number | 'all'>('all');
    const [sort, setSort] = useState<StatsSort>(() => ({ stat: picked[0] === 'rank' ? 'average' : picked[0], event: 'all', dir: 'desc' }));
    const columns = useMemo((): Stat[] => {
        if (event === 'all') return phone || narrow ? [picks[0]] : [picks[0], picks[1]];
        // The narrowest phones have room for three when the last one is wide.
        if (phone) return tiny && isExtra(picks[2]) ? ['average', 'nqs', picks[2]] : ['average', 'nqs', 'high', picks[2]];
        const more = (['improving', 'teamRank'] as const).filter((s) => extras.includes(s));
        return narrow ? ['average', 'nqs', 'high', ...(more.length > 0 ? more : (['n99', 'meets'] as const))] : ['average', 'nqs', 'high', 'median', 'mostRecent', 'n99', 'n995', 'meets', ...more, ...(hasTraining ? (['training'] as const) : [])];
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [event, phone, narrow, tiny, hasTraining, picks.join(), extras]);

    const [moreOpen, setMoreOpen] = useState(false);
    const wantFacts = extras.some((e) => e === 'elite' || e === 'home' || e === 'major');
    const [facts, setFacts] = useState<ReadonlyMap<number, PageFacts>>(new Map());
    useEffect(() => {
        if (!wantFacts) return;
        let cancelled = false;
        loadAllFacts().then(
            (f) => !cancelled && setFacts(f),
            () => !cancelled && toast("Couldn't load that. Check your connection and try again.", 'warning')
        );
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [wantFacts]);
    const [moreFilter, setMoreFilter] = useState<Partial<Record<Extra, string[]>>>({});
    const extraFilters = useMemo((): (ExtraFilter & { of: Extra })[] => {
        const majors = [...new Set([...facts.values()].flatMap((f) => f.major ?? []))].sort((a, b) => a.localeCompare(b));
        const homes = (abroad: boolean) => [...new Set([...facts.values()].flatMap((f) => (f.home && f.abroad === abroad ? [f.home] : [])))].sort();
        const plain = (list: string[]) => list.map((v) => ({ value: v, name: v }));
        const all: Record<Extra, Pick<ExtraFilter, 'label' | 'options' | 'kind'>> = {
            improving: { label: 'Improving', kind: 'any', options: [{ value: 'up', short: 'Going up', name: 'Improving' }, { value: 'steady', short: 'Steady', name: 'Steady' }] },
            teamRank: { label: 'School rank', kind: 'one', options: ['3', '6'].map((v) => ({ value: v, short: `Top ${v}`, name: `Top ${v} at her school` })) },
            elite: { label: 'Elite', kind: 'any', options: [{ value: 'yes', short: 'Yes', name: 'Elite' }] },
            home: { label: 'Home state or country', kind: 'list', options: plain([...homes(false), ...homes(true)]) },
            transfer: { label: 'Transfer', kind: 'any', options: [{ value: 'yes', short: 'Yes', name: 'Transfers' }] },
            major: { label: 'Major', kind: 'list', options: plain(majors) }
        };
        return EXTRAS.filter((e) => extras.includes(e)).map((e) => ({ ...all[e], of: e, on: moreFilter[e] ?? [], set: (on: string[]) => setMoreFilter((now) => ({ ...now, [e]: on })) }));
    }, [extras, facts, moreFilter]);
    /** Whether she fits the filters for what was picked under More stats. */
    const passesMore = (r: StatsRow) =>
        extraFilters.every(({ of, on }) => {
            if (on.length === 0) return true;
            const f = facts.get(r.g.id);
            const any = (stat: Stat, fits: (v: number) => boolean) => (event === 'all' ? r.values[stat] : [r.values[stat][event]]).some((v) => v != null && fits(v));
            switch (of) {
                case 'improving': return any('improving', (v) => on.includes(v > 0 ? 'up' : 'steady'));
                case 'teamRank': return any('teamRank', (v) => v <= Number(on[0]));
                case 'elite': return Boolean(f?.elite);
                case 'transfer': return transfersOf(r.g.id).length > 0;
                case 'home': return on.includes(f?.home ?? '');
                case 'major': return on.includes(f?.major ?? '');
            }
        });
    function pickExtra(extra: Extra) {
        const next = EXTRAS.filter((e) => (e === extra ? !extras.includes(e) : extras.includes(e)));
        setExtras(next);
        localStorage.setItem(EXTRAS_KEY, JSON.stringify(next));
        if (!next.includes(extra)) setMoreFilter((now) => ({ ...now, [extra]: [] }));
        if (isExtra(extra as Stat)) {
            // A new number shows right away: beside the first one where there's room, or in its place.
            const start: Stat[] = ['average', 'nqs', 'n99'];
            const at = phone || narrow ? 0 : 1;
            const shown = next.includes(extra) ? picks.map((s, i) => (i === at || i === 2 ? (extra as Stat) : s)) : picks.map((s, i) => (s === extra ? start[i] : s));
            setPicked(shown);
            localStorage.setItem(PICKS_KEY, JSON.stringify(shown));
            if (event === 'all' && shown[at] !== picks[at]) setSort({ stat: shown[at] === 'rank' ? 'average' : shown[at], event: 'all', dir: 'desc' });
        }
    }
    /** What was picked about her, in a line under her name. */
    const aboutHer = (g: Gymnast): ReactNode => {
        const f = facts.get(g.id);
        const move = extras.includes('transfer') ? transfersOf(g.id)[0] : undefined;
        const says: [Fact, ReactNode][] = [
            ['elite', f?.elite && 'Elite'],
            ['home', f?.home && (phone || narrow ? (STATE_CODES[f.home] ?? f.home) : f.home)],
            ['transfer', move && <>From <SchoolLogo team={move.school} size={16} /></>],
            ['major', f?.major]
        ];
        const shown = says.filter(([fact, what]) => what && extras.includes(fact));
        return shown.length > 0 && shown.map(([fact, what]) => <span key={fact} className={`st-about__${fact}`}>{what}</span>);
    };

    const [filter, setFilter] = useState<PoolFilter>(DRAFT_ROOM_FILTER);
    const [searchText, setSearchText] = useState('');
    // Typing stays smooth: the box updates first and the table catches up.
    const search = useDeferredValue(searchText);
    // Picking a column while searching sorts the results by it, until the search changes.
    const [sortedSearch, setSortedSearch] = useState<string | null>(null);
    const bestMatchFirst = Boolean(search.trim()) && sortedSearch !== search;

    // Gymnasts already drafted somewhere else, pasted in by the person looking.
    const [taken, setTaken] = useState(loadTaken);
    const [takenOpen, setTakenOpen] = useState(false);
    const all = useMemo(() => (taken.size > 0 ? everyone.filter((g) => !taken.has(g.id)) : everyone), [everyone, taken]);
    const takenCount = everyone.length - all.length;
    function changeTaken(next: Set<number>, message: string) {
        const before = taken;
        const set = (ids: Set<number>) => {
            setTaken(ids);
            saveTaken(ids);
        };
        set(next);
        toast(message, 'info', { label: 'Undo', onClick: () => set(before) });
    }

    // With one event picked, only gymnasts who do it.
    const doesIt = (g: Gymnast) => {
        const r = rows.get(g.id)!;
        return passesMore(r) && (event === 'all' || r.values.average[event] != null || r.values.nqs[event] != null);
    };
    const { sorted, places } = useMemo(() => {
        const kept = all.filter((g) => passesPoolFilter(g, filter) && doesIt(g)).map((g) => rows.get(g.id)!);
        const inOrder = sortRows(kept, sort);
        // Places count from the best, also when the list runs the other way.
        const best = sort.dir === 'desc' ? inOrder : sortRows(kept, { ...sort, dir: 'desc' });
        return { sorted: inOrder, places: sort.stat === 'name' ? null : new Map(best.map((r, i) => [r.g.id, i + 1])) };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [all, rows, filter, event, sort, extraFilters]);
    const list = useMemo(() => {
        if (!search.trim()) return sorted;
        const matches = rankBySearch(sorted.map((r) => r.g), search);
        if (bestMatchFirst) return matches.map((g) => rows.get(g.id)!);
        const ids = new Set(matches.map((g) => g.id));
        return sorted.filter((r) => ids.has(r.g.id));
    }, [sorted, rows, search, bestMatchFirst]);

    // Gymnasts can be hidden for an injury, or because they're taken. Say so when a search is for one of them.
    const hiddenInjured = useMemo(
        () => (search.trim() ? rankBySearch(all.filter((g) => hiddenByInjury(g, filter) && doesIt(g)), search) : []),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [all, rows, filter, event, search, extraFilters]
    );
    const searchedTaken = useMemo(() => (search.trim() && taken.size > 0 ? rankBySearch(everyone.filter((g) => taken.has(g.id)), search).length : 0), [everyone, taken, search]);

    // Paint a screenful first, then fill in the rest of the page in the background.
    const [shown, setShown] = useState(PAGE_SIZE);
    useEffect(() => setShown(PAGE_SIZE), [list]);
    const wanted = Math.min(shown, list.length);
    const drawn = Math.max(useDeferredValue(wanted), Math.min(FIRST_ROWS, wanted));

    const [selected, setSelected] = useState<Gymnast | null>(null);
    const [sourcesOpen, setSourcesOpen] = useState(false);

    function sortBy(stat: StatsSort['stat'], at: StatsSort['event']) {
        const by = stat === 'rank' ? 'average' : stat;
        setSortedSearch(searchText);
        setSort((now) => {
            // Results in best-match order show no arrow, so the first tap sorts instead of reversing.
            if (now.stat === by && now.event === at && !bestMatchFirst) return { ...now, dir: now.dir === 'asc' ? 'desc' : 'asc' };
            return { stat: by, event: at, dir: by === 'name' ? 'asc' : 'desc' };
        });
    }
    function pickEvent(next: number | 'all') {
        setEvent(next);
        const first = next === 'all' ? picks[0] : 'average';
        setSort({ stat: first === 'rank' ? 'average' : first, event: next, dir: 'desc' });
    }
    function pickStat(i: number, stat: Stat) {
        const next = picks.map((s, j) => (j === i ? stat : s));
        setPicked(next);
        localStorage.setItem(PICKS_KEY, JSON.stringify(next));
        const by = stat === 'rank' ? 'average' : stat;
        // Picking the same one again turns the order around, like tapping a heading twice.
        setSort((now) => ({ stat: by, event, dir: stat === picks[i] && now.stat === by && now.event === event && now.dir === 'desc' ? 'asc' : 'desc' }));
    }

    /** Everyone in the list, in this order, with every score on every event. */
    async function download() {
        const cols = STATS.filter((s) => s.value !== 'training');
        const saved = await saveSpreadsheet(['gymnast stats', String(season)], [
            [...GYMNAST_HEADINGS, ...cols.flatMap((s) => [...EVENTS.map((e) => `${EVENT_SHORT[e]} ${s.label}`), `${lastColumn(s.value)} ${s.label}`]), 'Scores from'],
            ...list.map((r) => {
                const from = r.club ? `Level ${r.club.level} club, ${r.club.season}` : r.values.nqs.concat(r.values.average).some((v) => v != null) ? `College, ${season}` : null;
                return [...gymnastCells(r.g), ...cols.flatMap((s) => [...r.values[s.value], r.all[s.value]]), from];
            })
        ]);
        if (saved) toast(saved, 'success');
    }

    if (loading) {
        return (
            <div className="full-page-loader">
                <LoadingIndicator />
            </div>
        );
    }

    const isOn = (stat: Stat, at: StatsSort['event'], i = 0) => {
        if (bestMatchFirst || sort.event !== at) return false;
        // Rank and average are the same order, so only the first of the two shows the arrow.
        const same = (s: Stat) => s === sort.stat || (s === 'rank' && sort.stat === 'average');
        return same(stat) && columns.findIndex(same) === i;
    };
    const dropdown = (options: DropdownOption<Stat>[], i: number) => (
        <Dropdown
            options={options}
            value={picks[i]}
            onChange={(s: Stat) => pickStat(i, s)}
        />
    );
    const choices = STATS.filter((s) => (s.value !== 'training' || hasTraining) && (!isExtra(s.value) || extras.includes(s.value)));
    const trainingShows = columns.includes('training') && (event === 'all' || phone);
    const extra = statOf(picks[2]);
    const extraOn = event !== 'all' && isOn(picks[2], event, columns.length - 1);
    const filtered = event !== 'all' || extraFilters.some((f) => f.on.length > 0) || [filter.schools, filter.divisions, filter.conferences, filter.classYears].some((f) => f.length > 0);

    return (
        <main className="page page--wide gt-page st-page">
            <div className="gt-top">
                <Link to={pageBeforeStats()} className="gt-back" aria-label="Back" title="Back"><ChevronLeftIcon size={20} /></Link>
                <div className="gt-top__title">
                    <h1 className="page-title">Gymnast stats</h1>
                </div>
                <button type="button" className="st-info" aria-label="Where the data comes from" title="Where the data comes from" onClick={() => setSourcesOpen(true)}><InfoIcon size={20} /></button>
                <DotsMenu
                    label="More options"
                    items={[
                        { icon: <LineupIcon name="hide" size={20} />, label: 'Hide taken gymnasts', onSelect: () => setTakenOpen(true) },
                        { icon: <DownloadSimpleIcon size={20} />, label: 'Download as a spreadsheet', disabled: list.length === 0, onSelect: download }
                    ]}
                />
            </div>

            <div className="gt-bar">
                <div className="gt-search">
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                        <circle cx="7" cy="7" r="5" stroke="currentColor" strokeWidth="1.6" />
                        <line x1="11" y1="11" x2="15" y2="15" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    </svg>
                    <input
                        type="search"
                        className="gt-search__input"
                        placeholder={tiny || (narrow && !phone) ? 'Search' : 'Search gymnasts or schools'}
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
                        value={event === 'all' ? 'all' : EVENTS[event]}
                        onChange={(e: 'all' | Event) => pickEvent(e === 'all' ? 'all' : EVENTS.indexOf(e))}
                        options={[{ value: 'all' as 'all' | Event, label: 'All' }, ...EVENTS.map((e) => ({ value: e, label: EVENT_SHORT[e] }))]}
                    />
                    <InjuredButton value={filter} onChange={setFilter} />
                    <PoolFilters
                        injuredButton
                        fullScreen
                        extras={extraFilters}
                        more={{ label: 'More stats', onOpen: () => setMoreOpen(true) }}
                        gymnasts={all}
                        value={filter}
                        start={DRAFT_ROOM_FILTER}
                        onChange={setFilter}
                        total={list.length}
                        season={{ value: season, options: [{ year: LAST_SEASON }, { year: LAST_SEASON + 1, soon: !started }], onChange: setWantedSeason }}
                    />
                </div>

                <div className={`results-row${phone && event === 'all' ? ' st-row' : ''}`}>
                    <div className="results-count">
                        <span>{list.length === 0 ? search.trim() && !filtered ? 'No matches. Try a different name.' : 'No matches. Try a different name or clear the filters.' : `${list.length.toLocaleString()} gymnast${list.length === 1 ? '' : 's'}`}</span>
                        {takenCount > 0 && (
                            <button type="button" className="dl-link gt-taken" onClick={() => setTakenOpen(true)}>
                                {takenCount} taken {takenCount === 1 ? 'gymnast' : 'gymnasts'} hidden
                            </button>
                        )}
                    </div>
                    {phone && event === 'all' && <span className="st-pick" role="group" aria-label="Stat">{dropdown(choices, 0)}</span>}
                    <button type="button" className="pf__button st-more" onClick={() => setMoreOpen(true)}>
                        <LineupIcon name="more" size={16} /> More stats
                    </button>
                </div>
            </div>

            {trainingShows && <p className="st-note">{event === 'all' && !narrow && !phone ? 'Spotted training: latest' : event === 'all' ? 'Latest' : 'Spotted: latest'} month seen. A dash means not spotted yet.</p>}

            {event === 'all' && columns.includes('meets') && <p className="st-note">Any is the share of her team’s meets she was in.</p>}

            {columns.some(isExtra) && (
                <p className="st-note">
                    {columns.includes('improving') && `Improving is how much her average went up from the first half of her ${season} meets to the second. ${phone && event === 'all' ? '= means steady. ' : ''}`}
                    {columns.includes('teamRank') && `School rank is by ${season} average on her ${season + 1} roster, from 3 scores up. Six compete in each lineup, so #1 to #6 are green. Freshmen aren’t ranked yet.`}
                </p>
            )}

            <InjuredMatches matches={hiddenInjured} value={filter} onChange={setFilter} className="gt-injured-note" />

            {searchedTaken > 0 && (
                <p className="gt-injured-note">
                    {searchedTaken === 1 ? '1 gymnast you marked taken matches too.' : `${searchedTaken} gymnasts you marked taken match too.`}{' '}
                    <button type="button" className="dl-link" onClick={() => setTakenOpen(true)}>
                        See your taken list
                    </button>
                </p>
            )}

            {error && <div className="form-error" data-load-failed>{error}</div>}

            {list.length > 0 && <table className={`st-table st-table--${event === 'all' ? 'all' : 'one'}${columns[0] === 'improving' ? ' st-table--count' : ''}`}>
                <thead>
                    {!phone && event === 'all' && (
                        <tr className="st-blocks">
                            <td colSpan={3} />
                            {columns.map((_, i) => (
                                <th key={i} colSpan={5} scope="colgroup" className="st-first">
                                    <span className="st-pick" role="group" aria-label={i === 0 ? 'First stat' : 'Second stat'}>{dropdown(choices, i)}</span>
                                </th>
                            ))}
                        </tr>
                    )}
                    <tr>
                        <th scope="col" className="st-place"><span className="sr-only">Place</span></th>
                        <SortHeading className="st-who" on={sort.stat === 'name' && !bestMatchFirst} dir={sort.dir} onClick={() => sortBy('name', 'all')}>Gymnast</SortHeading>
                        {!phone && <th scope="col" className="st-class">Class</th>}
                        {event === 'all'
                            ? columns.flatMap((s, i) => [
                                  ...EVENTS.map((e, at) => (
                                      <SortHeading key={`${i}${e}`} className={at === 0 ? 'st-first' : undefined} on={isOn(s, at, i)} dir={sort.dir} onClick={() => sortBy(s, at)}>
                                          <span aria-hidden="true">{EVENT_SHORT[e]}</span>
                                          <span className="sr-only">{EVENT_NAMES[e]}</span>
                                      </SortHeading>
                                  )),
                                  <SortHeading key={`${i}all`} on={isOn(s, 'all', i)} dir={sort.dir} onClick={() => sortBy(s, 'all')}>{lastColumn(s)}</SortHeading>
                              ])
                            : columns.map((s, i) =>
                                  phone && i === columns.length - 1 ? (
                                      <th key="extra" scope="col" className="st-pick st-pick--col" aria-sort={extraOn ? (sort.dir === 'desc' ? 'descending' : 'ascending') : undefined} style={{ '--short': JSON.stringify(extra.short ?? extra.col.split(/\s/)[0]).replace('\\n', '\\a ') } as CSSProperties}>
                                          {extraOn && <i className="st-arrow" aria-hidden="true">{sort.dir === 'desc' ? '▼' : '▲'}</i>}
                                          {dropdown(choices.filter((x) => !['average', 'nqs', 'high', 'rank'].includes(x.value)), 2)}
                                      </th>
                                  ) : (
                                      <SortHeading key={s} className={!phone && NARROW.includes(s) ? 'st-narrow' : undefined} on={isOn(s, event, i)} dir={sort.dir} onClick={() => sortBy(s, event)}>{phone && s === 'average' ? 'Avg' : statOf(s).col}</SortHeading>
                                  )
                              )}
                        {event !== 'all' && !phone && <th scope="col" className="st-trend">Trend</th>}
                    </tr>
                </thead>
                <tbody>
                    {list.slice(0, drawn).map((r) => (
                        <Row key={r.g.id} row={r} place={places?.get(r.g.id) ?? null} event={event} stats={columns} sort={sort} phone={phone} about={extras.length > 0 && aboutHer(r.g)} onOpen={setSelected} />
                    ))}
                </tbody>
            </table>}
            {list.length > shown && (
                <div className="gt-more">
                    <button type="button" className="gds-button gds-button--secondary" onClick={() => setShown((n) => n + PAGE_SIZE)}>
                        Show {Math.min(PAGE_SIZE, list.length - shown)} more
                    </button>
                    <span>{shown} of {list.length}</span>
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

            {moreOpen && <MoreStatsDialog on={extras} season={season} phone={phone} onPick={pickExtra} onClose={() => setMoreOpen(false)} />}

            <Dialog open={sourcesOpen} title="Where the data comes from" onClose={() => setSourcesOpen(false)}>
                <dl className="st-sources">
                    {SOURCES.filter((s) => !s.only || hasTraining).map(({ what, who }) => (
                        <div key={what}>
                            <dt>{what}</dt>
                            <dd>{who}</dd>
                        </div>
                    ))}
                </dl>
                <Link className="st-sources__all" to="/credits">See everyone on the Credits page</Link>
            </Dialog>

            {selected && <GymnastSheet gymnast={selected} season={thisSeason} onClose={() => setSelected(null)} />}
        </main>
    );
}
