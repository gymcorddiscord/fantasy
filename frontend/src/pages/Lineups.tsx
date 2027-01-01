import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { injuryLabel } from '../lib/injury';
import { useStickyOffset } from '../lib/useStickyOffset';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import Sortable from 'sortablejs';
import {
    Button,
    Dropdown,
    LoadingIndicator,
    DotsSixIcon,
    CheckIcon,
    ChevronRightIcon,
    LockIcon,
    HomeIcon,
    AwayIcon,
    InjuryIcon,
    CopyIcon,
    GraduationCapIcon,
    ShareFatIcon
} from 'gymcord-design-system';
import { Dialog } from '../components/Dialog';
import { api, Gymnast, League, LeagueMembership } from '../lib/api';
import { placeholderCount } from '../lib/trades';
import { draftWhen, isPreDraft } from '../lib/predraft';
import { useAuth } from '../lib/AuthContext';
import { useLoad } from '../lib/refresh';
import { useSeason } from '../lib/SeasonContext';
import { loadSeasonMetrics, metricFor, SeasonMetrics } from '../lib/metrics';
import { useTurnedOn } from '../lib/motion';
import { formatCountdown, formatLock, isWeekLocked, lockAt, now, weekOneScored, weekScored, weekStatus, WeekStatus, meetDayLocal } from '../lib/season';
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
    fetchMeetSchedule,
    fetchScheduledTeamIds,
    fetchFilledEvents,
    fetchSelections,
    fetchScoresBetween,
    fetchScoresIn,
    fetchWeekScores,
    isScorePending,
    TREND_WEEKS,
    type ScoresIn,
    fmtScore,
    lineupWriteErrorMessage,
    ordinal,
    picksOn,
    replaceWeeks,
    setSelection,
    topPicks,
    weeksWithSelections,
    withEventPicks
} from '../lib/lineups';
import { DotsMenu } from '../components/DotsMenu';
import { GymnastOrder } from '../components/GymnastOrder';
import { SchoolLogo } from '../components/SchoolLogo';
import { GymnastSheet } from '../components/GymnastSheet';
import { ShareRosterButton } from '../components/ShareRosterButton';
import { ShareWeekButton } from '../components/ShareWeekButton';
import { WeekScoreCard } from '../components/WeekScoreCard';
import { fetchWeekScore, type WeekScore } from '../lib/playedWeek';
import { ShareRosterDialog } from '../components/ShareRosterDialog';
import { ProjectedTotal } from '../components/ProjectedTotal';
import { LineupIcon } from '../components/LineupIcons';
import { Sparkline } from '../components/Sparkline';
import { TeamBadge } from '../components/TeamBadge';
import { DraftedCard } from '../components/DraftedCard';
import { InjuryDraftInvite, InjuryDraftNotice } from '../components/InjuryDraftNotice';
import { fetchInjuryDraft, type InjuryDraftState } from '../lib/injuryDraft';
import { HostOnlyNotice } from '../components/HostOnlyNotice';
import { useToast } from '../components/Toast';
import { MOBILE_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import { useInactiveTeams } from '../lib/inactiveTeams';
import { hasRevealAhead } from '../lib/aliases';
import { markTipSeen, tipSeen } from '../lib/seenTips';
import { isLineupStat, isNumberStat, LINEUP_STATS, lineupStatLabel, MORE_LINEUP_STATS, type LineupStat, type NumberStat, type ScoreOption } from '../components/scoreChoices';
import { ScoreMenu } from '../components/ScoreMenu';
import { useClubHighs } from '../lib/clubHighs';
import { useLineupNumbers, writeNumber } from '../lib/lineupNumbers';
import { statMeaning } from '../lib/statMeanings';
import { freshmenOnly } from '../lib/draftPool';
import { projectTotal } from '../lib/projected';
import { fetchLockedRoster } from '../lib/bestPossible';
import '../styles/lineups.css';

/** 'event' is the phone's "best scores first", which follows whichever event tab is open. */
type SortKey = 'custom' | 'name' | 'school' | 'event' | Event;

interface RosterRow {
    gymnastId: number;
    gymnast: Gymnast;
}

interface GymnastStatus {
    meets: MeetScheduleEntry[];
    bye: boolean;
    double: boolean;
    /** Only for a single meet: two meets can be one of each. */
    location: MeetScheduleEntry['location'];
    known: boolean;
}

type ScoreStat = Exclude<LineupStat, NumberStat>;

/** Whether a gymnast competes an event. 'unknown': we have no events for her at all yet, like most freshmen before their first meet. */
type EventUse = 'yes' | 'no' | 'unknown';

interface ShownValue {
    value: number | null;
    fromLastSeason: boolean;
    /** How it's written, if it isn't a score out of 10. */
    text?: string;
    /** For screen readers, in place of `text`. */
    spoken?: string;
    /** Marks a high from Level 9. */
    levelNine?: boolean;
}

const MY_ORDER: ScoreOption<'myOrder'> = { value: 'myOrder', label: 'My order', icon: <DotsSixIcon size={18} className="lu-own-order" /> };
/** The ones whose name doesn't say what they are. The line under the list does. */
const EXPLAINED: Partial<Record<LineupStat, string>> = { nqs: 'nqs', club: 'club', rolling3: 'last3', hit: 'hit', meets: 'meets', teamRank: 'teamRank' };

const METRIC_KEY = 'gymcord-lineup-metric';
const TRENDS_KEY = 'gymcord-lineup-trends';

const ORDER_KEY = 'gymcord-lineup-order:';

function readMyOrder(membershipId?: string): boolean {
    try {
        return window.localStorage.getItem(ORDER_KEY + membershipId) === 'mine';
    } catch {
        return false;
    }
}

/** What this person last picked, or null if they never have. */
function readMetric(): LineupStat | null {
    try {
        const v = window.localStorage.getItem(METRIC_KEY);
        if (v && isLineupStat(v)) return v;
    } catch {
        // ignore
    }
    return null;
}

function readShowTrends(): boolean {
    try {
        return window.localStorage.getItem(TRENDS_KEY) === 'on';
    } catch {
        return false;
    }
}

/** First visit to your own lineup: both menus glow for a few seconds, or until opened. Only counts as seen once nothing covers them. */
function useFirstLookGlow(userId: string | undefined, onScreen: boolean) {
    const [glow, setGlow] = useState({ scores: false, options: false });
    useEffect(() => {
        if (!userId || !onScreen || tipSeen('lineup-menus')) return;
        const id = window.setInterval(() => {
            if (document.querySelector('.tour, .gds-dialog')) return;
            window.clearInterval(id);
            markTipSeen('lineup-menus');
            setGlow({ scores: true, options: true });
        }, 500);
        return () => window.clearInterval(id);
    }, [userId, onScreen]);
    const glowOver = (menu: keyof typeof glow) => setGlow((g) => (g[menu] ? { ...g, [menu]: false } : g));
    return { glow, glowOver };
}

/** Passed to the phone list while trend lines are off. */
const NO_TRENDS: Map<string, number[]> = new Map();

// ---------------------------------------------------------------------------

export function Lineups() {
    const { membershipId, week: weekParam } = useParams<{ membershipId: string; week?: string }>();
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const { user } = useAuth();
    const season = useSeason();
    const toast = useToast();
    const isMobile = useMediaQuery(MOBILE_QUERY);
    /** Small computer windows: the names share the row with four events, so the logo stands in for the school. */
    const narrow = useMediaQuery('(max-width: 1000px)');
    useStickyOffset();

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
    const [filledEvents, setFilledEvents] = useState<Event[]>([]);
    const [weekCountScore, setWeekCountScore] = useState<number | null>(null);
    // Which schools' scores have loaded this week, so a missing score isn't mistaken for not competing.
    const [scoresIn, setScoresIn] = useState<ScoresIn | null>(null);
    // Trend lines are off until someone turns them on, and this browser remembers it.
    const [showTrends, setShowTrends] = useState(readShowTrends);
    // Each gymnast's scores over the last few weeks, by cellKey, for the trend lines.
    const [recent, setRecent] = useState<Map<string, number[]>>(new Map());
    const [lastWeekResults, setLastWeekResults] = useState<WeekBreakdown | null>(null);
    const [lastWeekScore, setLastWeekScore] = useState<WeekScore | null>(null);
    const [injuryDraft, setInjuryDraft] = useState<InjuryDraftState | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const [pickedMetric, setMetricState] = useState<LineupStat | null>(readMetric);
    // Until someone picks, it's Average, then Most recent once Week 1's scores are in.
    const weekOneIn = weekOneScored(season.season) && Object.values(metrics.current).some((byEvent) => Object.values(byEvent).some((m) => m?.mostRecent != null));
    const metric: LineupStat = pickedMetric ?? (weekOneIn ? 'mostRecent' : 'average');
    const setMetric = (m: LineupStat) => {
        setMetricState(m);
        try {
            window.localStorage.setItem(METRIC_KEY, m);
        } catch {
            // ignore
        }
    };
    // Phones list best scores first until someone picks My order, and this browser remembers it for each team.
    const [pickedOrder, setPickedOrder] = useState<{ team?: string; mine: boolean }>({ team: membershipId, mine: readMyOrder(membershipId) });
    const myOrder = pickedOrder.team === membershipId ? pickedOrder.mine : readMyOrder(membershipId);
    const setMyOrder = (mine: boolean) => {
        setPickedOrder({ team: membershipId, mine });
        try {
            if (mine) window.localStorage.setItem(ORDER_KEY + membershipId, 'mine');
            else window.localStorage.removeItem(ORDER_KEY + membershipId);
        } catch {
            // ignore
        }
    };
    const [ordering, setOrdering] = useState(false);
    const [sortKey, setSortKey] = useState<SortKey>('custom');
    const [mobileEvent, setMobileEvent] = useState<Event>('vault');
    const [sheetGymnast, setSheetGymnast] = useState<Gymnast | null>(null);
    const [highlight, setHighlight] = useState<string | null>(null);

    const [confirm, setConfirm] = useState<null | 'clear' | 'import' | 'fill'>(null);
    const [fillConflicts, setFillConflicts] = useState<number[]>([]);
    // Last week's lineup, loaded before asking to copy it.
    const [importSource, setImportSource] = useState<SelectionMap>(new Map());
    const [sharing, setSharing] = useState(false);
    const [bulkBusy, setBulkBusy] = useState(false);
    const [savedAt, setSavedAt] = useState<Date | null>(null);
    const pending = useRef(0);
    /** Goes up with every change to the lineup or the roster's order. */
    const edits = useRef(0);
    // The lineup on screen, so an Undo tapped after moving to another week doesn't show there.
    const shownLineup = useRef('');
    shownLineup.current = `${viewing?.id}:${viewedWeek}`;
    const [saving, setSaving] = useState(false);

    const tbodyRef = useRef<HTMLTableSectionElement>(null);
    const rosterRef = useRef<RosterRow[]>([]);
    rosterRef.current = roster;

    const inactive = useInactiveTeams(membership);
    const isOwnTeam = Boolean(viewing && user && viewing.userId === user.id);
    const editable = isOwnTeam && !locked;
    const league = viewing?.league ?? membership?.league;
    const upCount = league?.upCount ?? 10;
    const placeholders = league ? placeholderCount(league, roster.length) : 0;
    // A locked week keeps the count it was scored with, even if the host changed it later.
    const countScore = (locked ? weekCountScore : null) ?? league?.countScore ?? 5;

    const { glow, glowOver } = useFirstLookGlow(user?.id, !loading && editable && roster.length > 0);

    // ---- load ----------------------------------------------------------------
    useLoad(async (run) => {
        if (!membershipId || !user) return;
        // A change made while this loads is newer than what comes back.
        const editsBefore = edits.current;
        const saving = pending.current > 0;
        if (!run.refresh) {
            setLoading(true);
            setError(null);
        }
        try {
            // Start on the roster right away; it's only used once the membership checks out.
            const wantedId = Number(viewTeamParam) || Number(membershipId);
            const wantedRoster = api.rosterForMember(wantedId);
            wantedRoster.catch(() => {});
            const m = await api.getMembershipById(Number(membershipId));
            if (run.stale) return;
            if (!m || m.userId !== user.id) {
                navigate('/home', { replace: true });
                return;
            }
            if (hasRevealAhead(m, tipSeen(`alias-reveal:${m.id}`))) return navigate(`/leagues/${m.id}/reveal`, { replace: true });
            setMembership(m);
            let target = m;
            if (viewTeamParam && Number(viewTeamParam) !== m.id) {
                const other = await api.getMembershipById(Number(viewTeamParam));
                if (other && other.leagueId === m.leagueId) target = other;
            }
            if (run.stale) return;
            setViewing(target);

            const todaysRoster = await (target.id === wantedId ? wantedRoster : api.rosterForMember(target.id));
            const { roster: rosterRows, countScore: lockedCount } = locked
                ? await fetchLockedRoster(target.id, { id: target.leagueId, countScore: target.league.countScore }, season.season, viewedWeek, todaysRoster)
                : { roster: todaysRoster, countScore: target.league.countScore };
            if (run.stale) return;
            const ids = rosterRows.map((r) => r.gymnastId);
            const prevWeek = viewedWeek - 1;
            const showPrev = prevWeek >= 1 && isWeekLocked(season.season, prevWeek) && !locked;
            // From Monday until the next lock. Loaded with the lineup, so nothing moves down under a finger later.
            const showScore = showPrev && target.id === m.id && viewedWeek === season.week && weekScored(season.season, prevWeek) && !tipSeen(`week-score:${m.id}-${prevWeek}`);
            const [metricsResult, scheduleResult, teamsWithSchedule, sel, weekScores, prevSel, recentScores, loadedScores, filled, prevScore, injured] = await Promise.all([
                loadSeasonMetrics(ids, season.season),
                fetchMeetSchedule(ids, season.season, viewedWeek),
                fetchScheduledTeamIds(season.season),
                fetchSelections(target.id, season.season, viewedWeek),
                locked ? fetchWeekScores(ids, season.season, viewedWeek) : Promise.resolve([]),
                showPrev ? fetchSelections(target.id, season.season, prevWeek) : Promise.resolve(new Map() as SelectionMap),
                locked ? Promise.resolve([]) : fetchScoresBetween(ids, season.season, Math.max(1, season.week - TREND_WEEKS), prevWeek),
                locked ? fetchScoresIn(rosterRows.map((r) => r.gymnast.team.id), season.season, viewedWeek) : Promise.resolve(null),
                locked && target.league.format !== 'solo' ? fetchFilledEvents(target.id, season.season, viewedWeek) : Promise.resolve([]),
                // An extra: without it the lineup still shows.
                showScore ? fetchWeekScore(m, season.season, prevWeek).catch(() => null) : null,
                target.id === m.id && !locked && (m.isPlaying || m.league.commissionerId === m.userId) ? fetchInjuryDraft(m.league).catch(() => null) : null
            ]);
            if (run.stale) return;
            const keepEdits = run.refresh && (saving || edits.current !== editsBefore);
            if (!keepEdits) setRoster(rosterRows);
            setWeekCountScore(locked ? lockedCount : null);
            setMetrics(metricsResult);
            setSchedule(scheduleResult);
            setScheduledTeams(teamsWithSchedule);
            if (!keepEdits) setSelections(sel);
            setScoresIn(loadedScores);
            setFilledEvents(filled);
            setLastWeekScore(prevScore);
            setInjuryDraft(injured);
            setResults(locked ? computeWeekBreakdown(ids, sel, weekScores, lockedCount) : null);
            const prevScores = recentScores.filter((s) => s.week === prevWeek);
            setLastWeekResults(showPrev ? computeWeekBreakdown(ids, prevSel, prevScores, target.league.countScore) : null);
            const byCell = new Map<string, number[]>();
            for (const s of recentScores) {
                const key = cellKey(s.gymnastId, s.event as Event);
                byCell.set(key, [...(byCell.get(key) ?? []), s.score]);
            }
            setRecent(byCell);
            setError(null);
        } catch (e) {
            if (run.refresh) throw e;
            if (!run.stale) setError("Couldn't load this lineup. Check your connection and refresh.");
        } finally {
            if (!run.stale) setLoading(false);
        }
    }, [membershipId, viewTeamParam, viewedWeek, locked, user?.id, season.season]);

    const notInYet = useCallback(
        (g: Gymnast, e: Event) => isScorePending(schedule[g.id] ?? [], g.team.id, e, scoresIn, now()),
        [schedule, scoresIn]
    );

    // ---- derived ---------------------------------------------------------------
    const counts = useMemo(() => {
        const c: Record<Event, number> = { vault: 0, bars: 0, beam: 0, floor: 0 };
        for (const events of selections.values()) for (const e of events) c[e]++;
        return c;
    }, [selections]);

    // Only a league of freshmen adds these up, until their first college scores.
    const freshmenLeague = freshmenOnly(league?.poolLimit ?? null);
    const clubHighs = useClubHighs(metric === 'club' || (freshmenLeague && editable));
    // Numbers like a hit rate load only once one is picked.
    const seasonStarted = useMemo(() => Object.values(metrics.current).some((byEvent) => EVENTS.some((e) => byEvent[e]?.average != null)), [metrics]);
    const numbers = useLineupNumbers(isNumberStat(metric) && !loading && !locked, season.season, seasonStarted, () => {
        setMetricState('average');
        toast("Those stats didn't load, so you're seeing averages. Check your connection and try again.", 'warning');
    });
    /**
     * What Select top and the projected total go by. A hit rate or a count can't be added up, and only freshmen
     * have a Level 10 high, so with those picked it's averages.
     */
    const byAverage = isNumberStat(metric) || (metric === 'club' && !freshmenLeague);
    const totalBy: ScoreStat = isNumberStat(metric) || byAverage ? 'average' : metric;

    const statOf = useCallback(
        (g: Gymnast, e: Event, stat: LineupStat): ShownValue => {
            if (stat === 'nqs') return { value: g.eventNqs[e], fromLastSeason: g.eventNqs[e] != null };
            if (stat === 'club') {
                const high = clubHighs.get(g.id);
                const value = high?.events[e] ?? null;
                return { value, fromLastSeason: false, levelNine: value != null && high!.level !== '10' };
            }
            if (isNumberStat(stat)) {
                if (!numbers) return { value: null, fromLastSeason: false, text: '\u2026', spoken: 'loading' };
                const { value, fromLastSeason } = numbers(g.id, e, stat);
                return { value, fromLastSeason, ...(value != null && writeNumber(stat, value)) };
            }
            return metricFor(metrics, g.id, e, stat);
        },
        [metrics, clubHighs, numbers]
    );
    const valueOf = useCallback((g: Gymnast, e: Event) => statOf(g, e, metric), [statOf, metric]);
    /** Highest goes first: by what's on screen, then by average. A Level 9 high comes after every Level 10 one, and no number after them all. */
    const orderOf = useCallback(
        (g: Gymnast, e: Event): number => {
            const { value, levelNine } = valueOf(g, e);
            const tie = (metricFor(metrics, g.id, e, 'average').value ?? 0) / 1000;
            if (value == null) return -400 + tie;
            return (metric === 'teamRank' ? -value : levelNine ? value - 200 : value) + (isNumberStat(metric) ? tie : 0);
        },
        [valueOf, metrics, metric]
    );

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

    // Injuries aren't listed here: the icon beside each name already shows them.
    const unlikelyToScore = useCallback((g: Gymnast) => g.injuryStatus !== 'healthy' || statusFor(g).bye, [statusFor]);

    // Nothing fills in a freshman's events, so a score this season counts as competing the event too.
    const eventsOf = useCallback(
        (g: Gymnast): Record<Event, EventUse> => {
            const does = (e: Event) => g.events[e] || metrics.current[g.id]?.[e]?.average != null;
            const known = EVENTS.some(does);
            const use = {} as Record<Event, EventUse>;
            for (const e of EVENTS) use[e] = does(e) ? 'yes' : known ? 'no' : 'unknown';
            return use;
        },
        [metrics]
    );

    const sortedRoster = useMemo(() => {
        if (sortKey === 'custom') return roster;
        const list = [...roster];
        if (sortKey === 'name') list.sort((a, b) => `${a.gymnast.lastName} ${a.gymnast.firstName}`.localeCompare(`${b.gymnast.lastName} ${b.gymnast.firstName}`));
        else if (sortKey === 'school') list.sort((a, b) => a.gymnast.team.shortName.localeCompare(b.gymnast.team.shortName));
        else {
            const key = sortKey === 'event' ? mobileEvent : sortKey;
            const score = (r: RosterRow) => {
                if (results) return results.cells.get(cellKey(r.gymnastId, key))?.score ?? -1;
                // Anyone who probably won't score this week goes below everyone who can.
                return orderOf(r.gymnast, key) - (unlikelyToScore(r.gymnast) ? 1000 : 0);
            };
            list.sort((a, b) => score(b) - score(a));
        }
        return list;
    }, [roster, sortKey, mobileEvent, orderOf, results, unlikelyToScore]);

    // Events with someone up who is injured or on a bye week, for the dot on the phone's event tabs.
    const flaggedEvents = useMemo(() => {
        const flagged = new Set<Event>();
        if (editable) for (const r of roster) if (unlikelyToScore(r.gymnast)) selections.get(r.gymnastId)?.forEach((e) => flagged.add(e));
        return flagged;
    }, [editable, roster, selections, unlikelyToScore]);

    // Which status icons this roster shows, so the key only explains those.
    const rosterStatus = useMemo(() => {
        const st = roster.map((r) => statusFor(r.gymnast));
        return {
            bye: st.some((s) => s.bye),
            double: st.some((s) => s.double),
            home: st.some((s) => s.location === 'home'),
            away: st.some((s) => s.location === 'away'),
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
                edits.current++;
                api.reorderRoster(viewing.leagueId, viewing.id, orderedIds)
                    .catch(() => toast("Couldn't save the new order.", 'warning'))
                    .finally(() => edits.current++);
            }
        });
        return () => sortable.destroy();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [dragEnabled, loading, viewing?.id]);

    async function saveOrder(ids: number[]) {
        if (!viewing) return;
        // Someone can be dropped, traded or added while the list is open, and saving a row for a gymnast who left would add her back.
        const now = await api.rosterForMember(viewing.id);
        const place = new Map(ids.map((id, i) => [id, i]));
        const next = [...now].sort((a, b) => (place.get(a.gymnastId) ?? ids.length) - (place.get(b.gymnastId) ?? ids.length));
        edits.current++;
        await api.reorderRoster(viewing.leagueId, viewing.id, next.map((r) => r.gymnastId)).finally(() => edits.current++);
        setRoster(next);
        // Computers may be sorted by a heading.
        setSortKey('custom');
        if (isMobile) setMyOrder(true);
        setOrdering(false);
        toast('Order saved', 'success');
    }

    // ---- writes ------------------------------------------------------------------
    function beginSave() {
        edits.current++;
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
        if (bulkBusy) return;
        const checked = !(selections.get(g.id)?.has(event) ?? false);
        if (checked && counts[event] >= upCount) {
            toast(`${EVENT_LONG[event]} is full.`, 'warning');
            return;
        }
        if (isWeekLocked(season.season, viewedWeek, now())) {
            toast(`Week ${viewedWeek} just locked.`, 'warning');
            return;
        }
        if (checked && eventsOf(g)[event] === 'no') toast(`${g.firstName} doesn't usually compete ${EVENT_LONG[event].toLowerCase()}.`, 'info');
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
            if (checked && inactive.of(viewing.id)) inactive.reload();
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
                await replaceWeeks(viewing.id, season.season, [viewedWeek], new Map());
                setSelections(new Map());
                toast(`Week ${viewedWeek} lineup cleared`, 'success');
            } else if (kind === 'import') {
                await replaceWeeks(viewing.id, season.season, [viewedWeek], importSource);
                setSelections(importSource);
                toast(`Copied your Week ${viewedWeek - 1} lineup`, 'success');
            } else {
                const later = Array.from({ length: season.lastWeek - viewedWeek }, (_, i) => viewedWeek + 1 + i);
                await replaceWeeks(viewing.id, season.season, later, selections);
                toast(`Copied to Weeks ${viewedWeek + 1} to ${season.lastWeek}`, 'success');
            }
            setSavedAt(new Date());
            if (inactive.of(viewing.id)) inactive.reload();
        } catch (err) {
            toast(lineupWriteErrorMessage(err), 'warning');
            // The save may have gone through even though the reply was lost, so show what's really saved.
            const saved = await fetchSelections(viewing.id, season.season, viewedWeek).catch(() => null);
            if (saved) setSelections(saved);
        } finally {
            setBulkBusy(false);
            setConfirm(null);
        }
    }

    // Only in leagues with a spot for every gymnast, like 30 on a roster and 30 up. There's nothing to choose, so everyone goes up on all four events.
    const everyoneFits = Boolean(league && league.rosterSize <= upCount && roster.length <= upCount);
    // Phones show one event at a time, so it picks for that one. Computers show all four.
    const topEvents = isMobile && !everyoneFits ? [mobileEvent] : EVENTS;

    /**
     * Puts up the best gymnasts by the score on screen, leaving out anyone injured, on a bye week or who doesn't compete the event.
     * When everyone fits it leaves nobody out: a spot costs nothing, and a freshman without scores yet could still count.
     */
    async function selectTop() {
        if (!viewing) return;
        if (isWeekLocked(season.season, viewedWeek, now())) {
            toast(`Week ${viewedWeek} just locked.`, 'warning');
            return;
        }
        const ready = roster.map((r) => r.gymnast).filter((g) => !unlikelyToScore(g));
        const picks: Partial<Record<Event, number[]>> = {};
        const before: Partial<Record<Event, number[]>> = {};
        for (const e of topEvents) {
            const top = everyoneFits ? roster.map((r) => r.gymnastId) : topPicks(
                ready.filter((g) => eventsOf(g)[e] !== 'no').map((g) => {
                    const { value, levelNine } = statOf(g, e, totalBy);
                    // Level 9 is scored more easily, so those come after Level 10.
                    return { gymnastId: g.id, value: value != null && levelNine ? value - 10 : value };
                }),
                upCount
            );
            // Nobody to put up: leave that event as it is.
            if (top.length === 0) continue;
            picks[e] = top;
            before[e] = picksOn(selections, e);
        }
        const picked = topEvents.filter((e) => picks[e]);
        const onEvents = (events: Event[]) => new Intl.ListFormat('en-US').format(events.map((e) => EVENT_LONG[e].toLowerCase()));
        if (picked.length === 0) {
            toast(`Nobody who can score this week has a score to go by on ${onEvents(topEvents)}.`, 'info');
            return;
        }
        if (picked.every((e) => picks[e]!.length === before[e]!.length && picks[e]!.every((id) => before[e]!.includes(id)))) {
            toast(everyoneFits ? 'Everyone is already up on all four events.' : `Your top gymnasts are already up on ${onEvents(picked)}.`, 'info');
            return;
        }

        const by = lineupStatLabel(totalBy).replace(/^[A-Z](?=[a-z])(?!evel)/, (c) => c.toLowerCase());
        const full = picked.length === topEvents.length && picked.every((e) => picks[e]!.length === upCount);
        const message = everyoneFits
            ? 'Everyone is up on all four events.'
            : full
            ? `Put up your top ${upCount} on ${onEvents(picked)}, by ${by}.`
            : `Put up ${new Intl.ListFormat('en-US').format(picked.map((e) => `${picks[e]!.length} on ${EVENT_LONG[e].toLowerCase()}`))}, by ${by}. The rest are injured, on a bye week or have no score there.`;
        const lineup = shownLineup.current;
        const undo = async () => {
            setBulkBusy(true);
            beginSave();
            try {
                // Only these events go back, so later changes to the others stay.
                const restored = withEventPicks(await fetchSelections(viewing.id, season.season, viewedWeek), before);
                await replaceWeeks(viewing.id, season.season, [viewedWeek], restored);
                if (shownLineup.current === lineup) setSelections(restored);
                endSave(true);
                toast('Your earlier picks are back.', 'success');
            } catch (err) {
                endSave(false);
                toast(lineupWriteErrorMessage(err), 'warning');
            } finally {
                setBulkBusy(false);
            }
        };

        setBulkBusy(true);
        beginSave();
        const next = withEventPicks(selections, picks);
        setSelections(next);
        try {
            await replaceWeeks(viewing.id, season.season, [viewedWeek], next);
            endSave(true);
            toast(message, 'success', { label: 'Undo', onClick: undo });
            if (inactive.of(viewing.id)) inactive.reload();
        } catch (err) {
            endSave(false);
            toast(lineupWriteErrorMessage(err), 'warning');
            // The save may have gone through even though the reply was lost, so show what's really saved.
            const saved = await fetchSelections(viewing.id, season.season, viewedWeek).catch(() => selections);
            if (shownLineup.current === lineup) setSelections(saved);
        } finally {
            setBulkBusy(false);
        }
    }

    // Before the season every score is last season's. Then it's said once, beside the menu, instead of marked on each score.
    const allLastSeason = useMemo(() => {
        const shown = roster.flatMap((r) => EVENTS.map((e) => valueOf(r.gymnast, e))).filter((v) => v.value != null);
        return shown.length > 0 && shown.every((v) => v.fromLastSeason);
    }, [roster, valueOf]);
    const shownValue = useCallback(
        (g: Gymnast, e: Event): ShownValue => (allLastSeason ? { ...valueOf(g, e), fromLastSeason: false } : valueOf(g, e)),
        [allLastSeason, valueOf]
    );

    const projection = useMemo(() => {
        const able = new Map(roster.filter(({ gymnast: g }) => g.injuryStatus !== 'long_term' && !statusFor(g).bye).map((r) => [r.gymnastId, r.gymnast]));
        return projectTotal({
            able: [...able.keys()],
            selections,
            shown: (id, e) => statOf(able.get(id)!, e, totalBy),
            metrics,
            countScore,
            clubHighs: freshmenLeague ? clubHighs : undefined,
            byClub: totalBy === 'club'
        });
    }, [roster, statusFor, selections, statOf, totalBy, metrics, countScore, freshmenLeague, clubHighs]);

    /** Marks the key under the list has to explain. */
    const marks = useMemo(() => roster.flatMap((r) => EVENTS.map((e) => shownValue(r.gymnast, e))), [roster, shownValue]);
    const marked = metric !== 'nqs' && marks.some((v) => v.fromLastSeason);
    const levelNineShown = marks.some((v) => v.levelNine);

    const hasTrends = useMemo(() => [...recent.values()].some((s) => s.length >= 2), [recent]);

    function toggleTrends() {
        const show = !showTrends;
        setShowTrends(show);
        try {
            window.localStorage.setItem(TRENDS_KEY, show ? 'on' : 'off');
        } catch {
            // Private browsing: it still works until the page closes.
        }
        if (show && !hasTrends) toast('Trend lines are on. They start once a gymnast has two scores this season.', 'info');
    }

    async function askFill() {
        if (!viewing) return;
        try {
            setFillConflicts(await weeksWithSelections(viewing.id, season.season, viewedWeek));
            setConfirm('fill');
        } catch {
            toast("Couldn't check your later weeks. Check your connection and try again.", 'warning');
        }
    }

    async function askImport() {
        if (!viewing) return;
        try {
            const source = await fetchSelections(viewing.id, season.season, viewedWeek - 1);
            const onRoster = new Set(roster.map((r) => r.gymnastId));
            const usable: SelectionMap = new Map([...source].filter(([id]) => onRoster.has(id)));
            if (usable.size === 0) {
                toast(`You had no lineup in Week ${viewedWeek - 1}, so there's nothing to copy.`, 'info');
                return;
            }
            setImportSource(usable);
            setConfirm('import');
        } catch {
            toast(`Couldn't load your Week ${viewedWeek - 1} lineup. Check your connection and try again.`, 'warning');
        }
    }

    // ---- render ------------------------------------------------------------------
    if (error) {
        return (
            <main className="page" data-load-failed>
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

    const hostInvite = editable && injuryDraft && league.commissionerId === user?.id && <InjuryDraftInvite key={`injury-${league.id}`} memberId={membership.id} league={league} state={injuryDraft} />;
    if (isOwnTeam && !membership.isPlaying) {
        return (
            <main className="page page--wide lu">
                {hostInvite}
                <HostOnlyNotice membership={membership} />
            </main>
        );
    }

    const hasAny = [...selections.values()].some((s) => s.size > 0);
    const totalUp = EVENTS.reduce((a, e) => a + counts[e], 0);
    const hiddenPicks = !isOwnTeam && !locked;
    // A new one for each lineup and score picked, and once Level 10 highs load, so only the player's own changes show as a change.
    const projected = editable ? <ProjectedTotal key={`${viewing.id}:${viewedWeek}:${clubHighs.size}:${metric}`} projection={projection} metric={totalBy} picked={byAverage ? metric : undefined} countScore={countScore} /> : null;
    const explained = EXPLAINED[metric] ? statMeaning(EXPLAINED[metric]) : undefined;
    // A second tap on a heading goes back to the team's own order.
    const ownOrder = isMobile && isOwnTeam && !results && myOrder;
    const sortBy = (key: SortKey) => setSortKey((cur) => (cur === key ? 'custom' : key));

    // The key only explains marks that are on the page: nothing is "not in yet" once a week is final.
    const marksShown = new Set<string>();
    if (results)
        for (const { gymnast } of roster)
            for (const e of EVENTS) {
                const cell = results.cells.get(cellKey(gymnast.id, e));
                if (cell) marksShown.add(cell.state);
                else if (selections.get(gymnast.id)?.has(e)) marksShown.add(notInYet(gymnast, e) ? 'pending' : 'dnc');
            }
    const weekRibbon = (
        <WeekRibbon
            season={season.season}
            week={viewedWeek}
            status={status}
            results={results}
            upCount={upCount}
            counts={counts}
            showSave={editable}
            isMobile={isMobile}
            saving={saving}
            savedAt={savedAt}
        />
    );

    return (
        <main className={`page page--wide lu${isMobile ? ' lu--mobile' : ''}`}>
            <h1 className="sr-only">Lineups, {viewing.teamName}</h1>
            {!isOwnTeam && (
                <div className="lu-viewing">
                    <TeamBadge color1={viewing.teamColor1} color2={viewing.teamColor2} teamName={viewing.teamName} size="sm" />
                    <span className="lu-viewing__text">{locked ? `Week ${viewedWeek} lineup` : 'Roster'}</span>
                    <Link to={`/leagues/${membership.id}/lineups/${viewedWeek}`} className="lu-viewing__back">
                        <span aria-hidden="true">‹ </span>Back to my team
                    </Link>
                </div>
            )}

            {editable && injuryDraft?.draft?.status === 'open' && <InjuryDraftNotice memberId={membership.id} draft={injuryDraft.draft} />}
            {hostInvite}

            {isOwnTeam && !isPreDraft(league) && roster.length > 0 && (
                <DraftedCard key={membership.id} memberId={membership.id} league={league} />
            )}

            {editable && lastWeekScore && (
                <WeekScoreCard key={`${membership.id}-${lastWeekScore.week}`} membership={membership} season={season.season} score={lastWeekScore} />
            )}

            {isOwnTeam && inactive.of(viewing.id)?.removed === null && (
                <p className="lu-inactive" role="status">
                    <strong>You missed {inactive.of(viewing.id)!.missed} weeks in a row.</strong> Save a Week {season.week} lineup{' '}
                    {inactive.of(viewing.id)!.dueAt ? `by ${formatLock(inactive.of(viewing.id)!.dueAt!)}` : `before it locks, ${formatLock(lockAt(season.season, season.week))}`},
                    or your team is removed and its gymnasts go back to the draft pool.
                </p>
            )}

            {!(isPreDraft(league) && roster.length === 0) && (isMobile || roster.length === 0) && weekRibbon}
            {filledEvents.length > 0 && <p className="lu-filled">{filledNote(filledEvents)}</p>}

            {roster.length === 0 && inactive.of(viewing.id)?.removed ? (
                <RemovedTeam byHost={inactive.of(viewing.id)!.removed!.byHost} own={isOwnTeam} isHost={league.commissionerId === user?.id} membershipId={membership.id} />
            ) : roster.length === 0 ? (
                <EmptyRoster membershipId={membership.id} isOwn={isOwnTeam} league={league} />
            ) : (
                <>
                    <div className="lu-toolbar">
                        {results ? (
                            <Dropdown<SortKey>
                                options={[
                                    { value: 'custom', label: isOwnTeam ? 'My order' : 'Their order', icon: <DotsSixIcon size={18} /> },
                                    { value: 'name', label: 'Name', icon: <LineupIcon name="name" /> },
                                    { value: 'school', label: 'School', icon: <GraduationCapIcon size={18} /> },
                                    ...(isMobile
                                        ? [{ value: 'event' as SortKey, label: 'Best scores first', icon: <LineupIcon name="bestFirst" /> }]
                                        : EVENTS.map((e) => ({ value: e as SortKey, label: `Highest on ${EVENT_SHORT[e]}`, icon: <LineupIcon name="bestFirst" /> })))
                                ]}
                                value={sortKey}
                                onChange={setSortKey}
                            />
                        ) : (
                            <div className={glow.scores ? 'lu-glow' : undefined} onClick={() => glowOver('scores')} onAnimationEnd={() => glowOver('scores')}>
                                <ScoreMenu<LineupStat | 'myOrder'>
                                    options={LINEUP_STATS}
                                    more={MORE_LINEUP_STATS}
                                    last={isOwnTeam ? MY_ORDER : undefined}
                                    opensOnPicked={false}
                                    value={ownOrder ? 'myOrder' : metric}
                                    onChange={(v) => {
                                        if (v === 'myOrder') return setOrdering(true);
                                        if (isMobile) setMyOrder(false);
                                        setMetric(v);
                                    }}
                                />
                            </div>
                        )}
                        {!results && (ownOrder || (allLastSeason && metric !== 'nqs')) && (
                            <span className="lu-toolbar__note">
                                {ownOrder && <span>{lineupStatLabel(metric)}</span>}
                                {(allLastSeason || metric === 'nqs') && <span>Last season</span>}
                            </span>
                        )}
                        {!isMobile && weekRibbon}
                        <div className="lu-toolbar__end">
                            {/* Open weeks have it in the menu. */}
                            {results && isOwnTeam &&
                                // Before any score counts there's nothing to show off, so it's the team's potential.
                                (results.total > 0 ? (
                                    <ShareWeekButton
                                        membership={viewing}
                                        season={season.season}
                                        week={viewedWeek}
                                        total={results.total}
                                        load={() => ({ week: viewedWeek, live: status === 'live', countScore, roster: roster.map((r) => r.gymnast), results, pending: (g, e) => Boolean(selections.get(g.id)?.has(e)) && notInYet(g, e) })}
                                    />
                                ) : (
                                    <ShareRosterButton membership={viewing} />
                                ))}
                            {!results && (
                                <DotsMenu
                                    label="Lineup options"
                                    glow={glow.options}
                                    onGlowOver={() => glowOver('options')}
                                    items={[
                                        ...(editable
                                            ? [{ icon: <LineupIcon name="selectTop" />, label: everyoneFits ? 'Put everyone up' : `Select top ${upCount} on ${isMobile ? EVENT_LONG[mobileEvent].toLowerCase() : 'every event'}${byAverage ? ' by average' : ''}`, disabled: bulkBusy || saving, onSelect: selectTop }]
                                            : []),
                                        ...(ownOrder ? [{ icon: <DotsSixIcon size={18} />, label: 'Edit my order', disabled: false, onSelect: () => setOrdering(true) }] : []),
                                        { icon: <LineupIcon name="trends" />, label: showTrends ? 'Hide trend lines' : 'Show trend lines', disabled: false, onSelect: toggleTrends },
                                        ...(editable && viewedWeek > 1 ? [{ icon: <LineupIcon name="lastLineup" />, label: `Use Week ${viewedWeek - 1} lineup`, disabled: bulkBusy, onSelect: askImport }] : []),
                                        ...(editable
                                            ? [
                                                  { icon: <CopyIcon size={18} />, label: 'Copy to later weeks', disabled: bulkBusy || !hasAny || viewedWeek >= season.lastWeek, onSelect: askFill },
                                                  { icon: <LineupIcon name="clear" />, label: 'Clear this week', disabled: bulkBusy || !hasAny, onSelect: () => setConfirm('clear') },
                                                  { icon: <ShareFatIcon size={18} />, label: 'Share team stats', disabled: false, onSelect: () => setSharing(true) }
                                              ]
                                            : [])
                                    ]}
                                />
                            )}
                        </div>
                    </div>

                    {marksShown.size > 0 &&
                        (isMobile ? (
                            <details className="lu-marks">
                                <summary>What the marks mean</summary>
                                <Legend countScore={countScore} shown={marksShown} highlight={highlight} onHighlight={setHighlight} />
                            </details>
                        ) : (
                            <Legend countScore={countScore} shown={marksShown} highlight={highlight} onHighlight={setHighlight} />
                        ))}

                    {hiddenPicks && <p className="lu-hidden-note">You can see their Week {viewedWeek} lineup once it locks, {formatLock(lockAt(season.season, viewedWeek))}.</p>}

                    {isMobile ? (
                        <MobileList
                            rows={sortedRoster}
                            placeholders={placeholders}
                            event={mobileEvent}
                            onEvent={setMobileEvent}
                            counts={counts}
                            upCount={upCount}
                            selections={selections}
                            results={results}
                            notInYet={notInYet}
                            lastWeek={lastWeekResults}
                            recent={showTrends ? recent : NO_TRENDS}
                            valueOf={shownValue}
                            orderOf={orderOf}
                            statusFor={statusFor}
                            editable={editable}
                            hidePicks={hiddenPicks}
                            unlikelyToScore={unlikelyToScore}
                            eventsOf={eventsOf}
                            flaggedEvents={flaggedEvents}
                            onToggle={toggle}
                            onOpen={setSheetGymnast}
                            projected={projected}
                            ownOrder={ownOrder}
                        />
                    ) : (
                        <div className={`lu-matrix-card${highlight && marksShown.has(highlight) ? ` lu-matrix-card--hl lu-matrix-card--hl-${highlight}` : ''}`}>
                            <table className="lu-matrix">
                                <thead>
                                    <tr>
                                        <th className="lu-matrix__name-col" aria-sort={sortKey === 'name' ? 'ascending' : undefined}>
                                            {results ? (
                                                'Gymnast'
                                            ) : (
                                                <span className="lu-head-name">
                                                    <SortHeading label="Gymnast" on={sortKey === 'name'} onClick={() => sortBy('name')} />
                                                    {projected}
                                                </span>
                                            )}
                                        </th>
                                        {EVENTS.map((e) => (
                                            <th key={e} className="lu-matrix__event-col" aria-sort={sortKey === e ? 'descending' : undefined}>
                                                <span className="lu-ev-head">
                                                    {results ? (
                                                        <span className="lu-ev-head__label">{EVENT_LONG[e]}</span>
                                                    ) : (
                                                        <SortHeading label={EVENT_LONG[e]} on={sortKey === e} onClick={() => sortBy(e)} />
                                                    )}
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
                                        const use = eventsOf(g);
                                        return (
                                            <tr key={row.gymnastId} data-gymnast-id={row.gymnastId} className={st.bye && !results ? 'lu-row--bye' : undefined}>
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
                                                                <span className="lu-name__text">
                                                                    {g.firstName} {g.lastName}
                                                                </span>
                                                                <StatusIcons gymnast={g} status={st} />
                                                            </span>
                                                            <MeetLine gymnast={g} status={st} logoOnly={narrow} />
                                                        </button>
                                                    </div>
                                                </td>
                                                {EVENTS.map((e) => (
                                                    <td key={e} className="lu-matrix__event-col">
                                                        <PickCell
                                                            gymnast={g}
                                                            event={e}
                                                            use={use[e]}
                                                            checked={!hiddenPicks && (selections.get(g.id)?.has(e) ?? false)}
                                                            atCap={counts[e] >= upCount}
                                                            editable={editable}
                                                            result={results?.cells.get(cellKey(g.id, e)) ?? null}
                                                            isResults={Boolean(results)}
                                                            notInYet={notInYet(g, e)}
                                                            value={shownValue(g, e)}
                                                            recent={showTrends ? recent.get(cellKey(g.id, e)) : undefined}
                                                            lastWeekCounted={lastWeekResults?.cells.get(cellKey(g.id, e))?.state === 'counted'}
                                                            onToggle={() => toggle(g, e)}
                                                        />
                                                    </td>
                                                ))}
                                            </tr>
                                        );
                                    })}
                                </tbody>
                                {placeholders > 0 && (
                                    <tbody>
                                        <tr className="lu-row--placeholder">
                                            <td className="lu-matrix__name-col">
                                                <div className="lu-name">
                                                    <span className="lu-placeholder" aria-hidden="true" />
                                                    <PlaceholderText count={placeholders} />
                                                </div>
                                            </td>
                                            <td colSpan={EVENTS.length} />
                                        </tr>
                                    </tbody>
                                )}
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

                    {results && !results.hasAnyScores && (
                        <p className="lu-no-scores">
                            {status === 'live' ? 'No scores are in yet for this week. They show up here as meets finish.' : 'No scores were recorded for this week.'}
                        </p>
                    )}

                    {!results && (
                        <div className="lu-footnote">
                            <p>Tap a name for her schedule and stats.</p>
                            {explained && (
                                <p className="lu-meaning">
                                    <strong>{explained.label}</strong> {explained.means}
                                </p>
                            )}
                            <ul className="lu-key">
                                {levelNineShown && (
                                    <li>
                                        <b>L9</b> from Level 9, listed after Level 10
                                    </li>
                                )}
                                {!marked ? null : (
                                    <li>
                                        {metric === 'hit' ? (
                                            <><b>90%’</b> last season’s hit rate, until she has 5 scores on that event this year</>
                                        ) : isNumberStat(metric) ? (
                                            <><b>{metric === 'meets' ? '90%' : '2'}’</b> last season’s number, until she competes that event this year</>
                                        ) : (
                                            <><b>9.850’</b> last season’s score, until she competes that event this year</>
                                        )}
                                    </li>
                                )}
                                {showTrends && hasTrends && (
                                    <li>
                                        <span className="lu-pick__trend lu-key__trend"><Sparkline values={[9.7, 9.8, 9.75, 9.9]} width={30} height={13} /></span> her last {TREND_WEEKS} weeks on that event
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
                                {rosterStatus.bye && (
                                    <li>
                                        <span className="lu-icon lu-icon--bye"><ByeIcon /></span> bye week
                                    </li>
                                )}
                                {isMobile && flaggedEvents.size > 0 && (
                                    <li>
                                        <i className="lu-dot" aria-hidden="true" /> someone up there is injured or on a bye week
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

            {ordering && (
                <GymnastOrder
                    gymnasts={roster.map((r) => r.gymnast)}
                    fullScreen={isMobile}
                    someLast={roster.some((r) => unlikelyToScore(r.gymnast))}
                    onClose={() => setOrdering(false)}
                    onSave={saveOrder}
                />
            )}

            {sharing && viewing && <ShareRosterDialog membership={viewing} onClose={() => setSharing(false)} />}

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
    const filled = useTurnedOn(count === cap);
    const cls = count > cap ? 'over' : count === cap ? 'full' : count >= cap - 2 ? 'near' : 'under';
    return (
        <span className={`lu-counter lu-counter--${cls}${filled ? ' lu-counter--filled' : ''}`} aria-label={`${count} of ${cap} up`}>
            {count === cap && <CheckIcon size={11} />}
            {count}/{cap}
        </span>
    );
}

/** The same on a phone's event tabs. */
function TabCount({ count, cap, children }: { count: number; cap: number; children?: ReactNode }) {
    const filled = useTurnedOn(count === cap);
    return (
        <span className={`lu-evtab__sub lu-evtab__sub--${count === cap ? 'full' : 'open'}${filled ? ' lu-evtab__sub--filled' : ''}`}>
            {count}/{cap}
            {children}
        </span>
    );
}

function SortHeading({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
    return (
        <button type="button" className={`lu-sort${on ? ' lu-sort--on' : ''}`} title={on ? 'Back to your order' : `Sort by ${label.toLowerCase()}`} onClick={onClick}>
            {label}
            <span aria-hidden="true">{on ? '\u25BE' : '\u2195\uFE0E'}</span>
        </button>
    );
}

function SaveState({ saving, savedAt }: { saving: boolean; savedAt: Date | null }) {
    return (
        <span className="lu-save" aria-live="polite">
            {saving ? 'Saving' : savedAt ? 'Saved' : ''}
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
    showSave: boolean;
    /** Phones have no room beside the lock time, so "Saved" takes the countdown's place for a moment. */
    isMobile: boolean;
    saving: boolean;
    savedAt: Date | null;
}) {
    const { season, week, status, results, showSave, isMobile, saving, savedAt } = props;
    const [justSaved, setJustSaved] = useState(false);
    useEffect(() => {
        setJustSaved(savedAt !== null);
        const timer = setTimeout(() => setJustSaved(false), 3000);
        return () => clearTimeout(timer);
    }, [savedAt]);
    const saveNote = showSave && isMobile ? (saving ? 'Saving' : justSaved ? 'Saved' : null) : null;
    const lock = lockAt(season, week);
    const msLeft = lock.getTime() - now().getTime();
    const urgent = status === 'open' && msLeft < 24 * 3600 * 1000;

    return (
        <section className={`lu-ribbon lu-ribbon--${status}${urgent ? ' lu-ribbon--urgent' : ''}`}>
            <div className="lu-ribbon__state">
                {/* The header already says the week is over; computers leave it at that. */}
                {status === 'final' && !isMobile ? null : status === 'open' ? (
                    <span>
                        Locks {formatLock(lock)} ·{' '}
                        <span className="lu-left">
                            <span className={saveNote ? 'is-hidden' : undefined}><strong>{formatCountdown(msLeft)}</strong> left</span>
                            {saveNote && <span aria-hidden="true">{saveNote}</span>}
                        </span>
                    </span>
                ) : (
                    <>
                        <LockIcon size={14} />
                        <span>{status === 'live' ? 'Lineups are locked. Scores update as meets finish.' : 'Week finished.'}</span>
                    </>
                )}
            </div>
            <div className={`lu-ribbon__aside${showSave && isMobile ? ' sr-only' : ''}`}>
                {results ? (
                    <span className="lu-ribbon__score">
                        {fmtScore(results.total)}
                        <span className="lu-ribbon__score-label">{results.hasAnyScores ? (status === 'live' ? 'so far' : 'points') : 'no scores yet'}</span>
                    </span>
                ) : showSave ? (
                    <SaveState saving={saving} savedAt={savedAt} />
                ) : null}
            </div>
        </section>
    );
}

/** Says which picks were the site's, on a locked week in a Versus or Duel league. */
function filledNote(events: Event[]): string {
    if (events.length === EVENTS.length) return 'The site picked this lineup because none was set before the week locked.';
    const names = new Intl.ListFormat('en-GB').format(events.map((e) => EVENT_LONG[e].toLowerCase()));
    return `The site picked the gymnasts on ${names} because nobody was up there when the week locked.`;
}

/** `logoOnly` leaves out the school's name unless there's nothing else to show, so the line fits a phone. Screen readers still get it from the logo. */
function MeetLine({ gymnast, status, logoOnly = false, place = false }: { gymnast: Gymnast; status: GymnastStatus; logoOnly?: boolean; /** With the home or away icon, where the name needs the room. */ place?: boolean }) {
    const school = gymnast.team.shortName;
    const icon = place && <PlaceIcon status={status} />;
    if (status.bye) return <span className="lu-name__meet">{logoOnly ? 'Bye week' : `${school} · bye week`}</span>;
    if (status.meets.length === 0) return <span className="lu-name__meet">{school}</span>;
    const before = logoOnly ? '' : `${school} · `;
    const day = (m: MeetScheduleEntry) => meetDayLocal(m.meetDate, m.meetTime);
    if (status.meets.length > 1) {
        return (
            <span className="lu-name__meet">
                {icon}{before}{status.meets.length} meets, {new Intl.ListFormat('en-US').format(status.meets.map(day))}
            </span>
        );
    }
    // Tri and quad meets name the first school; the rest are on her card.
    const m = status.meets[0];
    const [first, ...others] = (m.opponent ?? 'TBA').split(', ');
    return (
        <span className="lu-name__meet">
            {icon}
            {before}
            {/* The icon says it too, and the line is short on phones. */}
            <span className={place && (m.location === 'home' || m.location === 'away') ? 'sr-only' : undefined}>{m.location === 'away' ? '@' : 'vs'} </span>
            {first}
            {others.length > 0 && ` +${others.length}`}, {day(m)}
        </span>
    );
}

/** Phosphor's bold "pause-circle" icon, from the set the design system draws from. It isn't exported there. */
function ByeIcon() {
    return (
        <svg width="14" height="14" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">
            <path d="M128,20A108,108,0,1,0,236,128,108.12,108.12,0,0,0,128,20Zm0,192a84,84,0,1,1,84-84A84.09,84.09,0,0,1,128,212ZM116,96v64a12,12,0,0,1-24,0V96a12,12,0,0,1,24,0Zm48,0v64a12,12,0,0,1-24,0V96a12,12,0,0,1,24,0Z" />
        </svg>
    );
}

function PlaceIcon({ status }: { status: GymnastStatus }) {
    if (status.location === 'home')
        return (
            <span className="lu-icon lu-icon--home" title="Home meet">
                <HomeIcon size={14} />
            </span>
        );
    if (status.location === 'away')
        return (
            <span className="lu-icon lu-icon--away" title="Away meet">
                <AwayIcon size={14} />
            </span>
        );
    return null;
}

function StatusIcons({ gymnast, status, place = true }: { gymnast: Gymnast; status: GymnastStatus; /** False where the meet line has the home or away icon. */ place?: boolean }) {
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
            {status.bye && (
                <span className="lu-icon lu-icon--bye" title="Bye week">
                    <ByeIcon />
                </span>
            )}
            {status.double && (
                <span className="lu-icon lu-icon--double" title="Two meets this week. Her best score on each event counts.">
                    2×
                </span>
            )}
            {place && <PlaceIcon status={status} />}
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
    use: EventUse;
    checked: boolean;
    atCap: boolean;
    editable: boolean;
    isResults: boolean;
    /** A meet of hers hasn't happened or its scores haven't loaded. */
    notInYet: boolean;
    result: { state: string; score: number | null; rank?: number } | null;
    value: ShownValue;
    /** Her scores over the last few weeks, oldest first. */
    recent?: number[];
    lastWeekCounted: boolean;
    onToggle: () => void;
    big?: boolean;
}) {
    const { gymnast: g, event, use, checked, atCap, editable, isResults, notInYet, result, value, recent, lastWeekCounted, onToggle, big } = props;
    const drawn = useTurnedOn(checked);

    if (isResults) {
        if (!result) {
            return (
                <span
                    className={`lu-res lu-res--none${!checked ? '' : notInYet ? ' lu-res--pending' : ' lu-res--dnc'}`}
                    title={notInYet ? 'Score not in yet' : checked ? 'Up, but no score this week (counts as 0)' : 'Didn’t compete'}
                >
                    {!checked ? '—' : notInYet ? 'Not in yet' : 'DNC'}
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
    const trend = recent && recent.length >= 2 ? `Last ${recent.length} scores: ${recent.map((s) => fmtScore(s)).join(', ')}` : null;
    const label = `${g.firstName} ${g.lastName}, ${EVENT_LONG[event]}${value.spoken ? `, ${value.spoken}` : value.value != null ? `, ${value.value.toFixed(3)}${value.levelNine ? ' in Level 9' : ''}` : ''}${trend ? `. ${trend}` : ''}`;
    return (
        <button
            type="button"
            role="checkbox"
            aria-checked={checked}
            aria-label={label}
            aria-disabled={disabled}
            className={`lu-pick${checked ? ' lu-pick--on' : ''}${drawn ? ' lu-pick--drawn' : ''}${disabled ? ' lu-pick--disabled' : ''}${use === 'no' ? ' lu-pick--off-event' : ''}${big ? ' lu-pick--big' : ''}${!editable ? ' lu-pick--readonly' : ''}`}
            onClick={onToggle}
            title={editable && !checked && atCap ? `${EVENT_LONG[event]} is full` : undefined}
        >
            <span className="lu-pick__box" aria-hidden="true">
                {checked && <CheckIcon size={big ? 17 : 15} />}
            </span>
            <span className="lu-pick__form">
                <span className={`lu-pick__score${value.fromLastSeason ? ' lu-pick__score--prev' : ''}`}>
                    {value.levelNine && <span className="lu-pick__level" title="From Level 9">L9 </span>}
                    {value.text ?? fmtScore(value.value)}
                    {value.fromLastSeason && <span className="lu-pick__prev-mark">’</span>}
                </span>
                {trend && (
                    <span className="lu-pick__trend" title={trend}>
                        <Sparkline values={recent!} width={44} height={13} />
                    </span>
                )}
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

function Legend({ countScore, shown, highlight, onHighlight }: { countScore: number; shown: Set<string>; highlight: string | null; onHighlight: (s: string | null) => void }) {
    const all: { key: string; label: string }[] = [
        { key: 'counted', label: `Up, counted (top ${countScore})` },
        { key: 'missed', label: 'Not up, would have counted' },
        { key: 'dropped', label: `Up, not in the top ${countScore}` },
        { key: 'bench', label: 'Not up, wouldn’t have counted' },
        { key: 'pending', label: 'Up, score still to come' },
        { key: 'dnc', label: 'Up, didn’t compete (0)' }
    ];
    const items = all.filter((i) => shown.has(i.key));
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
                        {i.key === 'dnc' ? 'DNC' : i.key === 'pending' ? 'Not in yet' : <span className="lu-res__mark" aria-hidden="true" />}
                    </span>
                    {i.label}
                </button>
            ))}
        </div>
    );
}

function MobileList(props: {
    rows: RosterRow[];
    placeholders: number;
    event: Event;
    onEvent: (e: Event) => void;
    counts: Record<Event, number>;
    upCount: number;
    selections: SelectionMap;
    results: WeekBreakdown | null;
    notInYet: (g: Gymnast, e: Event) => boolean;
    lastWeek: WeekBreakdown | null;
    recent: Map<string, number[]>;
    valueOf: (g: Gymnast, e: Event) => ShownValue;
    /** Highest first. */
    orderOf: (g: Gymnast, e: Event) => number;
    statusFor: (g: Gymnast) => GymnastStatus;
    editable: boolean;
    hidePicks: boolean;
    unlikelyToScore: (g: Gymnast) => boolean;
    eventsOf: (g: Gymnast) => Record<Event, EventUse>;
    flaggedEvents: Set<Event>;
    onToggle: (g: Gymnast, e: Event) => void;
    onOpen: (g: Gymnast) => void;
    projected: ReactNode;
    /** In the player's own order, instead of best scores first. */
    ownOrder: boolean;
}) {
    const { rows, placeholders, event, onEvent, counts, upCount, selections, results, recent, notInYet, lastWeek, valueOf, orderOf, statusFor, editable, hidePicks, unlikelyToScore, eventsOf, flaggedEvents, onToggle, onOpen, projected, ownOrder } = props;
    // Every event starts from its first gymnast, not from wherever the last one was scrolled to.
    const listRef = useRef<HTMLDivElement>(null);
    const openEvent = (e: Event) => {
        if (e === event) return;
        onEvent(e);
        const tabs = listRef.current?.querySelector('.lu-evtabs');
        if (!listRef.current || !tabs) return;
        const past = parseFloat(getComputedStyle(tabs).top) - listRef.current.getBoundingClientRect().top;
        if (past > 0) window.scrollBy(0, -past);
    };
    const groups = useMemo(() => {
        if (results) return [{ key: 'all', title: null, rows }];
        // Best score first, so the gymnasts to put up are at the top of every event. Anyone who doesn't usually compete it goes last.
        const rank = (r: RosterRow) => (eventsOf(r.gymnast)[event] === 'no' ? -500 : ownOrder ? 0 : orderOf(r.gymnast, event));
        const best = [...rows].sort((a, b) => rank(b) - rank(a));
        return [
            { key: 'ready', title: null, rows: best.filter((r) => !unlikelyToScore(r.gymnast)) },
            { key: 'unlikely', title: 'Injured or bye week', rows: best.filter((r) => unlikelyToScore(r.gymnast)) }
        ].filter((g) => g.rows.length > 0);
    }, [rows, event, results, orderOf, eventsOf, unlikelyToScore, ownOrder]);

    const row = ({ gymnast: g }: RosterRow) => {
        const use = eventsOf(g)[event];
        const st = statusFor(g);
        return (
            <li key={g.id} className={`lu-mrow${use === 'no' ? ' lu-mrow--off' : ''}`}>
                <SchoolLogo team={g.team} size={32} />
                <button type="button" className="lu-mrow__info" onClick={() => onOpen(g)}>
                    <span className="lu-mrow__name">
                        <span className="lu-name__text">
                            {g.firstName} {g.lastName}
                        </span>
                        <StatusIcons gymnast={g} status={st} place={false} />
                    </span>
                    <MeetLine gymnast={g} status={st} logoOnly place />
                </button>
                <PickCell
                    key={event}
                    gymnast={g}
                    event={event}
                    use={use}
                    checked={!hidePicks && (selections.get(g.id)?.has(event) ?? false)}
                    atCap={counts[event] >= upCount}
                    editable={editable}
                    isResults={Boolean(results)}
                    notInYet={notInYet(g, event)}
                    result={results?.cells.get(cellKey(g.id, event)) ?? null}
                    value={valueOf(g, event)}
                    recent={recent.get(cellKey(g.id, event))}
                    lastWeekCounted={lastWeek?.cells.get(cellKey(g.id, event))?.state === 'counted'}
                    onToggle={() => onToggle(g, event)}
                    big
                />
            </li>
        );
    };

    return (
        <div className="lu-mobile" ref={listRef}>
            <div className="lu-evtabs">
                <div className="lu-evtabs__events" role="tablist" aria-label="Event">
                    {EVENTS.map((e) => (
                        <button key={e} type="button" role="tab" aria-selected={e === event} className={`lu-evtab${e === event ? ' lu-evtab--on' : ''}`} onClick={() => openEvent(e)}>
                            <span className="lu-evtab__label">{EVENT_LONG[e]}</span>
                            {results ? (
                                <span className="lu-evtab__sub">{fmtScore(results.events[e].total)}</span>
                            ) : hidePicks ? null : (
                                <TabCount count={counts[e]} cap={upCount}>
                                    {flaggedEvents.has(e) && (
                                        <>
                                            <i className="lu-dot" aria-hidden="true" />
                                            <span className="sr-only">, someone up is injured or on a bye week</span>
                                        </>
                                    )}
                                </TabCount>
                            )}
                        </button>
                    ))}
                </div>
                {projected}
            </div>
            {groups.map((g) =>
                g.title === null ? (
                    <ul key={g.key} className="lu-mlist">
                        {g.rows.map(row)}
                    </ul>
                ) : (
                    <RowGroup key={g.key} title={g.title} count={g.rows.length}>
                        {g.rows.map(row)}
                    </RowGroup>
                )
            )}
            {placeholders > 0 && (
                <ul className="lu-mlist">
                    <li className="lu-mrow lu-row--placeholder">
                        <span className="lu-placeholder" aria-hidden="true" />
                        <PlaceholderText count={placeholders} />
                    </li>
                </ul>
            )}
            {results && (
                <div className="lu-mtotal">
                    <span>Team total</span>
                    <strong>{fmtScore(results.total)}</strong>
                </div>
            )}
        </div>
    );
}

function PlaceholderText({ count }: { count: number }) {
    return (
        <span>
            Placeholder{count > 1 && ` × ${count}`}
            <small>Can’t go in lineups</small>
        </span>
    );
}

function RowGroup({ title, count, children }: { title: string; count: number; children: ReactNode }) {
    const [open, setOpen] = useState(true);
    return (
        <section className="lu-group">
            <h3>
                <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
                    {title} <span>{count}</span>
                    <ChevronRightIcon size={16} />
                </button>
            </h3>
            {open && <ul className="lu-mlist">{children}</ul>}
        </section>
    );
}

function RemovedTeam({ byHost, own, isHost, membershipId }: { byHost: boolean; own: boolean; isHost: boolean; membershipId: number }) {
    return (
        <section className="lu-empty">
            <h2>{own ? 'Your team was removed' : 'This team was removed'}</h2>
            <p>
                {byHost ? 'The league host removed it, and' : `${own ? 'You had' : 'It had'} no lineup 3 weeks in a row, so`} the gymnasts went back to the draft pool. Past scores still count in the standings.
                {own && !isHost && ' Want to play again? Ask your league host to bring your team back.'}
            </p>
            <Link to={isHost ? `/leagues/${membershipId}/trades?tab=host` : `/leagues/${membershipId}/leaderboard`} className="gds-button gds-button--primary">
                {isHost ? 'Go to the Host tab' : 'See the standings'}
            </Link>
        </section>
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
            {isOwn && league.placeholders ? (
                <p>Rosters are locked. Ask your league host to add your gymnasts.</p>
            ) : isOwn && (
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
