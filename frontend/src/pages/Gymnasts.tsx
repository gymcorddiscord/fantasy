import { memo, useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeftIcon, ClipboardTextIcon, CloseIcon, DownloadSimpleIcon, Dropdown, InfoIcon, InjuryIcon, LoadingIndicator, SegmentedToggle, type DropdownOption } from 'gymcord-design-system';
import { Dialog } from '../components/Dialog';
import { DotsMenu } from '../components/DotsMenu';
import { ChangeView } from '../components/ChangeView';
import { GymnastListDialog, type ListUse } from '../components/GymnastListDialog';
import { GymnastSheet } from '../components/GymnastSheet';
import { LineupIcon } from '../components/LineupIcons';
import { CLASSES, DRAFT_ROOM_FILTER, hiddenByInjury, InjuredButton, InjuredMatches, NO_POOL_FILTER, passesPoolFilter, PoolFilters, type ExtraFilter, type PoolFilter } from '../components/PoolFilters';
import { SCORE_CHOICES } from '../components/scoreChoices';
import { SchoolLogo } from '../components/SchoolLogo';
import { useToast } from '../components/Toast';
import { api, refreshGymnastPool, type Gymnast } from '../lib/api';
import { useClubHighs } from '../lib/clubHighs';
import { useClubSeasons } from '../lib/clubSeason';
import { loadAllFacts, type PageFacts } from '../lib/gymnastFacts';
import { injuryLabel } from '../lib/injury';
import { pageBeforeStats } from '../lib/lastPage';
import { EVENTS, EVENT_SHORT, fmtScore, isTopScore, type Event } from '../lib/lineups';
import { useLoad } from '../lib/refresh';
import { rankBySearch } from '../lib/search';
import { useSeason } from '../lib/SeasonContext';
import { BEST_OF, buildRows, isCount, isPercent, isPlace, isTotal, LAST_SEASON, loadSeason, refreshSeasons, seasonHasScores, sortRows, type SeasonStats, type Stat, type StatsRow, type StatsSort } from '../lib/seasonStats';
import { GYMNAST_HEADINGS, gymnastCells, saveSpreadsheet } from '../lib/spreadsheet';
import { loadViews, roomFor, saveViews, START_VIEWS, VIEW_ORDER, type Fact, type View } from '../lib/statsView';
import { loadTaken, saveTaken } from '../lib/takenList';
import { transfersOf } from '../lib/transfers';
import { MOBILE_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import { useStickyOffset } from '../lib/useStickyOffset';
import { useWindowWidth } from '../lib/useWindowWidth';
import '../styles/stats.css';

/** What becomes a filter once it's on the page. */
type Extra = 'improving' | 'teamRank' | Fact;

const icon = (value: string) => SCORE_CHOICES.find((c) => c.value === value)?.icon;

/** Every stat, in the order the menus list them. `col` is its heading when one event shows. */
const STATS: (DropdownOption<Stat> & { col: string; short?: string })[] = [
    { value: 'average', label: 'Average', col: 'Average', short: 'Avg', icon: icon('average') },
    { value: 'best', label: 'Best events', col: 'Best events', icon: <LineupIcon name="sum" /> },
    { value: 'nqs', label: 'NQS', col: 'NQS', icon: icon('nqs') },
    { value: 'median', label: 'Median', col: 'Median', icon: icon('median') },
    { value: 'mostRecent', label: 'Most recent', col: 'Most recent', short: 'Most\nrecent', icon: icon('mostRecent') },
    { value: 'last3', label: 'Last 3 meets', col: 'Last 3 meets', short: 'Last 3', icon: icon('rolling3') },
    { value: 'high', label: 'Season high', col: 'Season high', short: 'High', icon: icon('high') },
    { value: 'n99', label: '9.9+ scores', col: '9.9+', icon: <LineupIcon name="star" /> },
    { value: 'n995', label: '9.95+ scores', col: '9.95+', icon: <LineupIcon name="shootingStar" /> },
    { value: 'hit', label: 'Hit rate %', col: 'Hit rate\u00a0%', short: 'Hit\nrate', icon: <LineupIcon name="hit" /> },
    { value: 'rank', label: 'National rank', col: 'National rank', short: 'National\nrank', icon: <LineupIcon name="rank" /> },
    { value: 'meets', label: 'Meets competed %', col: 'Meets competed\u00a0%', short: 'Meets', icon: <LineupIcon name="competed" /> },
    { value: 'training', label: 'Spotted training', col: 'Spotted training', short: 'Seen', icon: <LineupIcon name="spotted" /> },
    { value: 'improving', label: 'Improving', col: 'Improving', icon: <LineupIcon name="improving" /> },
    { value: 'teamRank', label: 'Rank on team', col: 'Rank on team', short: 'Rank on\nteam', icon: <LineupIcon name="teamRank" /> }
];
const statOf = (s: Stat) => STATS.find((x) => x.value === s)!;
const EVENT_NAMES: Record<Event, string> = { vault: 'Vault', bars: 'Bars', beam: 'Beam', floor: 'Floor' };
/** Headings that wrap onto two lines, so their columns stay narrow. */
const NARROW: Stat[] = ['rank', 'high', 'mostRecent', 'last3', 'hit', 'meets', 'training', 'teamRank'];
const lastColumn = (s: Stat) => (isPercent(s) ? 'Overall' : s === 'improving' ? 'Events' : isTotal(s) || s === 'high' || s === 'median' || s === 'mostRecent' || s === 'last3' ? 'Total' : 'AA');

/** The columns a stat has when every event shows: the four events and a last one, or the three totals. */
const partsOf = (s: Stat): { at: number | 'all'; head: string; name: string }[] =>
    s === 'best'
        ? BEST_OF.map((n, at) => ({ at, head: `Best ${n}`, name: `Best ${n}` }))
        : [...EVENTS.map((e, at) => ({ at, head: EVENT_SHORT[e], name: EVENT_NAMES[e] })), { at: 'all', head: lastColumn(s), name: lastColumn(s) }];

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

/** What a stat means, where its name doesn't say. */
const MEANS: Partial<Record<Stat, string>> = {
    nqs: 'National Qualifying Score: her six best scores, at least three of them away, without the highest one, averaged.',
    best: 'Her three, two or one highest event averages added up. A dash means she has fewer events than that.',
    median: 'Her middle score. Half were higher and half were lower.',
    last3: 'The average of her 3 most recent scores on that event.',
    hit: 'The share of her scores on an event that were no more than 0.15 below her median there. A great score always counts. It shows how steady she is, not how high she scores. She needs 5 scores on an event. Overall counts all her events together.',
    meets: `The share of her team\u2019s meets she competed in. Overall counts a meet on any event.`,
    training: 'The latest month she was seen training. A dash means not spotted yet.',
    rank: `Her place among everyone, by ${LAST_SEASON} average.`,
    teamRank: `Her place on her school\u2019s ${LAST_SEASON + 1} roster by ${LAST_SEASON} average. She needs 3 scores on an event to be ranked there. Six compete on each event. Freshmen aren\u2019t ranked yet.`,
    improving: 'How much higher her average was in the second half of her meets than in the first.'
};

const STATE_CODES: Record<string, string> = Object.fromEntries(
    'Alabama AL,Alaska AK,Arizona AZ,Arkansas AR,California CA,Colorado CO,Connecticut CT,Delaware DE,District of Columbia DC,Florida FL,Georgia GA,Hawaii HI,Idaho ID,Illinois IL,Indiana IN,Iowa IA,Kansas KS,Kentucky KY,Louisiana LA,Maine ME,Maryland MD,Massachusetts MA,Michigan MI,Minnesota MN,Mississippi MS,Missouri MO,Montana MT,Nebraska NE,Nevada NV,New Hampshire NH,New Jersey NJ,New Mexico NM,New York NY,North Carolina NC,North Dakota ND,Ohio OH,Oklahoma OK,Oregon OR,Pennsylvania PA,Puerto Rico PR,Rhode Island RI,South Carolina SC,South Dakota SD,Tennessee TN,Texas TX,Utah UT,Vermont VT,Virginia VA,Washington WA,West Virginia WV,Wisconsin WI,Wyoming WY'
        .split(',')
        .map((s) => [s.slice(0, -3), s.slice(-2)])
);

/** "Chio, Blakely" finds both, to see them side by side. A comma can also be "Chio, Kailin", so that goes first. */
function find(gymnasts: Gymnast[], search: string): Gymnast[] {
    const whole = rankBySearch(gymnasts, search);
    const names = search.split(',').filter((n) => n.trim());
    return whole.length > 0 || names.length < 2 ? whole : [...new Set(names.flatMap((n) => rankBySearch(gymnasts, n)))];
}

/** Rows drawn at a time; drawing all 1,700+ froze phones. */
const PAGE_SIZE = 200;
/** Rows drawn before the first paint: enough to fill a screen. The rest of the page follows right after. */
const FIRST_ROWS = 30;

const EXTRAS: Extra[] = ['improving', 'teamRank', 'elite', 'home', 'transfer', 'major'];

/** The best numbers get a hint of green, by the number itself: a score from 9.9, every meet, a top 10 rank, a place in the lineup. */
function shade(row: StatsRow, stat: Stat, value: number | null, digits: number): string {
    if (value == null || row.club || stat === 'training') return '';
    // Two or three events added up aren't out of 10.
    if (stat === 'best' && value > 10) return '';
    if (isPercent(stat)) return value === 100 ? ' st-n--top' : '';
    // By the number on screen, so two 9.90s never look different.
    const seen = Number(fmtScore(value, digits));
    const top = stat === 'rank' ? value <= 10 : stat === 'teamRank' ? value <= 6 : stat === 'improving' ? Number(value.toFixed(2)) >= 0.1 : isCount(stat) ? value >= 10 : isTopScore(seen, stat === 'high');
    return top ? ' st-n--top' : '';
}

function show(value: number | null, stat: Stat, digits: number, percent: boolean): string {
    if (value == null) return '—';
    if (stat === 'training') return MONTHS[value];
    if (isPlace(stat)) return `#${value}`;
    if (stat === 'improving') return value ? `+${digits === 2 ? value.toFixed(2).slice(1) : value.toFixed(2)}` : digits === 2 ? '=' : 'Steady';
    if (isPercent(stat)) return percent ? `${value}%` : String(value);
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

const Caret = ({ up }: { up: boolean }) => (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={up ? 'M2.5 7.5 6 4l3.5 3.5' : 'M2.5 4.5 6 8l3.5-3.5'} />
    </svg>
);

function SortHeading({ on, dir, onClick, className, title, children }: { title?: string; on: boolean; dir: StatsSort['dir']; onClick: () => void; className?: string; children: ReactNode }) {
    return (
        <th scope="col" className={className} title={title} aria-sort={on ? (dir === 'desc' ? 'descending' : 'ascending') : undefined}>
            <button type="button" className={`st-th${on ? ' st-th--on' : ''}`} onClick={onClick}>
                {on && <i className="st-arrow" aria-hidden="true">{dir === 'desc' ? '▼' : '▲'}</i>}
                {children}
            </button>
        </th>
    );
}

/** The pasted list to see only. It lasts while the site is open, also after a look at another page, and isn't saved anywhere. */
let lastOnly: ReadonlySet<number> = new Set();

/** One table row. Memoized so opening a menu or a gymnast doesn't redraw hundreds of rows. */
const Row = memo(function Row({ row, place, event, stats, sort, phone, showClass, showTrend, about, onOpen }: { showClass: boolean; showTrend: boolean; row: StatsRow; about: ReactNode; place: number | null; event: number | 'all'; stats: Stat[]; sort: StatsSort; phone: boolean; onOpen: (g: Gymnast) => void }) {
    const { g, club } = row;
    const digits = phone && event === 'all' ? 2 : 3;
    const cell = (stat: Stat, at: number | 'all', key: string, className?: string) => {
        const value = at === 'all' ? row.all[stat] : row.values[stat][at];
        const sorted = (sort.stat === stat || (stat === 'rank' && sort.stat === 'average' && !stats.includes('average'))) && sort.event === at;
        // An all-around score is out of 40, so only its rank gets a color.
        const green = at === 'all' && !isPlace(stat) && !isPercent(stat) ? '' : shade(row, stat, value, digits);
        const seenOn = isTotal(stat) && !isCount(stat) && !isPercent(stat) && at === 'all';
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
            {!phone && showClass && <td className="st-class">{classOf(g)}</td>}
            {event === 'all'
                ? stats.flatMap((stat, i) => partsOf(stat).map(({ at }) => cell(stat, at, `${i}${at}`, at === 0 ? 'st-first' : undefined)))
                : stats.map((stat) => cell(stat, event, stat))}
            {event !== 'all' && !phone && showTrend && <td className="st-trend">{(row.scores[event]?.length ?? 0) > 1 && <Trend scores={row.scores[event]!} by={row.values.improving[event]} />}</td>}
        </tr>
    );
});

export function Gymnasts() {
    const phone = useMediaQuery(MOBILE_QUERY);
    const width = useWindowWidth();
    useStickyOffset();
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

    // What the table shows, ticked under Change view.
    const [views, setViews] = useState(loadViews);
    const screen = phone ? 'phone' : 'computer';
    const view = views[screen];
    const [viewOpen, setViewOpen] = useState(false);
    const viewButton = useRef<HTMLButtonElement>(null);
    const [event, setEvent] = useState<number | 'all'>('all');
    const room = roomFor(width, event, view);
    const columnsOf = (v: View, at: number | 'all') => {
        const on = VIEW_ORDER.filter((s) => v[at === 'all' ? 'all' : 'one'].includes(s) && (s !== 'training' || hasTraining));
        return (on.length > 0 ? on : (['average'] as Stat[])).slice(0, roomFor(width, at, v));
    };
    const columns = useMemo(
        () => columnsOf(view, event),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [view, event, room, hasTraining]
    );
    /** Rank and average are the same order. */
    const orderOf = (stat: Stat) => (stat === 'rank' ? 'average' : stat);
    /** Best first by a stat's last column, or by the best three events. */
    const bestFirst = (stat: Stat, at: number | 'all'): StatsSort => ({ stat: orderOf(stat), event: stat === 'best' ? 0 : at, dir: 'desc' });
    const [sort, setSort] = useState<StatsSort>(() => bestFirst(columns[0], 'all'));
    // The list is always in the order of a column on screen, so its arrow says why.
    useEffect(() => {
        if (sort.stat !== 'name' && !columns.some((s) => orderOf(s) === sort.stat)) setSort(bestFirst(columns[0], event));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [columns]);
    // Each of these on the page can be filtered by.
    const extras = useMemo((): Extra[] => EXTRAS.filter((e) => (e === 'improving' || e === 'teamRank' ? columns.includes(e) : view.about.includes(e))), [columns, view]);
    function changeView(next: View) {
        const all = { ...views, [screen]: next };
        setViews(all);
        saveViews(all);
        // What leaves the page takes its filter along.
        const stays = (e: Extra) => (e === 'improving' || e === 'teamRank' ? next.all.includes(e) || next.one.includes(e) : next.about.includes(e));
        setMoreFilter((now) => Object.fromEntries(Object.entries(now).filter(([e]) => stays(e as Extra))));
    }
    /** Puts back what this screen shows at first, on every tab, and its order. The search stays, and so do the filters, except for what leaves the page. */
    function resetView() {
        const before = { views, sort, moreFilter };
        const start = START_VIEWS[screen];
        changeView(start);
        setSort(bestFirst(columnsOf(start, event)[0], event));
        toast('Back to the default view', 'info', { label: 'Undo', onClick: () => {
            setViews(before.views);
            saveViews(before.views);
            setSort(before.sort);
            setMoreFilter(before.moreFilter);
        } });
    }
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
            teamRank: { label: 'Rank on team', kind: 'one', options: ['3', '6'].map((v) => ({ value: v, short: `Top ${v}`, name: `Top ${v} on her team` })) },
            elite: { label: 'Elite', kind: 'any', options: [{ value: 'yes', short: 'Yes', name: 'Elite' }] },
            home: { label: 'Home state or country', kind: 'list', options: plain([...homes(false), ...homes(true)]) },
            transfer: { label: 'Transfer', kind: 'any', options: [{ value: 'yes', short: 'Yes', name: 'Transfers' }] },
            major: { label: 'Major', kind: 'list', options: plain(majors) }
        };
        return EXTRAS.filter((e) => extras.includes(e)).map((e) => ({ ...all[e], of: e, on: moreFilter[e] ?? [], set: (on: string[]) => setMoreFilter((now) => ({ ...now, [e]: on })) }));
    }, [extras, facts, moreFilter]);
    /** Whether she fits the filters for what's on the page. */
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

    // A pasted list of the only gymnasts to see. Nobody on it is hidden for an injury at first: they were asked for by name.
    const [only, setOnly] = useState(lastOnly);
    const startFilter = only.size > 0 ? NO_POOL_FILTER : DRAFT_ROOM_FILTER;
    const [filter, setFilter] = useState<PoolFilter>(startFilter);
    const [searchText, setSearchText] = useState('');
    // Typing stays smooth: the box updates first and the table catches up.
    const search = useDeferredValue(searchText);
    // Picking a column while searching sorts the results by it, until the search changes.
    const [sortedSearch, setSortedSearch] = useState<string | null>(null);
    const bestMatchFirst = Boolean(search.trim()) && sortedSearch !== search;

    // Gymnasts already drafted somewhere else, pasted in by the person looking.
    const [taken, setTaken] = useState(loadTaken);
    const [listOpen, setListOpen] = useState<ListUse | null>(null);
    const listed = useMemo(() => (only.size > 0 ? everyone.filter((g) => only.has(g.id)) : everyone), [everyone, only]);
    const all = useMemo(() => (taken.size > 0 ? listed.filter((g) => !taken.has(g.id)) : listed), [listed, taken]);
    const takenCount = listed.length - all.length;
    function changeOnly(ids: ReadonlySet<number>, message?: string) {
        const before = { only, filter, moreFilter, searchText };
        const set = (now: typeof before) => {
            lastOnly = now.only;
            setOnly(now.only);
            setFilter(now.filter);
            setMoreFilter(now.moreFilter);
            setSearchText(now.searchText);
        };
        // A new list starts without filters, and so does everyone after it, so nobody seems to be missing.
        const starts = only.size === 0 || ids.size === 0;
        set(starts ? { only: ids, filter: ids.size > 0 ? NO_POOL_FILTER : DRAFT_ROOM_FILTER, moreFilter: {}, searchText: '' } : { ...before, only: ids });
        if (message) toast(message, 'info', { label: 'Undo', onClick: () => set(before) });
    }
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
        const matches = find(sorted.map((r) => r.g), search);
        if (bestMatchFirst) return matches.map((g) => rows.get(g.id)!);
        const ids = new Set(matches.map((g) => g.id));
        return sorted.filter((r) => ids.has(r.g.id));
    }, [sorted, rows, search, bestMatchFirst]);

    // Gymnasts can be hidden for an injury, or because they're taken. Say so when a search is for one of them.
    const hiddenInjured = useMemo(
        () => (search.trim() ? find(all.filter((g) => hiddenByInjury(g, filter) && doesIt(g)), search) : []),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [all, rows, filter, event, search, extraFilters]
    );
    const searchedTaken = useMemo(() => (search.trim() && taken.size > 0 ? find(everyone.filter((g) => taken.has(g.id)), search).length : 0), [everyone, taken, search]);

    const injuredCount = useMemo(() => all.filter((g) => hiddenByInjury(g, filter) && doesIt(g)).length, [all, rows, filter, event, extraFilters]); // eslint-disable-line react-hooks/exhaustive-deps
    const injuriesHidden = filter.hiddenInjuries.length > 1 ? 'Injured hidden' : filter.hiddenInjuries[0] === 'long_term' ? 'Long term injured hidden' : 'Short term injured hidden';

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
        setSort(bestFirst(columnsOf(view, next)[0], next));
    }
    /** Phones show one stat for every event, picked in the menu above the table. */
    function pickStat(stat: Stat) {
        // Picking the same one again turns the order around, like tapping a heading twice.
        const next = bestFirst(stat, event);
        setSort((now) => ({ ...next, dir: stat === columns[0] && now.stat === next.stat && now.event === next.event && now.dir === 'desc' ? 'asc' : 'desc' }));
        changeView({ ...view, all: [stat] });
    }

    /** Everyone in the list, in this order, with every score on every event. */
    async function download() {
        const cols = STATS.filter((s) => s.value !== 'training');
        const saved = await saveSpreadsheet(['gymnast stats', String(season)], [
            [...GYMNAST_HEADINGS, ...cols.flatMap((s) => partsOf(s.value).map((p) => (s.value === 'best' ? p.head : `${p.head} ${s.label}`))), 'Scores from'],
            ...list.map((r) => {
                const from = r.club ? `Level ${r.club.level} club, ${r.club.season}` : r.values.nqs.concat(r.values.average).some((v) => v != null) ? `College, ${season}` : null;
                return [...gymnastCells(r.g), ...cols.flatMap((s) => partsOf(s.value).map(({ at }) => (at === 'all' ? r.all[s.value] : r.values[s.value][at]))), from];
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
    const trainingShows = columns.includes('training') && (event === 'all' || phone);
    const filtered = event !== 'all' || extraFilters.some((f) => f.on.length > 0) || [filter.schools, filter.divisions, filter.conferences, filter.classYears].some((f) => f.length > 0);

    return (
        <main className="page page--wide gt-page st-page">
            <div className="gt-top">
                <Link to={pageBeforeStats()} className="gt-back" aria-label="Back" title="Back"><ChevronLeftIcon size={20} /></Link>
                <div className="gt-top__title">
                    <h1 className="page-title">Gymnast stats</h1>
                </div>
                <button type="button" className="st-info" aria-label="About these stats" title="About these stats" onClick={() => setSourcesOpen(true)}><InfoIcon size={20} /></button>
                <DotsMenu
                    label="More options"
                    items={[
                        { icon: <ClipboardTextIcon size={20} />, label: 'Paste a list', onSelect: () => setListOpen('only') },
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
                        placeholder={tiny || (width < 1300 && !phone) ? 'Search' : 'Search gymnasts or schools'}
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
                    <InjuredButton value={filter} onChange={setFilter} label={phone || narrow ? undefined : filter.hiddenInjuries.length === 0 ? 'Injured shown' : injuriesHidden} />
                    <PoolFilters
                        injuredButton
                        extras={extraFilters}
                        word="Filters"
                        gymnasts={all}
                        value={filter}
                        start={startFilter}
                        onChange={setFilter}
                        total={list.length}
                        season={{ value: season, options: [{ year: LAST_SEASON }, { year: LAST_SEASON + 1, soon: !started }], onChange: setWantedSeason }}
                    />
                </div>

                <div className={`results-row${phone && event === 'all' ? ' st-row' : ''}`}>
                    <div className="results-count">
                        <span>{list.length === 0 ? (search.trim() && !filtered ? `No matches${only.size > 0 ? ' on your list' : ''}. Try a different name.` : 'No matches. Try a different name or clear the filters.') : only.size > 0 ? '' : `${list.length.toLocaleString()} gymnast${list.length === 1 ? '' : 's'}`}</span>
                        {phone && filter.hiddenInjuries.length > 0 && !search.trim() && injuredCount > 0 && <span>{injuredCount} injured hidden</span>}
                        {takenCount > 0 && (
                            <button type="button" className="dl-link gt-taken" onClick={() => setListOpen('hide')}>
                                {takenCount} taken {takenCount === 1 ? 'gymnast' : 'gymnasts'} hidden
                            </button>
                        )}
                    </div>
                    {phone && event === 'all' && <span className="st-pick" role="group" aria-label="Stat"><Dropdown options={STATS.filter((s) => s.value !== 'training' || hasTraining)} value={columns[0]} onChange={pickStat} /></span>}
                    <button type="button" className={`pf__button st-more${viewOpen && !phone ? ' pf__button--on' : ''}`} ref={viewButton} aria-expanded={viewOpen} aria-controls={viewOpen && !phone ? 'change-view' : undefined} onClick={() => setViewOpen(!viewOpen)}>
                        <LineupIcon name="view" size={18} /> Change view
                        {!phone && <Caret up={viewOpen} />}
                    </button>
                </div>
            </div>

            {viewOpen && <ChangeView view={view} shown={columns} event={event} room={room} phone={phone} training={hasTraining} onChange={changeView} onReset={resetView} onExplain={() => setSourcesOpen(true)} onClose={() => {
                // On phones both are pop-ups, and Escape reaches both: only the one on top closes.
                if (sourcesOpen) return;
                // The menu goes away, so the keyboard goes back to its button.
                if (document.activeElement?.closest('.cv')) viewButton.current?.focus();
                setViewOpen(false);
            }} />}

            {trainingShows && <p className="st-note">{phone ? 'Latest' : 'Spotted training: latest'} month seen. A dash means not spotted yet.</p>}

            {only.size > 0 && (
                <p className="gt-injured-note st-only">
                    {list.length > 0 && <span>{list.length < listed.length ? `${list.length} of ${listed.length}` : list.length} on your list</span>}
                    <button type="button" className="dl-link" onClick={() => setListOpen('only')}>
                        Change
                    </button>
                    <button type="button" className="dl-link" onClick={() => changeOnly(new Set(), 'List cleared')}>
                        Clear list
                    </button>
                </p>
            )}

            <InjuredMatches matches={hiddenInjured} value={filter} onChange={setFilter} className="gt-injured-note" />

            {searchedTaken > 0 && (
                <p className="gt-injured-note">
                    {searchedTaken === 1 ? '1 gymnast you marked taken matches too.' : `${searchedTaken} gymnasts you marked taken match too.`}{' '}
                    <button type="button" className="dl-link" onClick={() => setListOpen('hide')}>
                        See your taken list
                    </button>
                </p>
            )}

            {error && <div className="form-error" data-load-failed>{error}</div>}

            {list.length > 0 && <table className={`st-table st-table--${event === 'all' ? `all${columns.length > 2 ? ' st-table--many' : ''}` : 'one'}${columns[0] === 'improving' ? ' st-table--count' : ''}${event === 'all' && columns[0] === 'best' ? ' st-table--best' : ''}`} style={phone ? ({ '--st-numbers': `${'var(--st-col) '.repeat((event === 'all' ? partsOf(columns[0]).length : columns.length) - 1)}var(--st-last)` } as CSSProperties) : undefined}>
                <thead>
                    {!phone && event === 'all' && (
                        <tr className="st-blocks">
                            <td colSpan={view.about.includes('class') ? 3 : 2} />
                            {columns.map((s, i) => (
                                <th key={i} colSpan={partsOf(s).length} scope="colgroup" className="st-first">
                                    <span className="st-blockname" title={MEANS[s]}>{statOf(s).label}</span>
                                </th>
                            ))}
                        </tr>
                    )}
                    <tr>
                        <th scope="col" className="st-place"><span className="sr-only">Place</span></th>
                        <SortHeading className="st-who" on={sort.stat === 'name' && !bestMatchFirst} dir={sort.dir} onClick={() => sortBy('name', 'all')}>Gymnast</SortHeading>
                        {!phone && view.about.includes('class') && <th scope="col" className="st-class">Class</th>}
                        {event === 'all'
                            ? columns.flatMap((s, i) =>
                                  partsOf(s).map(({ at, head, name }) => (
                                      <SortHeading key={`${i}${at}`} className={at === 0 ? 'st-first' : undefined} on={isOn(s, at, i)} dir={sort.dir} onClick={() => sortBy(s, at)}>
                                          {head === name && !(phone && isPercent(s)) ? head : <><span aria-hidden="true">{phone && at === 'all' && isPercent(s) ? 'All' : head}</span><span className="sr-only">{name}</span></>}
                                      </SortHeading>
                                  ))
                              )
                            : columns.map((s, i) => (
                                  <SortHeading key={s} className={!phone && NARROW.includes(s) ? 'st-narrow' : undefined} title={MEANS[s]} on={isOn(s, event, i)} dir={sort.dir} onClick={() => sortBy(s, event)}>
                                      {phone ? <><span aria-hidden="true">{statOf(s).short ?? statOf(s).col}</span><span className="sr-only">{statOf(s).label}</span></> : statOf(s).col}
                                  </SortHeading>
                              ))}
                        {event !== 'all' && !phone && view.trend && <th scope="col" className="st-trend">Trend</th>}
                    </tr>
                </thead>
                <tbody>
                    {list.slice(0, drawn).map((r) => (
                        <Row key={r.g.id} row={r} place={places?.get(r.g.id) ?? null} event={event} stats={columns} sort={sort} phone={phone} showClass={view.about.includes('class')} showTrend={view.trend} about={extras.length > 0 && aboutHer(r.g)} onOpen={setSelected} />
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

            {listOpen && (
                <GymnastListDialog
                    gymnasts={everyone}
                    lists={{ only, hide: taken }}
                    start={listOpen}
                    onAdd={(use, gs) => {
                        const ids = gs.map((g) => g.id);
                        if (use === 'only') changeOnly(new Set([...only, ...ids]), only.size > 0 ? `${gs.length} added to your list` : undefined);
                        else changeTaken(new Set([...taken, ...ids]), `${gs.length} taken ${gs.length === 1 ? 'gymnast' : 'gymnasts'} hidden`);
                        setListOpen(null);
                    }}
                    onTakeOff={(use, g) => {
                        const without = new Set([...(use === 'only' ? only : taken)].filter((id) => id !== g.id));
                        if (use === 'hide') changeTaken(without, `${g.firstName} ${g.lastName} is showing again`);
                        else changeOnly(without, without.size > 0 ? `${g.firstName} ${g.lastName} is off your list` : 'List cleared');
                    }}
                    onClear={(use) => {
                        if (use === 'only') changeOnly(new Set(), 'List cleared');
                        else changeTaken(new Set(), 'Everyone is showing again');
                        setListOpen(null);
                    }}
                    onClose={() => setListOpen(null)}
                />
            )}

            <Dialog open={sourcesOpen} title="About these stats" onClose={() => setSourcesOpen(false)}>
                <h3 className="st-sources__title">What they mean</h3>
                <dl className="st-sources">
                    {VIEW_ORDER.filter((s) => MEANS[s] && (s !== 'training' || hasTraining)).map((s) => (
                        <div key={s}>
                            <dt>{statOf(s).label}</dt>
                            <dd>{MEANS[s]}</dd>
                        </div>
                    ))}
                    <div>
                        <dt>AA and Total</dt>
                        <dd>Her four events added up. Season highs can be from different meets, so it isn’t her best all-around in one meet.</dd>
                    </div>
                    <div>
                        <dt>Green</dt>
                        <dd>A score of 9.9 or higher, a season high from 9.95, 10 or more 9.9+ or 9.95+ scores, every meet, a 100% hit rate, a top 10 national rank, a top 6 rank on her team, or an improvement of 0.10 or more.</dd>
                    </div>
                </dl>
                <h3 className="st-sources__title">Where they come from</h3>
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
