import { ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { Button, ClockIcon, Dropdown, FastForwardIcon, LoadingIndicator, MagicWandIcon, PauseIcon, SegmentedToggle } from 'gymcord-design-system';
import { useToast } from '../components/Toast';
import { EVENTS } from '../lib/lineups';
import { oneOf, sameShape, useKept, useKeptRef } from '../lib/kept';
import { useHoldPage } from '../lib/backToTab';
import { api, Gymnast, LeagueMembership } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { gymcordList } from '../lib/gymcordList';
import { announceLeaguesChanged } from '../lib/firstRun';
import { withHostOverride } from '../lib/hostOverride';
import { loadDraftListIds } from '../lib/draftList';
import { aliasGymnasts, aliasNames, AliasNamesProvider, fetchAliasPool, hasRevealAhead, isAlias, loadAliasListIds, useAliasNames } from '../lib/aliases';
import { HIDDEN_NOTE, hidesStats, StatsHiddenProvider, useStatsHidden } from '../lib/hardMode';
import { groupLabel, leagueGroups, sideTeam } from '../lib/groups';
import { poolFor } from '../lib/otherTeams';
import { forWheel, inPool, onOtherTeams, oneEach, PoolLimit, schoolClash, schoolmate, siteChoice } from '../lib/draftPool';
import {
    bestAvailable,
    shuffled,
    DraftPick,
    draftReducer,
    DraftState,
    DraftTeam,
    picksUntil,
    teamForPick,
    totalPicks
} from '../lib/liveDraft';
import { POTENTIAL_SCORES, sidePotential, teamTotals, type TeamTotal } from '../lib/potential';
import { formatLock } from '../lib/season';
import { useRefresh } from '../lib/refresh';
import { useSeason } from '../lib/SeasonContext';
import { turnEnds, turnLeft } from '../lib/slowDraft';
import { fetchLeagueTeams } from '../lib/standings';
import { DraftControls, toDraftTeam, useSharedDraft } from '../lib/useSharedDraft';
import { usePinned } from '../lib/usePinned';
import { syncDiscord } from '../lib/discord';
import { useTurnSound } from '../lib/turnSound';
import { MOBILE_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import { POLL } from '../lib/draftPolling';
import { autopickDoes, autopickLabel, LANDED_MS, letGo, onWheel, practiceSpin, pressWheel, schoolsOf, TURN_MS, useSpinShow, wheelChoices, type Press, type Wheel } from '../lib/wheel';
import { DraftListPaste } from '../components/DraftListPaste';
import { useClubHighs } from '../lib/clubHighs';
import { contributors, helpWanted, LEAST_SCORES, pickHelp, saveHelpWanted, TOP_AT_SCHOOL, type PickHelp } from '../lib/pickHelp';
import { AddedSpot, DraftRow, rankRoom, useListView, useRowActions } from '../components/DraftListDialog';
import { DraftIcon } from '../components/DraftIcons';
import { DraftPlayers, DraftRules } from '../components/DraftLobby';
import { HelpTip } from '../components/HelpTip';
import { formatTimeLeft, useDraftTimeLeft } from '../lib/useDraftTimeLeft';
import { useDragToReorder } from '../lib/useDragToReorder';
import { GymnastSheet } from '../components/GymnastSheet';
import { launchConfetti } from '../lib/confetti';
import { useWentUp } from '../lib/motion';
import { markTipSeen, tipSeen } from '../lib/seenTips';
import { TeamWall } from '../components/DraftTeamArt';
import { DraftBoard, TeamTotals, TotalsBar } from '../components/DraftBoard';
import { DraftReport } from '../components/DraftReport';
import { points, PotentialChoice, ScoringPotential, SidePotential, SideTeam, usePotentialChoice } from '../components/ScoringPotential';
import { SchoolLogo } from '../components/SchoolLogo';
import { TeamBadge } from '../components/TeamBadge';
import { RoundsSheet, ThemeLine } from '../components/DraftRounds';
import { gymnastItem, MiniWheel, schoolItem, SpinWheel, themeItem, WatchWheel } from '../components/SpinWheel';
import { fitRounds, listless, openTo, ownRows, roundName, roundOf, rowsLeft, themeAt, themesBy, unspun, useRoundInfo, useRounds, wheelAt, type Round, type ThemesBy } from '../lib/roundThemes';
import { TurnTimeDialog } from '../components/SlowDraftTime';
import { DotsMenu } from '../components/DotsMenu';
import { SpecLinkDialog, WATCHED_NOTE } from '../components/SpecLink';
import { Switch } from '../components/Switch';
import { EventAverages } from '../components/EventAverages';
import { EventHeads, FreeAgentPicker, GymnastLine, START_VIEW } from './Trades';
import '../styles/league.css';
import '../styles/trades.css';
import '../styles/live-draft.css';
import '../styles/slow-draft.css';
import { EveryTeamList } from '../components/EveryTeamList';
import { fitsOf, kindOf, loadEveryTeam, missing, turnOf, type EveryTeam } from '../lib/everyTeam';

/** Practice drafts are topped up to this many teams, so there's a rotation to see. */
const PRACTICE_TEAMS = 6;
const YOU_SAMPLE = -100;
const FILLERS: Omit<DraftTeam, 'id'>[] = [
    { name: 'beamqueen', color1: '#8b5cf6', color2: '#fbbf24', filler: true },
    { name: 'chalkbag', color1: '#3b82f6', color2: '#f5f5fa', filler: true },
    { name: 'stucklanding', color1: '#dc2626', color2: '#14141f', filler: true },
    { name: 'vaultviper', color1: '#fb923c', color2: '#3b82f6', filler: true },
    { name: 'saltosquad', color1: '#f5c542', color2: '#dc2626', filler: true },
    { name: 'floorfox', color1: '#8a8aa0', color2: '#fb923c', filler: true }
];

type Tab = 'pick' | 'board' | 'list' | 'teams';
const TABS: { value: Tab; label: string; short?: string; icon: ReactNode }[] = [
    { value: 'pick', label: 'Draft pool', icon: <DraftIcon name="pool" /> },
    // The same mark shows beside gymnasts who are on your list.
    { value: 'list', label: 'Draft list', icon: <DraftIcon name="bookmark" /> },
    { value: 'teams', label: 'Team', icon: <DraftIcon name="teams" /> },
    { value: 'board', label: 'Draft board', short: 'Board', icon: <DraftIcon name="board" /> }
];

const BESIDE_TABS = (['pick', 'list', 'teams'] as const).map((v) => TABS.find((t) => t.value === v)!);

interface Setup {
    membership: LeagueMembership | null;
    pool: Gymnast[];
    /** The league's limit for you: in a leftover league, without everyone on your other teams. */
    myPool: PoolLimit;
    /** What every team must have one of, and who fits. */
    everyTeam: EveryTeam | null;
    /** Every gymnast, also the ones this league can't draft. */
    everyone: Gymnast[];
    myTeamId: number;
    upCount: number;
    countScore: number;
    fresh: DraftState;
    /** Your saved draft list, also with anyone on it who's on another of your teams. */
    savedList: number[];
}

const storageKey = (membershipId?: string) => `gymcord-practice-draft:${membershipId ?? 'sample'}`;

function loadSaved(key: string, fresh: DraftState): DraftState {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as DraftState | null;
        if (!saved || saved.v !== 1 || saved.phase === 'lobby') return fresh;
        // The host changed the themes since, so the rounds in it aren't this league's any more.
        if (JSON.stringify([saved.themes ?? null, saved.themesSpun ?? false, saved.themesOwn ?? false]) !== JSON.stringify([fresh.themes ?? null, fresh.themesSpun ?? false, fresh.themesOwn ?? false])) return fresh;
        if (fresh.themesSpun && saved.order !== 'rotating') return fresh;
        // Names and colors may have changed since.
        const s = { ...saved, teams: saved.teams.map((t) => fresh.teams.find((f) => f.id === t.id) ?? t) };
        // Coming back to a draft in progress: wait for the player instead of racing through missed turns.
        return s.phase === 'live' ? { ...s, endsAt: null, pausedMs: s.pausedMs ?? s.seconds * 1000 } : s;
    } catch {
        return fresh;
    }
}

/** /live-draft: practice with your live draft league's teams, or a sample league if you don't have one. */
export function LiveDraftEntry() {
    const { user, loading } = useAuth();
    const [target, setTarget] = useState<string | null | undefined>(undefined);
    useEffect(() => {
        if (loading) return;
        if (!user) {
            setTarget(null);
            return;
        }
        let cancelled = false;
        api.myLeagues()
            .then((ls) => {
                const last = Number(localStorage.getItem(`gymcord-last-league:${user.id}`));
                const live = ls.filter((l) => l.league.draftStyle === 'live' && l.isPlaying && !l.league.aliasMode);
                const m = live.find((l) => l.id === last) ?? live[0];
                if (!cancelled) setTarget(m ? `/leagues/${m.id}/draft/practice` : null);
            })
            .catch(() => !cancelled && setTarget(null));
        return () => {
            cancelled = true;
        };
    }, [user, loading]);
    if (target === undefined) return <Loading />;
    return target ? <Navigate to={target} replace /> : <LiveDraft />;
}

function Loading() {
    return (
        <div className="full-page-loader">
            <LoadingIndicator />
        </div>
    );
}

export function LiveDraft({ practice = false }: { practice?: boolean }) {
    const { membershipId } = useParams<{ membershipId: string }>();
    const { user, loading: authLoading } = useAuth();
    const navigate = useNavigate();
    useHoldPage(practice);
    const [setup, setSetup] = useState<Setup | null>(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    useRefresh(async () => {
        if (failed) setAttempt((n) => n + 1);
    });

    useEffect(() => {
        if (membershipId && authLoading) return;
        let cancelled = false;
        setSetup(null);
        setFailed(false);
        (async () => {
            const [m, { gymnasts: everyone }] = await Promise.all([
                membershipId ? api.getMembershipById(Number(membershipId)) : Promise.resolve(null),
                api.gymnasts({})
            ]);
            if (cancelled) return;
            if (membershipId && (!m || m.userId !== user?.id)) {
                navigate('/home');
                return;
            }
            // Only leagues with a live draft have a draft room.
            if (m && (m.league.draftStyle !== 'live' || (practice && m.league.aliasMode))) {
                navigate(`/leagues/${m.id}`, { replace: true });
                return;
            }
            const aliases = m?.league.aliasMode ? aliasGymnasts(await fetchAliasPool(m.leagueId)) : null;
            const pool = aliases ?? everyone.filter((g) => inPool(g, m?.league.poolLimit ?? null));
            let teams: DraftTeam[] = [{ id: YOU_SAMPLE, name: 'You', color1: '#249e6b', color2: '#f5f5fa' }];
            let list: number[] = [];
            let myPool = m?.league.poolLimit ?? null;
            let everyTeam: EveryTeam | null = null;
            if (m) {
                const [ts, saved, mine, one] = await Promise.all([
                    fetchLeagueTeams(m.leagueId),
                    aliases ? loadAliasListIds(m.id) : loadDraftListIds(m.id),
                    // Only hides them. The database still refuses the pick, so the draft opens without it.
                    poolFor(myPool, m.leagueId, m.userId).catch(() => m.league.poolLimit),
                    // The database checks this too.
                    m.league.everyTeam ? loadEveryTeam(m.leagueId).catch(() => null) : null
                ]);
                everyTeam = one;
                myPool = mine;
                teams = ts.map(toDraftTeam);
                list = saved;
            }
            if (cancelled) return;
            const missing = m && !practice ? 0 : Math.max(0, PRACTICE_TEAMS - teams.length);
            teams = [...teams, ...FILLERS.slice(0, missing).map((f, i) => ({ ...f, id: -1 - i }))];
            const active = new Set(pool.map((g) => g.id));
            const savedList = list.filter((id) => active.has(id));
            const others = onOtherTeams(myPool);
            setSetup({
                membership: m,
                pool,
                myPool,
                everyTeam,
                // Aliases during the draft, and who they were at the end.
                everyone: aliases ? [...everyone, ...aliases] : everyone,
                myTeamId: m ? m.id : YOU_SAMPLE,
                upCount: m?.league.upCount ?? 10,
                countScore: m?.league.countScore ?? 5,
                savedList,
                fresh: {
                    v: 1,
                    phase: 'lobby',
                    teams,
                    order: m?.league.themesSpun ? 'rotating' : (m?.league.draftOrder ?? 'snake'),
                    random: true,
                    rounds: m?.league.rosterSize ?? 20,
                    seconds: 60,
                    wheel: m?.league.draftWheel ?? null,
                    themes: m?.league.roundThemes ? fitRounds(m.league.roundThemes, m.league.rosterSize) : null,
                    themesSpun: m?.league.themesSpun ?? false,
                    themesOwn: m?.league.themesOwn ?? false,
                    themeOrder: [],
                    readyOnly: m?.league.draftWheel ? m.league.wheelReadyOnly : true,
                    picks: [],
                    endsAt: null,
                    pausedMs: null,
                    list: savedList.filter((id) => !others.has(id)),
                    autopick: false
                }
            });
        })().catch(() => !cancelled && setFailed(true));
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [membershipId, practice, authLoading, user?.id, attempt]);

    if (failed) {
        return (
            <main className="page" data-load-failed>
                <p>The draft didn't load. Check your connection and refresh the page.</p>
            </main>
        );
    }
    if (!setup) return <Loading />;
    return setup.membership && !practice ? (
        <SharedDraft key={membershipId} setup={setup} membership={setup.membership} />
    ) : (
        <PracticeDraft key={membershipId ?? 'sample'} setup={setup} saveKey={storageKey(membershipId)} />
    );
}

/** /leagues/:id/draft/practice: a practice run with your live draft league's teams. */
export function PracticeLiveDraft() {
    return <LiveDraft practice />;
}

/** The real thing: everyone in the league picks in the same draft. */
function SharedDraft({ setup, membership }: { setup: Setup; membership: LeagueMembership }) {
    const toast = useToast();
    const { draftWheel, themesSpun, themesOwn } = membership.league;
    const themes = useRounds(membership.league);
    const hidden = useMemo(() => onOtherTeams(setup.myPool), [setup.myPool]);
    const draft = useSharedDraft({
        leagueId: membership.leagueId,
        myTeamId: setup.myTeamId,
        initialTeams: setup.fresh.teams,
        initialList: setup.savedList,
        hidden,
        grouped: membership.league.format !== 'solo',
        league: useMemo(() => ({ draftWheel, themes, themesSpun, themesOwn }), [draftWheel, themes, themesSpun, themesOwn]),
        onError: useCallback((message: string) => toast(message, 'warning'), [toast])
    });
    // The league now has rosters, so the header's tabs change.
    const phase = draft?.s.phase;
    const before = useRef(phase);
    useEffect(() => {
        if (before.current === 'live' && phase === 'done') announceLeaguesChanged();
        before.current = phase;
    }, [phase]);
    // In a league with aliases, who everyone turned out to be.
    const [names, setNames] = useState<ReadonlyMap<number, string>>(new Map());
    const { aliasMode } = membership.league;
    useEffect(() => {
        if (!aliasMode || phase !== 'done') return;
        let gone = false;
        fetchAliasPool(membership.leagueId).then(
            (pool) => !gone && setNames(aliasNames(pool)),
            () => {}
        );
        return () => {
            gone = true;
        };
    }, [aliasMode, phase, membership.leagueId]);
    if (!draft) return <Loading />;
    // Everyone waits for the start on the Draft tab, which opens this page when the draft is on.
    if (phase === 'lobby') return <Navigate to={`/leagues/${membership.id}`} replace />;
    if (phase === 'done' && hasRevealAhead({ league: { aliasMode, autodraftCompletedAt: 'now' } }, tipSeen(`alias-reveal:${membership.id}`))) return <Navigate to={`/leagues/${membership.id}/reveal`} replace />;
    return (
        <StatsHiddenProvider value={phase !== 'done' && (aliasMode ? 'aliases' : membership.league.hardMode && 'hard')}>
            <AliasNamesProvider value={names}>
                <DraftRoom setup={setup} draft={draft} />
            </AliasNamesProvider>
        </StatsHiddenProvider>
    );
}

interface PracticeControls extends DraftControls {
    /** Play out every pick up to your next turn, or to the end if you're on autopick. */
    skipAhead: () => void;
    startOver: () => void;
}

/** "Thu, Jan 7" */
const dayOf = (ms: number) => new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).format(ms);

const isHurt = (g: Gymnast) => Boolean(g.injuryStatus && g.injuryStatus !== 'healthy');

/** Practice: this browser runs the draft, and the other teams pick on their own. */
function PracticeDraft({ setup, saveKey }: { setup: Setup; saveKey: string }) {
    const { pool, myPool, myTeamId, fresh, everyTeam } = setup;
    const [s, dispatch] = useReducer(draftReducer, fresh, (f) => loadSaved(saveKey, f));

    useEffect(() => {
        localStorage.setItem(saveKey, JSON.stringify(s));
    }, [s, saveKey]);

    // The real draft is still ahead, so practice doesn't show stats either, even at the end.
    const statsHidden = hidesStats(setup.membership?.league);
    // Same rule as the autodraft: healthy gymnasts first, then season average, or any order in hard mode.
    const byAverage = useMemo(() => {
        const best = (g: Gymnast) => (statsHidden ? 0 : g.seasonAverage ?? 0);
        return (statsHidden ? shuffled(pool) : [...pool]).sort((a, b) => Number(isHurt(a)) - Number(isHurt(b)) || best(b) - best(a)).map((g) => g.id);
    }, [pool, statsHidden]);
    const gymcordRanked = useMemo(() => {
        const ids = new Set(pool.filter((g) => !isHurt(g)).map((g) => g.id));
        return gymcordList((id) => ids.has(id));
    }, [pool]);

    const n = s.picks.length;
    const live = s.phase === 'live';
    const onClock = live ? teamForPick(s, n) : null;

    const poolLimit = setup.membership?.league.poolLimit ?? null;
    const info = useRoundInfo(setup.membership?.leagueId, Boolean(s.themes));
    /** Everyone this team can't get: drafted, from a school it already has when the league allows one of each, or someone who doesn't fit the round. */
    const offLimits = useCallback(
        (teamId: number, picks: DraftPick[], order: number[] = s.themeOrder ?? []) => {
            const gone = new Set(picks.map((p) => p.gymnastId));
            const ids = new Set(picks.flatMap((p) => (p.teamId === teamId ? p.gymnastId : [])));
            const team = pool.filter((g) => ids.has(g.id));
            for (const g of pool) if (schoolmate(poolLimit, g, team)) gone.add(g.id);
            if (teamId === myTeamId) for (const id of onOtherTeams(myPool)) gone.add(id);
            const rule = everyTeam && ruleFor(everyTeam, pool, picks, s.teams, teamId, s.rounds);
            if (rule) for (const g of pool) if (!rule.ok(g.id)) gone.add(g.id);
            const theme = themeAt({ ...s, themeOrder: order }, picks.length)?.t;
            const fits = theme && openTo(theme, info?.fits ?? null, pool.filter((g) => !gone.has(g.id)));
            if (fits) for (const g of pool) if (!fits.has(g.id)) gone.add(g.id);
            return gone;
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [pool, poolLimit, myPool, myTeamId, s.themes, s.themeOrder, s.teams, s.rounds, info, everyTeam]
    );

    /** Who the site would pick for a team right now. Practice teams vary a little so drafts don't all look alike. */
    const autoChoice = useCallback(
        (teamId: number, gone: Set<number>, list: number[]): number | null => {
            if (teamId === myTeamId) return bestAvailable(list, byAverage, gone);
            const top = statsHidden ? [] : gymcordRanked.filter((id) => !gone.has(id)).slice(0, 5);
            return top.length > 0 ? top[Math.floor(Math.random() * top.length)] : bestAvailable([], byAverage, gone);
        },
        [byAverage, gymcordRanked, myTeamId, statsHidden]
    );

    /** This turn's spin, for a team that's about to pick. The one it has already counts. */
    const spinFor = useCallback(
        (teamId: number, at: number, picks: DraftPick[], order?: number[], press?: Press | null, hold?: number) => {
            const wheel = wheelAt({ ...s, themeOrder: order ?? s.themeOrder }, at);
            if (!wheel) return null;
            if (s.spin?.n === at) return s.spin;
            const gone = offLimits(teamId, picks, order);
            return practiceSpin(wheel, at, teamId, pool.filter((g) => !gone.has(g.id)), s.readyOnly ?? true, press, hold);
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [s.wheel, s.readyOnly, s.spin, s.themes, s.themeOrder, s.teams, offLimits, pool]
    );
    const drawTheme = (at: number, order: number[], press?: Press | null, hold?: number) => {
        const { won, ...spun } = letGo(press ?? pressWheel(rowsLeft({ ...s, themeOrder: order }, at), s.themesOwn), hold);
        return { row: won, spun };
    };
    /** Spin is pressed: the turn it's for, with what's on the wheel. Like in a real draft, pressing again gets the same one. */
    const pressed = useRef<(Press & { key: string; at: number }) | null>(null);
    const pressFor = (theme: boolean) => (pressed.current?.key === `${n}:${theme}` ? pressed.current : null);
    /** Everyone a team can't get this turn, with everyone the spin leaves out. */
    const goneAfter = (spin: ReturnType<typeof spinFor>, gone: Set<number>) => {
        if (!spin) return gone;
        const can = new Set(onWheel(pool.filter((g) => g.team.id === spin.schoolId && !gone.has(g.id)), s.readyOnly ?? true).map((g) => g.id));
        return new Set(pool.flatMap((g) => (can.has(g.id) ? [] : g.id)));
    };

    // Whoever is on the clock: practice teams pick after a moment, you get the full clock.
    useEffect(() => {
        if (!live || s.endsAt == null || !onClock) return;
        const mine = onClock.id === myTeamId;
        const wait = !mine ? 1400 + Math.random() * 1200 : s.autopick ? 900 : s.endsAt - Date.now();
        // Everyone watches a spin before the site goes on: the round's theme, or a gymnast.
        const watch = !(mine && !s.autopick) && (s.themeSpin?.n === n || (s.spin?.gymnastId != null && s.spin.n === n - 1));
        const id = window.setTimeout(() => {
            if (unspun(s, n)) return dispatch({ type: 'theme', ...drawTheme(n, s.themeOrder ?? [], pressFor(true)), at: Date.now() });
            const spin = spinFor(onClock.id, n, s.picks, undefined, mine ? pressFor(false) : null);
            if (spin?.gymnastId != null) return dispatch({ type: 'spin', spin, auto: mine, at: Date.now() });
            const g = autoChoice(onClock.id, goneAfter(spin, offLimits(onClock.id, s.picks)), s.list);
            if (g != null) dispatch({ type: 'pick', n, gymnastId: g, auto: mine, at: Date.now() });
        }, Math.max(0, wait + (watch ? TURN_MS + LANDED_MS : 0)));
        return () => window.clearTimeout(id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
        // The list is read when the timer is set, so changing it resets only the wait that's left.
    }, [live, s.endsAt, onClock, myTeamId, s.autopick, s.picks, s.list, s.themeOrder, n, autoChoice, offLimits, spinFor]);

    function skipAhead() {
        const picks: DraftPick[] = [];
        const order = [...(s.themeOrder ?? [])];
        for (let i = n; i < totalPicks(s); i++) {
            const t = teamForPick(s, i);
            if (t.id === myTeamId && !s.autopick) break;
            if (unspun({ ...s, themeOrder: order }, i)) order.push(drawTheme(i, order).row);
            const spin = spinFor(t.id, i, [...s.picks, ...picks], order);
            const g = spin?.gymnastId ?? autoChoice(t.id, goneAfter(spin, offLimits(t.id, [...s.picks, ...picks], order)), s.list);
            if (g == null) break;
            picks.push({ teamId: t.id, gymnastId: g, auto: t.id === myTeamId });
        }
        dispatch({ type: 'pickMany', picks, themeOrder: order, at: Date.now() });
    }

    const draft: PracticeControls = {
        s,
        practice: true,
        busy: false,
        offline: false,
        here: null,
        autopickers: new Set(s.autopick ? [myTeamId] : []),
        settings: (patch) => dispatch({ type: 'settings', patch }),
        start: () => {
            pressed.current = null;
            dispatch({ type: 'start', at: Date.now(), teams: s.random ? shuffled(s.teams) : s.teams });
        },
        pick: async (gymnastId) => {
            dispatch({ type: 'pick', n, gymnastId, auto: false, at: Date.now() });
            return true;
        },
        hold: async (theme) => {
            if (theme !== unspun(s, n)) return null;
            if (!pressFor(theme)) {
                const gone = offLimits(myTeamId, s.picks);
                const wheel = wheelAt(s, n);
                const on = theme ? rowsLeft(s, n) : wheel ? wheelChoices(wheel, pool.filter((g) => !gone.has(g.id)), s.readyOnly ?? true) : [];
                if (on.length === 0) return null;
                pressed.current = { ...pressWheel(on, theme && s.themesOwn), key: `${n}:${theme}`, at: Date.now() };
                dispatch({ type: 'hold' });
            }
            return { ring: pressed.current!.ring, ago: Date.now() - pressed.current!.at };
        },
        letGo: async (theme, hold) => {
            const press = pressFor(theme);
            if (theme) {
                if (!unspun(s, n)) return false;
                dispatch({ type: 'theme', ...drawTheme(n, s.themeOrder ?? [], press, hold), pressed: Boolean(press), at: Date.now() });
                return true;
            }
            const spin = spinFor(myTeamId, n, s.picks, undefined, press, hold);
            if (!spin) return false;
            dispatch({ type: 'spin', spin, auto: false, pressed: Boolean(press), at: Date.now() });
            return true;
        },
        pause: () => dispatch({ type: 'pause', at: Date.now() }),
        resume: () => dispatch({ type: 'resume', at: Date.now() }),
        undo: () => dispatch({ type: 'undo' }),
        setList: (list) => dispatch({ type: 'list', list }),
        setAutopick: (on) => dispatch({ type: 'autopick', on }),
        skipAhead,
        startOver: () => dispatch({ type: 'reset', state: { ...fresh, order: s.order, random: s.random, seconds: s.seconds, wheel: s.wheel, readyOnly: s.readyOnly, teams: s.teams } })
    };
    return (
        <StatsHiddenProvider value={statsHidden}>
            <DraftRoom setup={setup} draft={draft} />
        </StatsHiddenProvider>
    );
}

/** Who this team may pick now, in a league where every team has one of each. */
function ruleFor(everyTeam: EveryTeam, pool: Gymnast[], picks: DraftPick[], teams: DraftTeam[], teamId: number, rounds: number) {
    const ids = (id: number) => picks.flatMap((p) => (p.teamId === id ? p.gymnastId : []));
    return turnOf(everyTeam, pool, new Set(picks.map((p) => p.gymnastId)), teams.map((t) => ids(t.id)), ids(teamId), rounds);
}

function DraftRoom({ setup, draft }: { setup: Setup; draft: DraftControls | PracticeControls }) {
    const { membership, pool, myPool, myTeamId, upCount, countScore, everyTeam } = setup;
    const { practice, busy } = draft;
    // In a slow draft this page only asks every 30 seconds, so it hears about someone else's spin late, and often the pick is in already.
    const others = (spin?: { teamId: number | null } | null) => Boolean(draft.s.slow && spin && spin.teamId !== myTeamId);
    const late = POLL.slow + 15_000;
    /** The spin everyone is watching. On a school wheel only until that team has picked, except in a slow draft. */
    const show = useSpinShow(draft.s.spin, draft.s.spin?.gymnastId != null || draft.s.spin?.n === draft.s.picks.length || others(draft.s.spin), others(draft.s.spin) ? late : undefined);
    /** A gymnast wheel picks right away, and a spin seen late has its pick already. The page stays at that turn until the wheel has stopped. */
    const s = useMemo(
        (): DraftState => (show && (show.spin.gymnastId != null || (show.spin.teamId !== myTeamId && draft.s.picks.length > show.spin.n)) ? { ...draft.s, phase: 'live', picks: draft.s.picks.slice(0, show.spin.n), endsAt: null, pausedMs: null } : draft.s),
        [draft.s, show, myTeamId]
    );
    const wheel = wheelAt(s, s.picks.length);
    /** The wheel leaves out injured gymnasts and anyone who sat out last season. A practice draft saved before that was a choice does. */
    const ready = Boolean(s.wheel) && (s.readyOnly ?? practice);
    /** The spin for this round's theme, before anyone in the round spins or picks. */
    const themeShow = useSpinShow(draft.s.themeSpin, !show && draft.s.themeSpin?.n === draft.s.picks.length, others(draft.s.themeSpin) ? late : undefined);
    /** Someone has to spin for the round's theme, or everyone is watching it turn. */
    const themeUp = s.phase === 'live' && (unspun(s, s.picks.length) || Boolean(themeShow));
    /** The theme of the turn that's on, once the wheel has stopped. */
    const turnTheme = s.phase === 'live' && !(themeShow && !themeShow.landed) ? themeAt(s, s.picks.length) : null;
    /** The same, but someone else's own theme says nothing about who you can pick. */
    const theme = s.themesOwn && teamForPick(s, Math.min(s.picks.length, totalPicks(s) - 1)).id !== myTeamId ? null : turnTheme;
    const info = useRoundInfo(membership?.leagueId, Boolean(s.themes), s.themes?.some((r) => r.t?.includes('injured')) ? roundOf(s, s.picks.length) : 0); // Only who's injured changes during a draft.
    const [roundsOpen, setRoundsOpen] = useState(false);
    /** A theme they tapped in the list of rounds, or 'all'. Otherwise the draft pool shows who fits the round that's on. */
    const [looking, setLooking] = useState<Round | 'all' | null>(null);
    const { user } = useAuth();
    const toast = useToast();
    const statsHidden = useStatsHidden();
    const poolLimit = membership?.league.poolLimit ?? null;
    const season = useSeason();
    const phone = useMediaQuery(MOBILE_QUERY);
    const wide = useMediaQuery('(min-width: 1100px)');
    const [chosenTab, setTab] = useKept<Tab>('tab', 'pick', oneOf('pick', 'board', 'list', 'teams'));
    /** On a computer the draft list or a team stays open beside the draft pool. */
    const [chosenSide, setSide] = useKept<'list' | 'teams'>('side', 'list', oneOf('list', 'teams'));
    // On a gymnast wheel there's nothing to choose, so nobody needs a draft list.
    const noList = listless(s);
    const side = noList ? 'teams' : chosenSide;
    const timeLeft = useDraftTimeLeft(s);
    const [selected, setSelected] = useState<Gymnast | null>(null);
    const [sheet, setSheet] = useState<Gymnast | null>(null);
    /** Something that affects everyone, waiting for a second tap at the bottom of the screen. */
    const [ask, setAsk] = useState<{ kind: 'undo' | 'cancel' | 'autopick' } | { kind: 'clear' | 'dropPaste'; go: () => void } | null>(null);
    /** Working on your draft list before the draft starts. */
    const [prepping, setPrepping] = useState(false);
    /** The host's spec link pop-up. */
    const [specLink, setSpecLink] = useState(false);
    const [changingTime, setChangingTime] = useState(false);
    /** Just put on your draft list: her spot shows at the bottom for a moment, to change it. */
    const [added, setAdded] = useState<Gymnast | null>(null);
    /** Names pasted but not added yet, kept while you look at another tab or pick on your turn. */
    const [pasteText, setPasteText] = useState('');
    const addedRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!added) return;
        // It covers part of the list, so it goes by itself, but never while you're typing in it.
        const timer = setInterval(() => !addedRef.current?.contains(document.activeElement) && setAdded(null), 8000);
        return () => clearInterval(timer);
    }, [added]);
    const prep = s.phase === 'lobby' && prepping;
    const sound = useTurnSound();
    const pinRef = useRef<HTMLDivElement>(null);
    const markRef = useRef<HTMLDivElement>(null);
    const { small, listTop } = usePinned(pinRef, markRef, s.phase === 'live' || prep);
    /** The event and filters picked in the draft pool, for after your turn. */
    const poolView = useKeptRef('pool', { ...START_VIEW }, (v) => ['all', ...EVENTS].includes(v?.event) && sameShape(v.more, START_VIEW.more));
    /** How far down you were on each tab, for when you come back to it. */
    const places = useRef<Partial<Record<Tab, number>>>({});
    // A host who isn't playing watches and runs the draft without a team.
    const playing = s.teams.some((t) => t.id === myTeamId);
    const beside = wide && playing;
    const tab: Tab = beside && chosenTab !== 'board' ? 'pick' : chosenTab;
    const [teamsView, setTeamsView] = useState<'team' | 'side'>('team');
    const choice = usePotentialChoice(poolLimit, pool);
    const [viewTeam, setViewTeam] = useState(playing ? myTeamId : s.teams[0]?.id ?? 0);

    // At the end of a draft of aliases, the picks turn into gymnasts, and those aren't in the pool.
    const everyPick = s.phase === 'done' ? setup.everyone : pool;
    const byId = useMemo(() => new Map(everyPick.map((g) => [g.id, g])), [everyPick]);
    const taken = useMemo(() => new Map(s.picks.map((p) => [p.gymnastId, p.teamId])), [s.picks]);
    const gymcordRanked = useMemo(() => gymcordList((id) => byId.has(id) && !isHurt(byId.get(id)!) && inPool(byId.get(id)!, myPool)), [byId, myPool]);

    const teamById = useMemo(() => new Map(s.teams.map((t) => [t.id, t])), [s.teams]);
    const draftedBy = useMemo(() => new Map(s.picks.map((p) => [p.gymnastId, p.teamId === myTeamId ? 'you' : teamById.get(p.teamId)?.name ?? 'another team'])), [s.picks, teamById, myTeamId]);
    const listIds = useMemo(() => new Set(s.list), [s.list]);

    const n = s.picks.length;
    const newPick = useWentUp(n);
    const live = s.phase === 'live';
    const paused = live && s.pausedMs != null;
    const onClock = live ? teamForPick(s, n) : null;
    const myTurn = onClock?.id === myTeamId;
    const until = live ? picksUntil(s, myTeamId) : null;
    /** The school whoever is up has spun, once the wheel has stopped. */
    const spun = wheel === 'school' && live && s.spin?.n === n && (!show || show.landed) ? s.spin : null;
    const mySchool = myTurn && spun && !themeUp ? pool.find((g) => g.team.id === spun.schoolId)?.team ?? null : null;
    /** Who the wheel landed on, while it shows her. */
    const won = wheel === 'gymnast' && show?.landed ? pool.find((g) => g.id === show.spin.gymnastId) : undefined;
    /** Your turn, and you haven't spun yet or are watching it turn. */
    const mySpin = Boolean(wheel) && !themeUp && myTurn && !paused && !s.autopick && !(mySchool && !show);
    /** You're first in this round, and its theme hasn't been spun. */
    const myThemeSpin = themeUp && myTurn && !paused && !s.autopick;
    /** You can pick someone now. On a wheelie draft, that's after your spin. */
    const picking = myTurn && !paused && !themeUp && (!wheel || (mySchool !== null && !show));
    const isHost = !membership || withHostOverride(membership.id, membership.league.commissionerId === user?.id || user?.role === 'admin');

    /** The two sides of a Versus league, yours first. */
    const sideTeams = useMemo(() => {
        const g = leagueGroups(membership?.league, s.teams.map((t) => ({ memberId: t.id, ownerName: t.name, group: t.group ?? null })));
        if (g.format !== 'versus') return [];
        return g.groups
            .map(({ id, name }) => ({ id, name, mine: g.of[myTeamId] === id, teams: s.teams.filter((t) => g.of[t.id] === id) }))
            .filter((x) => x.teams.length > 0)
            .sort((a, b) => Number(b.mine) - Number(a.mine));
    }, [s.teams, membership?.league, myTeamId]);

    /** "with Dana" or "Sun" for each team in a Duel or Versus league that has a partner or a side. */
    const withWhom = useMemo(() => {
        const ts = s.teams.map((t) => ({ memberId: t.id, ownerName: t.id === myTeamId ? 'you' : t.name, group: t.group ?? null }));
        const g = leagueGroups(membership?.league, ts);
        return new Map(ts.flatMap((t) => [[t.memberId, groupLabel(g, ts, t.memberId)] as const]));
    }, [s.teams, membership?.league, myTeamId]);
    const myGroup = playing && withWhom.get(myTeamId) ? teamById.get(myTeamId)?.group : null;
    const partner = myGroup != null && membership?.league.format === 'duel' ? s.teams.find((t) => t.id !== myTeamId && t.group === myGroup) : undefined;
    const groupLine = partner ? (
        <>
            Your partner is <strong>{partner.name}</strong>
        </>
    ) : myGroup != null ? (
        <>
            You’re on <strong>{withWhom.get(myTeamId)}</strong>
        </>
    ) : null;
    const hasGroups = [...withWhom.values()].some(Boolean);
    const teamOptions = useMemo(() => {
        // Partners and sides sit together, yours first.
        const place = (t: DraftTeam) => (t.id === myTeamId ? -2 : myGroup != null && t.group === myGroup ? -1 : withWhom.get(t.id) ? t.group! : Number.MAX_SAFE_INTEGER);
        const ordered = hasGroups ? [...s.teams].sort((a, b) => place(a) - place(b)) : s.teams;
        return ordered.map((t) => ({
            value: String(t.id),
            label: [t.id === myTeamId && t.name !== 'You' ? `${t.name} (you)` : t.name, withWhom.get(t.id)].filter(Boolean).join(' \u00b7 ')
        }));
    }, [s.teams, withWhom, hasGroups, myTeamId, myGroup]);

    // If someone else drafts the gymnast you were looking at, clear her.
    useEffect(() => {
        if (selected && taken.has(selected.id)) setSelected(null);
    }, [selected, taken]);

    // What you were asked about may be out of date once someone picks or the draft pauses. Pausing still makes sense after a pick.
    useEffect(() => setAsk((a) => (a?.kind === 'undo' || a?.kind === 'cancel' ? null : a)), [n, paused]);

    // Missed turns can turn it on while you're being asked.
    useEffect(() => {
        if (s.autopick) setAsk((a) => (a?.kind === 'autopick' ? null : a));
    }, [s.autopick]);

    // Only one thing at a time fits at the bottom of the screen.
    useEffect(() => {
        if (selected) setAsk(null);
    }, [selected]);

    // The bar at the bottom is for confirming a pick, so it goes when your turn does.
    useEffect(() => {
        if (playing && !myTurn) setSelected(null);
    }, [playing, myTurn]);

    // Your turn: play a sound, buzz the phone, bring up gymnasts to pick from, and say so in the browser tab.
    // With two picks in a row, each one gets its own.
    // Someone opening a slow draft from Discord knows it's their turn, so only a turn that starts while they're here makes a sound.
    const announced = useRef<number | null>(s.slow && myTurn ? n : null);
    useEffect(() => {
        const now = myTurn && !paused;
        if (now && announced.current !== n && !s.autopick) {
            setLooking(null);
            // You can pick from your draft list too, so don't take it away mid-drag.
            setTab((t) => (t === 'list' && !wheel && !themeUp ? t : 'pick'));
            sound.play();
            navigator.vibrate?.(200);
        }
        announced.current = now ? n : null;
        if (!now) return;
        const title = document.title;
        document.title = `Your ${wheel || themeUp ? 'spin' : 'pick'}! · Gymcord`;
        return () => {
            document.title = title;
        };
    }, [myTurn, n, paused, s.autopick, sound.play, wheel, themeUp]);

    /** She's on the team as soon as the wheel stops, while the page is still at her turn. */
    const teamPicks = show?.landed ? draft.s.picks : s.picks;
    const rosterOf = useCallback((id: number) => teamPicks.flatMap((p) => (p.teamId === id ? byId.get(p.gymnastId) ?? [] : [])), [teamPicks, byId]);

    /** The sides with everyone on them. None while stats are hidden. */
    const sides = useMemo<Side[]>(
        () => (statsHidden ? [] : sideTeams.map((x) => ({ ...x, teams: x.teams.map((team) => ({ team, roster: rosterOf(team.id), name: team.id === myTeamId ? 'You' : team.name })) }))),
        [sideTeams, statsHidden, rosterOf, myTeamId]
    );

    const myPicks = useMemo(() => rosterOf(myTeamId), [rosterOf, myTeamId]);
    /** What you can pick in a league where every team has one of each. Null is anyone. */
    const myRule = useMemo(() => (everyTeam && playing && s.phase === 'live' ? ruleFor(everyTeam, pool, s.picks, s.teams, myTeamId, s.rounds) : null), [everyTeam, playing, s.phase, pool, s.picks, s.teams, myTeamId, s.rounds]);
    const needs = useMemo(() => (everyTeam && playing && s.phase === 'live' ? missing(everyTeam, myPicks) : []), [everyTeam, playing, s.phase, myPicks]);
    /** The need whose gymnasts are showing, and whether all needs show. */
    const [pickedNeed, setNeed] = useState<string | null>(null);
    const [allNeeds, setAllNeeds] = useState(false);
    const shownNeed = pickedNeed && needs.includes(pickedNeed) ? pickedNeed : null;
    const picksLeft = s.rounds - myPicks.length;
    const forced = Boolean(myRule?.forced) && needs.length > 0;
    const onlyThese = useMemo(() => {
        if (!everyTeam || !(shownNeed || forced)) return undefined;
        const bit = shownNeed ? 1 << everyTeam.kinds.indexOf(shownNeed) : 0;
        return (g: Gymnast) => (!bit || Boolean(fitsOf(everyTeam, g.id) & bit)) && (!forced || myRule!.ok(g.id));
    }, [everyTeam, shownNeed, forced, myRule]);
    /** Everyone the wheel can land on for you. */
    const wheelPool = useMemo(() => {
        if (!wheel) return [];
        const others = onOtherTeams(myPool);
        const mine = s.picks.flatMap((p) => (p.teamId === myTeamId ? byId.get(p.gymnastId) ?? [] : []));
        const free = pool.filter((g) => !taken.has(g.id) && !others.has(g.id) && !schoolmate(poolLimit, g, mine));
        const fits = openTo(theme?.t, info?.fits ?? null, free);
        return onWheel(fits ? free.filter((g) => fits.has(g.id)) : free, ready);
    }, [wheel, ready, pool, myPool, taken, poolLimit, s.picks, myTeamId, byId, theme, info]);
    /** Everyone you can pick in this round, or null for anyone: no theme, or nobody who fits is left for you. */
    const roundFits = useMemo(() => {
        if (!theme?.t) return null;
        const others = onOtherTeams(myPool);
        const mine = s.picks.flatMap((p) => (p.teamId === myTeamId ? byId.get(p.gymnastId) ?? [] : []));
        return openTo(theme.t, info?.fits ?? null, pool.filter((g) => !taken.has(g.id) && !others.has(g.id) && !schoolmate(poolLimit, g, mine)));
    }, [theme, info, pool, myPool, taken, poolLimit, s.picks, myTeamId, byId]);
    const themeItems = useMemo(() => {
        const rows = themeShow ? themeShow.spin.options : rowsLeft(s, s.picks.length);
        return themeUp ? rows.map((i) => themeItem(i, roundName(s.themes?.[i]))) : [];
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [themeUp, themeShow?.spin.n, s.themes, s.themeOrder, s.picks.length]);
    const wheelItems = useMemo(() => {
        if (wheel === 'gymnast') {
            // Someone else's wheel can have her on it when yours doesn't, in a league with one gymnast per school.
            const hers = show && !wheelPool.some((g) => g.id === show.spin.gymnastId) ? pool.filter((g) => g.id === show.spin.gymnastId) : [];
            return [...wheelPool, ...hers].map(gymnastItem);
        }
        // The spin says which schools were on it. Its order has to be the one the page shows before it.
        const on = show ? new Set(show.spin.options) : null;
        return schoolsOf(on ? pool.filter((g) => on.has(g.team.id)) : wheelPool).map(schoolItem);
    }, [wheel, wheelPool, pool, show]);
    /** Holding the wheel: what was on the clock when they pressed (ms). It waits until they've let go. */
    const [holding, setHolding] = useState<number | null>(null);
    const endsAt = useRef(s.endsAt);
    endsAt.current = s.endsAt;
    const onHolding = useCallback((on: boolean) => setHolding(on && endsAt.current != null ? Math.max(0, endsAt.current - Date.now()) : null), []);
    const themeOf = useCallback((i: number) => themeItem(i, roundName(s.themes?.[i])), [s.themes]);
    const wheelItemOf = useCallback(
        (id: number) => {
            if (wheel === 'gymnast') return byId.has(id) ? gymnastItem(byId.get(id)!) : undefined;
            const team = pool.find((g) => g.team.id === id)?.team;
            return team && schoolItem(team);
        },
        [wheel, byId, pool]
    );
    /** Looking through the draft pool under the wheel. */
    const [browsing, setBrowsing] = useState(false);
    /** Schools you can't pick from any more, in a league with one gymnast per school. */
    const fullSchools = useMemo(() => new Set(oneEach(poolLimit) ? myPicks.map((g) => g.team.id) : []), [poolLimit, myPicks]);
    /** Everyone on your draft list you could still pick. */
    const myOpenList = useMemo(() => s.list.filter((id) => byId.has(id) && !taken.has(id) && !fullSchools.has(byId.get(id)!.team.id)), [s.list, byId, taken, fullSchools]);

    // What each gymnast on your list would do for your team. Phones show her scores there instead.
    const canHelp = beside && live && !statsHidden;
    const [wanted, setWanted] = useState(helpWanted);
    const helping = canHelp && wanted && s.list.length > 0;
    const clubHighs = useClubHighs(helping);
    const byClub = choice.by === 'club';
    const [regular, setRegular] = useState<Set<string> | null>(null);
    useEffect(() => {
        if (!helping || byClub || regular) return;
        let cancelled = false;
        api.eventsWithScores(LEAST_SCORES).then(
            (r) => !cancelled && setRegular(r),
            () => !cancelled && toast('That didn’t load. Click the sparkle off and on to try again.', 'warning')
        );
        return () => {
            cancelled = true;
        };
    }, [helping, byClub, regular, toast]);
    const canScore = useMemo(() => (regular ? contributors(setup.everyone, regular) : null), [regular, setup.everyone]);
    const helpFor = useMemo(
        () =>
            helping && (byClub || canScore)
                ? pickHelp(s.list.flatMap((id) => byId.get(id) ?? []), myPicks, {
                      countScore,
                      by: choice.by,
                      scores: choice.scores,
                      level10: (id) => (clubHighs.get(id)?.level === '10' ? clubHighs.get(id)!.aa : null),
                      canScore: byClub ? null : canScore
                  })
                : null,
        [helping, byClub, canScore, s.list, byId, myPicks, countScore, choice.by, choice.scores, clubHighs]
    );

    // A little celebration. Once per team, or at the end of each practice draft.
    const wasLive = useRef(false);
    useEffect(() => {
        if (s.phase === 'live') wasLive.current = true;
        if (s.phase !== 'done' || !playing) return;
        if (practice ? !wasLive.current : tipSeen(`draft-confetti:${myTeamId}`)) return;
        if (!practice) markTipSeen(`draft-confetti:${myTeamId}`);
        wasLive.current = false;
        const me = teamById.get(myTeamId);
        launchConfetti({ colors: ['#ffffff', me?.color1, me?.color2].filter((c): c is string => Boolean(c)), duration: 1500 }).catch(() => {});
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [s.phase]);

    // With the card small, each tab opens where you left it, or at its top. Otherwise the page stays put.
    const shownTab = useRef(tab);
    useLayoutEffect(() => {
        if (shownTab.current === tab) return;
        shownTab.current = tab;
        // On a short laptop screen the card leaves no room for the list, so on your turn go straight to it.
        const toList = tab === 'list' && myTurn && !phone && window.innerHeight < 760;
        if (small || toList) window.scrollTo(0, Math.max(places.current[tab] ?? 0, listTop()));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tab]);
    function openTab(t: Tab) {
        if (beside && (t === 'list' || t === 'teams')) {
            setSide(t);
            if (tab === 'board') setTab('pick');
            return;
        }
        places.current[tab] = window.scrollY;
        // Tapping the tab you're on goes back to its top.
        if (t === tab && small) window.scrollTo(0, listTop());
        setTab(t);
    }

    function toggleList(g: Gymnast) {
        const on = s.list.includes(g.id);
        setAdded(on ? null : g);
        draft.setList(on ? s.list.filter((id) => id !== g.id) : [...s.list, g.id]);
    }

    async function pick(g: Gymnast) {
        if (mySchool && g.team.id !== mySchool.id) {
            toast(`The wheel landed on ${mySchool.shortName}. Pick someone from there.`, 'warning');
            return;
        }
        if (roundFits && !roundFits.has(g.id)) {
            toast(`${g.firstName} ${g.lastName} doesn’t fit ${s.themesOwn ? 'your' : 'this round’s'} theme: ${roundName(theme)}`, 'warning');
            return;
        }
        const clash = onClock && schoolClash(poolLimit, rosterOf(onClock.id), [g]);
        if (clash) {
            toast(clash, 'warning');
            return;
        }
        const rule = everyTeam && onClock && ruleFor(everyTeam, pool, s.picks, s.teams, onClock.id, s.rounds);
        if (rule && !rule.ok(g.id)) {
            toast(rule.why(g.id), 'warning');
            return;
        }
        if (!(await draft.pick(g.id))) return;
        setSelected(null);
        setSheet((cur) => (cur?.id === g.id ? null : cur));
    }

    function askFirst(next: NonNullable<typeof ask>) {
        setSelected(null);
        setAsk(next);
    }

    function startOver() {
        setSelected(null);
        setTab('pick');
        if ('startOver' in draft) draft.startOver();
        window.scrollTo(0, 0);
    }

    const back = membership ? (
        // During the draft, the Draft tab only leads back here. League info has the menu to everything else.
        <Link to={`/leagues/${membership.id}${!practice && s.phase === 'live' ? '/info' : ''}`} className="ld-back">
            ‹ {membership.league.name}
        </Link>
    ) : (
        <Link to="/" className="ld-back">
            ‹ Gymcord Fantasy
        </Link>
    );

    if (s.phase === 'lobby' && !prep) {
        return (
            <main className="page ld">
                {back}
                <Lobby
                    noWheel={everyTeam !== null || statsHidden === 'aliases'}
                    myTeamId={myTeamId}
                    isHost={isHost}
                    byId={byId}
                    poolLimit={poolLimit}
                    draft={draft}
                    playing={playing}
                    withWhom={withWhom}
                    drawn={practice || !membership || membership.league.format === 'solo' ? null : membership.league.format === 'versus' ? 'a side' : 'a partner'}
                    onUseGymcord={() => draft.setList(gymcordRanked)}
                    onEditList={() => {
                        setTab('pick');
                        setSide('list');
                        setPrepping(true);
                        window.scrollTo(0, 0);
                    }}
                    onStart={() => {
                        draft.start();
                        window.scrollTo(0, 0);
                    }}
                />
            </main>
        );
    }

    const totals = statsHidden ? null : teamTotals(s.teams.map((t) => t.id), rosterOf, countScore, choice.scores, s.phase === 'done');
    const totalsBar = totals && <TotalsBar choice={choice} countScore={countScore} />;
    const boardView = phone ? (
        <>
            {totals && <TeamTotals teams={s.teams} totals={totals} myTeamId={myTeamId}>{totalsBar}</TeamTotals>}
            <PickLog s={s} byId={byId} myTeamId={myTeamId} onOpen={setSheet} />
        </>
    ) : (
        <>
            {totalsBar}
            <Board s={s} byId={byId} myTeamId={myTeamId} totals={totals} onOpen={setSheet} />
        </>
    );
    const teams = (top?: ReactNode) => <TeamPanel top={top} s={{ ...s, picks: teamPicks }} byId={byId} teamId={viewTeam} upCount={upCount} countScore={countScore} choice={choice} options={teamOptions} withWhom={hasGroups} everyTeam={everyTeam} onTeam={setViewTeam} onOpen={setSheet} />;
    const teamView = <TeamView sides={sides} view={teamsView} onView={setTeamsView} myTeamId={myTeamId} playing={playing} teamId={viewTeam} rounds={s.rounds} countScore={countScore} choice={choice} onTeam={setViewTeam} team={teams} />;

    if (s.phase === 'done') {
        const sheetEl = sheet && <GymnastSheet gymnast={sheet} season={season.season} onClose={() => setSheet(null)} />;
        return (
            <main className="page ld">
                {back}
                <section className="tr-card ld-done">
                    <div className="ld-done__say">
                        <span className="tr-kicker">{practice ? 'Practice draft' : s.slow ? 'Slow draft' : 'Live draft'}</span>
                        <h1 className="tr-title">Draft finished</h1>
                        <p className="tr-meta">
                            All {totalPicks(s)} picks are in. {practice ? 'This was practice, so no real rosters changed.' : playing ? 'Your team is ready.' : 'Every team is set.'}
                        </p>
                        {groupLine && !(playing && sides.length > 1) && <p className="ld-group">{groupLine}</p>}
                        <div className="ld-actions">
                            {practice && <Button onClick={startOver}>Draft again</Button>}
                            {!practice && membership && playing && (
                                <Link to={`/leagues/${membership.id}/lineups`} className="gds-button gds-button--primary">
                                    Set your Week 1 lineup
                                </Link>
                            )}
                            {practice && membership && (
                                <Link to={`/leagues/${membership.id}`} className="gds-button gds-button--secondary">
                                    Back to league
                                </Link>
                            )}
                        </div>
                    </div>
                    {playing && !statsHidden && s.teams.length > 1 && <DraftReport onOpen={setSheet} names={{ kicker: practice && membership ? 'Practice draft' : undefined, league: membership?.league.name ?? 'Practice draft', team: membership?.teamName ?? 'My team' }} teams={s.teams} roster={rosterOf} teamId={myTeamId} countScore={countScore} poolLimit={poolLimit} choice={choice} sides={sides} />}
                </section>
                {/* The key keeps this from reusing the pinned card's element, which has a set height. */}
                <div key="finish" className="ld-finish">
                    <details className="tr-card ld-fold">
                        <summary>
                            <h2 className="tr-h2">{viewTeam === myTeamId ? 'Your team' : teamById.get(viewTeam)?.name}</h2>
                            <span>{rosterOf(viewTeam).length} gymnasts</span>
                        </summary>
                        <div className={`ld-teampick${hasGroups ? ' ld-teampick--with' : ''}`}>
                            <Dropdown options={teamOptions} value={String(viewTeam)} onChange={(v) => setViewTeam(Number(v))} />
                        </div>
                        <TeamWall gymnasts={rosterOf(viewTeam)} onOpen={setSheet} />
                    </details>
                    <details className="tr-card ld-fold">
                        <summary>
                            <h2 className="tr-h2">Draft board</h2>
                            <span>{totalPicks(s)} picks</span>
                        </summary>
                        <div className="ld-foldbody">{boardView}</div>
                    </details>
                </div>
                {sheetEl}
            </main>
        );
    }

    const last = n > 0 ? s.picks[n - 1] : null;
    const lastWheel = n > 0 ? wheelAt(s, n - 1) : null;
    const lastG = last && byId.get(last.gymnastId);
    const lastTeam = last && teamById.get(last.teamId);
    const lastLine =
        last && lastG && lastTeam ? (
            last.auto && !practice && last.teamId === myTeamId ? (
                `Time ran out. You got ${lastG.firstName} ${lastG.lastName}`
            ) : (
                <span key={n} className={`ld-news${newPick && last.teamId === myTeamId ? ' ld-settle' : ''}`}>
                    <TeamBadge color1={lastTeam.color1} color2={lastTeam.color2} size="sm" />
                    {last.teamId === myTeamId ? (
                        <span>{lastWheel === 'gymnast' ? 'You got' : 'You just picked'}</span>
                    ) : (
                        <>
                            <span className="ld-news__who">{lastTeam.name}</span> <span>{lastWheel === 'gymnast' || (last.auto && !practice) ? 'got' : 'picked'}</span>
                        </>
                    )}
                    <SchoolLogo team={lastG.team} size={18} />
                    <strong>
                        {lastG.firstName} {lastG.lastName}
                    </strong>
                    {last.auto && !practice && (
                        <span className="ld-next__auto" title="Picked by the site">
                            <MagicWandIcon size={14} />
                        </span>
                    )}
                </span>
            )
        ) : null;
    /** Someone else spun: a small wheel while it turns, then their school. */
    const spunSchool = spun && pool.find((g) => g.team.id === spun.schoolId)?.team;
    const spinLine = onClock && (
        <span className="ld-news">
            <TeamBadge color1={onClock.color1} color2={onClock.color2} size="sm" />
            <span className="ld-news__who">{onClock.name}</span>
            {spunSchool ? (
                <>
                    <span>spun</span>
                    <SchoolLogo team={spunSchool} size={18} />
                    <strong>{spunSchool.shortName}</strong>
                </>
            ) : (
                <>
                    <span>is spinning</span>
                    {!(wheel === 'gymnast' && tab === 'pick') && <MiniWheel />}
                </>
            )}
        </span>
    );
    /** Everyone spins for their own theme: whether this turn's was the only one left, and what the card says to you. */
    const lastOwn = Boolean(s.themesOwn) && !themeShow && s.picks.length >= totalPicks(s) - s.teams.length;
    const ownLeft = s.themesOwn && playing ? rowsLeft(s, n).length : 0;
    const mineLeft = s.themesOwn && playing ? (s.themes?.length ?? 0) - ownRows(s, myTeamId, n).length : 0;
    const leftSay = mineLeft === 0 ? 'No themes left on your wheel' : mineLeft === 1 && !myTurn ? '1 theme left for you' : `${myTurn ? ownLeft : mineLeft} themes left on your wheel`;
    const ownSay = !s.themesOwn || !playing || prep || !live ? undefined : !myTurn || (themeUp && !themeShow) ? leftSay : !theme ? 'Here it goes' : theme.t && (roundFits || !info) ? 'Pick anyone who fits' : theme.t ? 'Nobody left fits, so you can pick anyone' : mineLeft === 0 ? 'No themes left on your wheel' : `${mineLeft} ${mineLeft === 1 ? 'theme' : 'themes'} left on your wheel`;
    /** On your turn that line says it all, so the news below stays for screen readers only. */
    const ownTurn = Boolean(ownSay) && myTurn && !paused && !s.autopick && !draft.offline;
    /** Someone else is spinning for the round's theme, or for their own. */
    const themeNews = onClock && (
        <span className="ld-news">
            <TeamBadge color1={onClock.color1} color2={onClock.color2} size="sm" />
            <span className="ld-news__who">{onClock.name}</span>
            <span>{themeShow?.landed || (s.themesOwn && turnTheme) ? (lastOwn ? 'has one theme left:' : 'spun') : 'is spinning for ' + (s.themesOwn ? 'a' : 'the') + ' theme'}</span>
            {themeShow?.landed || (s.themesOwn && turnTheme) ? <strong>{roundName(turnTheme)}</strong> : <MiniWheel />}
        </span>
    );
    const boardButton = beside && !prep && (
        <button type="button" className={`ld-boardbtn${tab === 'board' ? ' on' : ''}`} aria-pressed={tab === 'board'} onClick={() => openTab(tab === 'board' ? 'pick' : 'board')}>
            <DraftIcon name="board" />
            Draft board
        </button>
    );
    const lastName = lastG ? `${lastG.firstName} ${lastG.lastName}` : 'The gymnast';
    /** What autopick covers in the whole draft, not only this round: a wheel for anything else than gymnasts still needs your list. */
    const autoWheel: Wheel | null = noList ? 'gymnast' : s.wheel || s.themesOwn ? 'school' : null;
    const askBar = ask && {
        undo: {
            title: 'Undo the last pick?',
            text: `${lastName} goes back to the draft pool. The draft pauses, and ${last?.teamId === myTeamId ? 'you pick' : `${lastTeam?.name ?? 'the team'} picks`} again${s.spin?.n === n - 1 ? ' from the same school' : ''}.`,
            no: 'Keep the pick',
            yes: 'Undo the pick',
            go: draft.undo
        },
        cancel: {
            title: 'Cancel this draft?',
            text: `${n === 0 ? 'Everyone goes back to waiting for the start.' : `${n === 1 ? 'The 1 pick gets' : `All ${n} picks get`} thrown out, and you can’t undo this.`} Draft lists and the draft order stay the same. The whole league will see that you canceled.`,
            no: 'Keep the draft',
            yes: n === 0 ? 'Cancel the draft' : `Throw out ${n} pick${n === 1 ? '' : 's'}`,
            go: () => void draft.cancel?.().then((ok) => ok && membership && syncDiscord(membership.leagueId))
        },
        autopick: {
            title: noList ? 'Let the site spin for you?' : 'Turn on autopick?',
            text: `${!noList && myOpenList.length === 0 ? `Your draft list is empty, so the site ${autoWheel ? 'spins and ' : ''}chooses for you` : `The site ${autopickDoes(autoWheel)}`} as soon as each of your turns starts${myTurn && !paused ? ', including this one' : ''}. You can turn this off anytime.`,
            no: noList ? 'I’ll spin' : 'I’ll pick',
            yes: noList ? 'Spin for me' : 'Turn it on',
            go: () => draft.setAutopick(true)
        },
        clear: {
            title: 'Clear your draft list?',
            text: `This takes everyone off your list. With an empty list, ${s.autopick ? 'autopick gives you' : 'if your time runs out you get'} ${siteChoice(poolLimit, statsHidden)}.`,
            no: 'Keep my list',
            yes: 'Clear list',
            go: () => ask.kind === 'clear' && ask.go()
        },
        dropPaste: {
            title: 'Remove the names you pasted?',
            text: 'They aren’t on your draft list yet.',
            no: 'Keep them',
            yes: 'Remove',
            go: () => ask.kind === 'dropPaste' && ask.go()
        }
    }[ask.kind];
    // Your top choice who's still free, ready to draft without looking for her.
    const nextUp =
        picking && !s.autopick && !draft.offline && !(beside && tab === 'pick' && side === 'list')
            ? byId.get(myOpenList.find((id) => (!mySchool || byId.get(id)?.team.id === mySchool.id) && (!myRule || myRule.ok(id)) && (!roundFits || roundFits.has(id))) ?? -1)
            : undefined;
    const turnLine = prep
        ? 'Your draft list'
        : paused
        ? 'Draft paused'
        : won
          ? `${won.firstName} ${won.lastName}`
        : myTurn
          ? s.themesOwn ? (!theme ? 'Your spin' : lastOwn ? `Last theme: ${roundName(theme)}` : `You spun ${roundName(theme)}`) : themeUp ? (themeShow?.landed ? roundName(theme) : 'Spin for the theme') : mySchool ? `You spun ${mySchool.shortName}` : wheel ? 'Your spin' : 'Your pick'
          : !playing
            ? `${onClock?.name} is up`
          : until == null
            ? 'Your team is full'
            : until === 1
              ? "You're up next"
              : `You're up in ${until} picks`;
    /** Green on your turn, and yellow right before it. */
    const turnClass = paused || prep ? '' : myTurn ? ' ld-top--you' : playing && until === 1 ? ' ld-top--next' : '';
    const leftThere = roundFits ? 'Pick someone there who fits the theme' : 'Pick anyone who’s left there';
    const newsLine = draft.offline
        ? 'Connection lost. Trying again.'
        : prep
          ? `${s.list.length === 0 ? 'Tap a bookmark to add someone.' : 'Changes save as you go.'} The draft opens here when ${s.slow ? 'it starts' : isHost ? 'you start it' : 'your league host starts it'}.`
        : paused && s.autoPaused
          ? s.teams.length === 1 ? 'The draft paused itself while you were away. Tap Resume to keep going.' : `The draft paused itself, so nobody misses a turn. ${isHost || playing ? "Tap Resume when everyone's back." : ''}`
        : won
          ? myTurn ? 'Added to your team' : `Added to ${onClock?.name}’s team`
        : ownTurn
          ? ownSay
        : !paused && !myTurn && (s.themesOwn ? turnTheme || themeShow : themeUp && themeShow)
          ? themeNews
        : wheel && !myTurn && !paused && onClock && s.spin?.n === n
          ? spinLine
        : myTurn && paused
          ? "You're next when it resumes"
          : s.autopick
            ? wheel === 'gymnast' ? 'The site spins for you.' : 'Autopick is on.'
            : myThemeSpin
              ? themeShow ? (themeShow.landed ? `This is the theme of round ${roundOf(s, n) + 1}` : 'Here it goes') : 'You’re first in this round'
            : mySpin
              ? show && !mySchool ? 'Here it goes' : mySchool ? leftThere : `${wheelItems.length} ${wheel === 'school' ? 'school' : 'gymnast'}${wheelItems.length === 1 ? '' : 's'} left on the wheel`
            : mySchool
              ? leftThere
            : lastLine ?? (myTurn ? `Tap Draft beside ${statsHidden === 'aliases' ? 'an alias' : 'a gymnast'}` : practice ? 'The other teams pick on their own.' : (s.slow || s.themesOwn) && onClock ? `${onClock.name} ${wheel || s.themesOwn ? 'hasn’t spun yet' : 'is picking now'}.` : 'The draft is on.');
    const onList = selected ? s.list.includes(selected.id) : false;

    const needLine = needs.length > 0 && !prep && (
        <div className={`et-need${forced ? ' et-need--only' : ''}`} role="group" aria-label="Your team still needs">
            <span className="et-need__say">{!forced ? 'You still need:' : picksLeft === 1 ? 'Your last pick has to fill this spot:' : `Your last ${picksLeft} picks have to fill these spots:`}</span>
            <span className="et-need__chips">
                {(allNeeds || needs.length < 5 ? needs : needs.slice(0, 3)).map((id) => (
                    <button key={id} type="button" aria-pressed={shownNeed === id} onClick={() => setNeed(shownNeed === id ? null : id)}>
                        {kindOf(id).name}
                    </button>
                ))}
                {!allNeeds && needs.length > 4 && (
                    <button type="button" aria-label={`Show ${needs.length - 3} more`} onClick={() => setAllNeeds(true)}>
                        +{needs.length - 3}
                    </button>
                )}
            </span>
        </div>
    );
    /** The theme the draft pool is showing. On your turn it's always this round's. */
    const shownTheme = picking ? theme : looking === 'all' ? null : looking ?? theme;
    const shownFits = shownTheme?.t ? (shownTheme === theme ? roundFits : info?.fits.get(shownTheme.t) ?? null) : null;
    const themePool = shownFits ? pool.filter((g) => shownFits.has(g.id) || taken.has(g.id)) : pool;
    const schoolPool = mySchool ? themePool.filter((g) => g.team.id === mySchool.id) : themePool;
    // Nobody can get anyone a gymnast wheel leaves out, unless nobody else is left. At a school, you can pick anyone.
    const shown = picking && mySchool ? schoolPool : themePool;
    const roomLimit = listless(s) && shown.some((g) => !taken.has(g.id) && inPool(g, forWheel(myPool, ready))) ? forWheel(myPool, ready) : myPool;
    const picker = (
        <FreeAgentPicker
            // A new school starts with no search or school filters, or they could hide everyone there. The score and event stay.
            key={picking && mySchool ? `spun-${n}` : picking && roundFits ? `round-${s.themesOwn ? n : roundOf(s, n)}` : 'all'}
            pool={shown}
            poolLimit={roomLimit}
            view={poolView}
            fewer={picking && Boolean(mySchool || roundFits)}
            only={onlyThese}
            held={myRule ? (g) => !myRule.ok(g.id) : undefined}
            inRoom
            drafts
            draftList={listIds}
            drafting={picking && !s.autopick}
            onSave={playing && !noList ? toggleList : undefined}
            rostered={taken}
            draftedBy={draftedBy}
            myTeam={myPicks}
            selected={new Set(selected ? [selected.id] : [])}
            onToggle={(g) => (picking && myRule && !myRule.ok(g.id) ? toast(myRule.why(g.id), 'warning') : setSelected((cur) => (cur?.id === g.id ? null : g)))}
            onOpen={setSheet}
        />
    );
    const listPanel = (
        <MyList
            compact={beside}
            helpFor={helpFor}
            helpOn={wanted}
            everyoneCounts={byClub}
            someoneOut={myPicks.some((g) => g.injuryStatus === 'long_term')}
            onHelp={canHelp ? (on) => { setWanted(on); saveHelpWanted(on); } : undefined}
            countScore={countScore}
            pasteText={pasteText}
            onPasteText={setPasteText}
            list={s.list}
            taken={taken}
            fullSchools={fullSchools}
            poolLimit={myPool}
            byId={byId}
            practice={practice}
            wheel={wheel}
            alone={s.teams.length === 1}
            missLimit={s.slow ? 'three' : 'two'}
            autopick={s.autopick}
            onAutopick={draft.setAutopick}
            onChange={draft.setList}
            onClear={(go) => askFirst({ kind: 'clear', go })}
            onDropPaste={(go) => askFirst({ kind: 'dropPaste', go })}
            onUseGymcord={() => {
                const have = new Set(s.list);
                draft.setList([...s.list, ...gymcordRanked.filter((id) => !have.has(id) && !taken.has(id))]);
            }}
            onPick={picking ? setSelected : undefined}
            fits={roundFits}
            themed={s.themes ? themesBy(s) : null}
            onOpen={setSheet}
        />
    );

    /** The clock waits while your wheel turns. */
    const turning = show ?? themeShow;
    const clock = holding != null && myTurn && s.endsAt != null && !turning ? { endsAt: null, pausedMs: holding } : turning && myTurn && s.endsAt != null ? { endsAt: null, pausedMs: s.endsAt - (turning.from + TURN_MS + LANDED_MS) } : s;
    // Her stats, with the clock and the same buttons as the bar, so a turn isn't missed while reading.
    const sheetPick = sheet && s.picks.find((p) => p.gymnastId === sheet.id);
    const sheetListed = sheet ? s.list.includes(sheet.id) : false;
    const sheetEl = sheet && (
        <GymnastSheet
            gymnast={sheet}
            season={season.season}
            onClose={() => setSheet(null)}
            top={
                <div className={`ld-sheettop${turnClass}`}>
                    <strong>{turnLine}</strong>
                    <TurnClock endsAt={clock.endsAt} pausedMs={clock.pausedMs} seconds={s.seconds} mine={myTurn} slow={s.slow} />
                </div>
            }
            actions={
                sheetPick ? (
                    <span className="ld-sheetnote">{sheetPick.teamId === myTeamId ? 'On your team' : `Drafted by ${teamById.get(sheetPick.teamId)?.name}`}</span>
                ) : playing && !noList ? (
                    <>
                        <Button variant={myTurn || sheetListed ? 'secondary' : 'primary'} onClick={() => toggleList(sheet)}>
                            {sheetListed ? 'Take off draft list' : 'Add to draft list'}
                        </Button>
                        {myTurn && !themeUp && (!roundFits || roundFits.has(sheet.id)) && (!wheel || (picking && sheet.team.id === mySchool?.id)) && (
                            <Button className="ld-arm" disabled={paused || busy} onClick={() => pick(sheet)}>
                                Draft {sheet.lastName}
                            </Button>
                        )}
                    </>
                ) : undefined
            }
        />
    );

    // On a computer the draft list and team have their own tabs above their column, and the board opens from the turn card.
    const tabs = (beside ? BESIDE_TABS : TABS)
        .filter((t) => (prep ? t.value === 'pick' || t.value === 'list' : playing || t.value !== 'list'))
        .filter((t) => !noList || t.value !== 'list')
        .map((t) => ((wheel === 'gymnast' || mySpin || myThemeSpin) && t.value === 'pick' && !prep ? { ...t, label: 'Wheel', icon: <DraftIcon name="wheel" /> } : t));
    const teamCounts = (tab === 'teams' || (beside && tab !== 'board' && side === 'teams')) && !(sides.length > 1 && teamsView === 'side');
    const listCount = myOpenList.length;
    /** A gymnast wheel is there for everyone, all the time. A school wheel only on your turn, so you can look through the draft pool before it. */
    const wheelUp = !prep && !themeUp && (wheel === 'gymnast' || mySpin);
    const themeWheelUp = !prep && myThemeSpin;
    /** Someone else's wheel stays off your draft list and team. */
    const onLists = tab === 'pick' || tab === 'board';
    const panels = (
        <>
            {!themeWheelUp && onLists && <WatchWheel items={themeItems} itemOf={themeOf} kind="themes" show={themeShow} top={!small} />}
            {onLists && !(wheelUp && tab === 'pick') && !(wheel === 'school' && myTurn) && !themeUp && <WatchWheel items={wheelItems} itemOf={wheelItemOf} kind={wheel === 'gymnast' ? 'gymnasts' : 'schools'} show={show} top={!small} />}
            {/* Kept mounted so a search isn't lost when you check another tab. */}
            <div hidden={tab !== 'pick'}>
                {themeWheelUp && <SpinWheel key={`theme-${s.themesOwn ? n : roundOf(s, n)}`} items={themeItems} itemOf={themeOf} kind="themes" show={themeShow} busy={busy} onHold={() => draft.hold(true)} onLetGo={(ms) => draft.letGo(true, ms)} onHolding={onHolding} />}
                {wheelUp && (
                    <>
                        <SpinWheel items={wheelItems} itemOf={wheelItemOf} kind={wheel === 'school' ? 'schools' : 'gymnasts'} show={show} busy={busy} onHold={mySpin ? () => draft.hold(false) : undefined} onLetGo={(ms) => draft.letGo(false, ms)} onHolding={onHolding} />
                        <div className="sw-more">
                            <button type="button" className="dl-link" aria-expanded={browsing} onClick={() => setBrowsing(!browsing)}>
                                {browsing ? 'Hide the gymnasts' : wheel === 'gymnast' ? 'See who’s left' : 'See all gymnasts'}
                            </button>
                            {wheel === 'gymnast' && playing && (
                                <Switch on={s.autopick} disabled={busy} onChange={draft.setAutopick}>
                                    {autopickLabel(wheel)}
                                </Switch>
                            )}
                        </div>
                    </>
                )}
                {needLine}
                <div hidden={(wheelUp && !browsing) || themeWheelUp}>
                    {!picking && (theme || s.themesOwn) && (shownFits ? (
                        <p className="rt-showing">
                            <span>Showing who fits: {roundName(shownTheme)}</span>
                            <button type="button" className="dl-link" onClick={() => setLooking('all')}>
                                Show everyone
                            </button>
                        </p>
                    ) : looking === 'all' && roundFits ? (
                        <p className="rt-showing">
                            <span>Showing everyone</span>
                            <button type="button" className="dl-link" onClick={() => setLooking(null)}>
                                {s.themesOwn ? 'Show who fits' : 'Show this round'}
                            </button>
                        </p>
                    ) : null)}
                    {picking && theme?.t && !roundFits && info && !s.themesOwn && <p className="rt-showing">Nobody left fits this round’s theme, so you can pick anyone.</p>}
                    {picker}
                </div>
            </div>
            {tab === 'board' && boardView}
            {!beside && tab === 'list' && listPanel}
            {!beside && tab === 'teams' && teamView}
        </>
    );

    /**
     * What you can do besides picking. Words on a computer. On phones they're in the ••• menu, with what the host needs in a
     * hurry first, so nobody pauses the draft or undoes a pick by accident.
     */
    type Tool = { label: string; /** In the menu, which has room for it. */ long?: string; title?: string; icon: ReactNode; disabled?: boolean; onSelect: () => void };
    const extras: Tool[] = [];
    if (playing) extras.push({ label: sound.on ? 'Mute sound' : 'Turn on sound', icon: <DraftIcon name={sound.on ? 'soundOn' : 'soundOff'} size={18} />, onSelect: sound.toggle });
    // Computers show its switch beside the pool. It asks first, because on your turn the site picks seconds later.
    if (phone && playing && !prep && (myTurn || until != null))
        extras.push({
            label: s.autopick ? (noList ? 'Spin for myself' : 'Turn off autopick') : noList ? 'Spin for me' : 'Turn on autopick',
            icon: <DraftIcon name="wand" size={18} />,
            disabled: busy,
            onSelect: () => (s.autopick ? draft.setAutopick(false) : askFirst({ kind: 'autopick' }))
        });
    if (isHost && membership && draft.watched !== undefined) extras.push({ label: 'Spec link', long: draft.watched ? 'Spec link' : 'Get a spec link', title: 'Let others watch', icon: <DraftIcon name="eye" size={18} />, onSelect: () => setSpecLink(true) });
    if (!isHost && draft.watched) extras.push({ label: 'Who can watch?', title: WATCHED_NOTE, icon: <DraftIcon name="eye" size={18} />, onSelect: () => toast(WATCHED_NOTE) });
    if (isHost && !prep && s.slow && s.ownSeconds !== undefined && s.finishBy != null && draft.setTurnTime) extras.push({ label: 'Time limit', long: 'Change time limit', title: 'Change the time for each pick', icon: <ClockIcon size={18} />, onSelect: () => setChangingTime(true) });
    const control: Tool[] = [];
    // Whoever opened the menu to pause meant to, and Resume is one tap, so it doesn't ask.
    // On phones it stays in its place while the draft is paused, so Undo never moves there.
    if (isHost && !prep && (phone || !paused)) control.push({ label: 'Pause', long: 'Pause draft', title: 'Pause the draft', icon: <PauseIcon size={18} />, disabled: busy || paused, onSelect: draft.pause });
    if (isHost && !prep && (n > 0 ? lastWheel : wheel) !== 'gymnast') control.push({ label: 'Undo last pick', icon: <DraftIcon name="undo" size={18} />, disabled: busy || n === 0, onSelect: () => askFirst({ kind: 'undo' }) });
    const tools = phone ? [...control, ...extras] : [...extras, ...control];

    /** A league with any wheel, for gymnasts, schools or themes. On phones its room has no site header, so the Spin button fits on the screen. */
    const spins = Boolean(s.wheel || s.themesSpun || s.themesOwn);
    return (
        <main className={`page ld ld--room${spins ? ' ld--spins' : ''}${selected || ask ? ' ld--picking' : ''}`}>
            <div className="ld-bar">
                {back}
                <div className="ld-tools">
                    {/* Without the sound you can miss your turn, so on phones you can see that it's off without opening the menu. Nothing to tap here. */}
                    {phone && playing && !sound.on && (
                        <span className="ld-soundoff" role="img" aria-label="Sound is off">
                            <DraftIcon name="soundOff" size={18} />
                        </span>
                    )}
                    {!phone &&
                        tools.map((t) => (
                            <button key={t.label} type="button" className="tr-text-btn ld-tool" title={t.title} disabled={t.disabled} onClick={t.onSelect}>
                                {t.icon}
                                <span>{t.label}</span>
                            </button>
                        ))}
                    {'skipAhead' in draft && !prep && (!myTurn || s.autopick) && (
                        <button
                            type="button"
                            className="tr-text-btn ld-tool ld-tool--word"
                            aria-label={s.autopick || until == null ? 'Skip to the end' : 'Skip to my pick'}
                            onClick={draft.skipAhead}
                        >
                            <FastForwardIcon size={18} />
                            <span>{phone ? 'Skip' : s.autopick || until == null ? 'Skip to the end' : 'Skip to my pick'}</span>
                        </button>
                    )}
                    {phone && tools.length > 0 && <DotsMenu label="Draft options" items={tools.map((t) => ({ ...t, label: t.long ?? t.label }))} />}
                </div>
            </div>

            <div ref={markRef} className="ld-mark" />
            <div ref={pinRef} className={`ld-pin${small ? ' ld-pin--small' : ''}`}>
                <div className="ld-pin__in">
                    <section className={`ld-top${turnClass}${paused ? ' ld-top--paused' : ''}`} aria-label="On the clock" tabIndex={-1}>
                        <div className="ld-top__row">
                            <div className="ld-top__who">
                                {!prep && (
                                    <span className="ld-top__round">
                                        <span className="tr-kicker">
                                            Round {Math.floor(n / s.teams.length) + 1} of {s.rounds}
                                        </span>
                                        {s.slow && s.finishBy != null && <span className="ld-top__left ld-top__ends">{phone ? `Ends ${dayOf(s.finishBy)}` : `Draft ends by ${formatLock(new Date(s.finishBy))}`}</span>}
                                        {timeLeft != null && <span className="ld-top__left">{phone ? `Ends in ${formatTimeLeft(timeLeft).replace('about ', '~').replace('under a minute', '<1 min')}` : `Draft ends in ${formatTimeLeft(timeLeft)}`}</span>}
                                    </span>
                                )}
                                <strong className="ld-top__turn">{turnLine}</strong>
                                {groupLine && !prep && <span className="ld-group">{groupLine}</span>}
                            </div>
                            {paused && !(draft.cancel && isHost) && (isHost || practice || (s.autoPaused && playing)) && (
                                <Button className="ld-resume" disabled={busy} onClick={draft.resume}>
                                    Resume
                                </Button>
                            )}
                            {small && boardButton}
                            {prep ? (
                                <Button
                                    variant="secondary"
                                    className="ld-resume"
                                    onClick={() => {
                                        setPrepping(false);
                                        window.scrollTo(0, 0);
                                    }}
                                >
                                    Done
                                </Button>
                            ) : show && wheel === 'gymnast' ? null : (
                                <TurnClock endsAt={clock.endsAt} pausedMs={clock.pausedMs} seconds={s.seconds} mine={myTurn} slow={s.slow} />
                            )}
                        </div>
                        {(ownSay || (theme && !prep && !themeUp)) && <ThemeLine s={s} n={n} say={ownSay} onOpen={() => setRoundsOpen(true)} />}
                        {nextUp && (
                            <div className="ld-nextup">
                                <span className="tr-g__mark tr-g__mark--listed">
                                    <DraftIcon name="bookmark" size={18} />
                                </span>
                                <span className="ld-nextup__who">
                                    <small>Next on your list</small>
                                    <strong>
                                        {nextUp.firstName} {nextUp.lastName}
                                    </strong>
                                </span>
                                <button type="button" className="ld-nextup__draft" aria-label={`Draft ${nextUp.firstName} ${nextUp.lastName}, next on your list`} onClick={() => setSelected(nextUp)}>
                                    Draft
                                </button>
                            </div>
                        )}
                        <div className={ownTurn ? 'sr-only' : 'ld-last'}>
                            <span aria-live="polite">{newsLine}</span>
                            {s.autopick && !draft.offline && (
                                <button type="button" className="dl-link" disabled={busy} onClick={() => draft.setAutopick(false)}>
                                    {wheel === 'gymnast' ? 'Spin for myself' : 'Turn off autopick'}
                                </button>
                            )}
                        </div>
                        {paused && draft.cancel && isHost && (
                            <div className="ld-pausedbtns">
                                <Button disabled={busy} onClick={draft.resume}>
                                    Resume
                                </Button>
                                <Button variant="secondary" disabled={busy} onClick={() => askFirst({ kind: 'cancel' })}>
                                    Cancel draft
                                </Button>
                            </div>
                        )}
                        {!prep && (
                            <div className="ld-turns">
                                <UpNext s={s} myTeamId={myTeamId} autopickers={draft.autopickers} />
                                {!small && boardButton}
                            </div>
                        )}
                    </section>
                    {n > 0 && !small && sides.length > 1 && (
                        <SidesLine
                            sides={sides}
                            countScore={countScore}
                            choice={choice}
                            onOpen={() => {
                                setTeamsView('side');
                                openTab('teams');
                            }}
                        />
                    )}
                    <div className={`dl-tabs ld-tabs${beside ? ' ld-tabs--beside' : ''}${beside && tabs.length === 2 ? ' ld-tabs--two' : ''}`} role="tablist">
                        {tabs.map(({ value, label, short, icon }) => {
                            const on = tab === value || (beside && tab !== 'board' && side === value);
                            return (
                            <button key={value} type="button" role="tab" aria-selected={on} className={on ? 'on' : ''} onClick={() => openTab(value)}>
                                {icon}
                                <span>
                                    {phone ? short ?? label : label}
                                    {value === 'list' && listCount > 0 && <span className="ld-tabs__n">{listCount}</span>}
                                </span>
                            </button>
                            );
                        })}
                    </div>
                    {/* Below the tabs, so they stay put. A team's own panel already has its counts. */}
                    {/* From the turn after her pick, so the wheel doesn't move while it shows her. */}
                    {s.picks.some((p) => p.teamId === myTeamId) && !statsHidden && !teamCounts && (
                        <div className="ld-mine">
                            <EventAverages gymnasts={myPicks} upCount={upCount} label="Your team" club={choice.by === 'club' ? choice.scores : undefined} />
                        </div>
                    )}
                </div>
            </div>
            <div className={beside && tab !== 'board' ? 'ld-beside' : undefined}>
                <div className="ld-panels">{panels}</div>
                {beside && tab !== 'board' && (
                    <aside className="ld-side">
                        <div className="ld-side__in">{side === 'list' ? listPanel : teamView}</div>
                    </aside>
                )}
            </div>

            {selected && (
                <div className={`ld-pickbar${myTurn ? ' ld-pickbar--you' : ''}`} role="region" aria-label="Selected gymnast">
                    <div className="ld-pickbar__in">
                        <GymnastLine g={selected} onOpen={setSheet} aaTotal injuryIcon />
                        <div className="ld-pickbar__btns">
                            {playing && (
                                <button
                                    type="button"
                                    className={`tr-pick__save${onList ? ' tr-pick__save--on' : ''}`}
                                    aria-pressed={onList}
                                    aria-label={`${selected.firstName} ${selected.lastName} on your draft list`}
                                    title={onList ? 'Take off draft list' : 'Add to draft list'}
                                    onClick={() => toggleList(selected)}
                                >
                                    <DraftIcon name={onList ? 'bookmark' : 'bookmarkOutline'} size={22} />
                                </button>
                            )}
                            {myTurn && (
                                <Button className="ld-pickbar__draft ld-arm" disabled={paused || busy} onClick={() => pick(selected)}>
                                    Draft {selected.lastName}
                                </Button>
                            )}
                        </div>
                    </div>
                </div>
            )}
            {added && !selected && !askBar && myOpenList.includes(added.id) && (
                <div ref={addedRef} className="ld-pickbar" role="region" aria-label="Added to your draft list">
                    <div className="dl-status ld-pickbar__in ld-added">
                        <AddedSpot
                            g={added}
                            rank={myOpenList.indexOf(added.id) + 1}
                            count={() => myOpenList.length}
                            onMove={(to) => {
                                const next = s.list.filter((id) => id !== added.id);
                                const before = myOpenList.filter((id) => id !== added.id)[to - 1];
                                next.splice(before === undefined ? next.length : next.indexOf(before), 0, added.id);
                                draft.setList(next);
                            }}
                            onUndo={() => toggleList(added)}
                        />
                    </div>
                </div>
            )}
            {askBar && (
                <div className="ld-pickbar" role="region" aria-label={askBar.title}>
                    <div className="ld-pickbar__in">
                        <p className="ld-ask" role="status">
                            <strong>{askBar.title}</strong>
                            {askBar.text}
                        </p>
                        <div className={`ld-pickbar__btns${ask?.kind === 'cancel' ? ' ld-keepfirst' : ''}`}>
                            <Button variant={ask?.kind === 'cancel' ? 'primary' : 'secondary'} onClick={() => setAsk(null)}>
                                {askBar.no}
                            </Button>
                            <Button
                                variant={ask?.kind === 'cancel' ? 'secondary' : 'primary'}
                                className={`ld-arm${ask?.kind === 'clear' || ask?.kind === 'dropPaste' ? ' btn-danger' : ask?.kind === 'cancel' ? ' ld-throw' : ''}`}
                                disabled={busy}
                                onClick={() => {
                                    setAsk(null);
                                    askBar.go();
                                }}
                            >
                                {askBar.yes}
                            </Button>
                        </div>
                    </div>
                </div>
            )}
            {sheetEl}
            {roundsOpen && (
                <RoundsSheet
                    s={s}
                    round={prep ? null : roundOf(s, n)}
                    own={s.themesOwn && playing ? { teamId: myTeamId, n: Math.min(n, totalPicks(s) - 1) } : undefined}
                    pick={(r) => s.themesOwn ? byId.get(s.picks[r]?.gymnastId ?? 0) : byId.get(s.picks.find((p, i) => p.teamId === myTeamId && roundOf(s, i) === r)?.gymnastId ?? 0)}
                    listed={playing && info && s.list.length > 0 ? (r) => (s.wheel && (r.w ?? s.wheel) === 'gymnast' ? null : r.t ? myOpenList.filter((id) => info.fits.get(r.t!)?.has(id)).length : myOpenList.length) : undefined}
                    onShow={(r) => {
                        setLooking(r.t ? r : 'all');
                        setRoundsOpen(false);
                        setTab('pick');
                    }}
                    onClose={() => setRoundsOpen(false)}
                />
            )}
            {changingTime && s.finishBy != null && draft.setTurnTime && (
                <TurnTimeDialog
                    own={s.ownSeconds ?? null}
                    seconds={s.seconds}
                    finishBy={s.finishBy}
                    picksLeft={totalPicks(s) - n}
                    upName={onClock?.id === myTeamId ? null : onClock?.name ?? 'Whoever is up'}
                    wheel={s.wheel}
                    busy={busy}
                    onSave={draft.setTurnTime}
                    onClose={() => setChangingTime(false)}
                />
            )}
            {specLink && membership && <SpecLinkDialog leagueId={membership.leagueId} name={membership.league.name} onClose={() => setSpecLink(false)} />}
        </main>
    );
}

// ---------------------------------------------------------------------------

/** Before a practice draft. A real one is waited for on the Draft tab (components/DraftWaiting.tsx). */
function Lobby({
    noWheel,
    draft,
    playing,
    withWhom,
    drawn,
    myTeamId,
    isHost,
    byId,
    poolLimit,
    onUseGymcord,
    onEditList,
    onStart
}: {
    /** Every team has one of each here. */
    noWheel: boolean;
    draft: DraftControls;
    playing: boolean;
    /** Each team's partner or side, once it has one. */
    withWhom: Map<number, string | null>;
    /** What a team without one gets at the start: "a partner" or "a side". Null when there is nothing to get. */
    drawn: string | null;
    myTeamId: number;
    isHost: boolean;
    byId: Map<number, Gymnast>;
    poolLimit: PoolLimit;
    onUseGymcord: () => void;
    /** Add to your list or reorder it, in the same place you'd do it during the draft. */
    onEditList: () => void;
    onStart: () => void;
}) {
    const { s } = draft;
    const statsHidden = useStatsHidden();
    const top = s.list.slice(0, 3).map((id) => byId.get(id)).filter((g): g is Gymnast => Boolean(g));

    return (
        <>
            <section className="tr-card ld-hero">
                <span className="tr-kicker">Practice draft</span>
                <h1 className="tr-title">Live draft</h1>
                <p className="tr-meta">
                    Teams take turns {s.themesOwn ? 'spinning for a theme and picking someone who fits,' : s.wheel ? 'spinning the wheel' : 'picking'} until everyone has {s.rounds} gymnasts. Here the other teams {s.wheel || s.themesOwn ? 'go' : 'pick'} on their own, and nothing changes your real roster.
                </p>
                <Button onClick={onStart}>Start practice draft</Button>
                {statsHidden && <p className="tr-fine">{HIDDEN_NOTE[statsHidden]}</p>}
            </section>
            <div className="ld-lobby">
                {playing && !listless(s) && (
                    <section className="tr-card lw-list">
                        <div className="tr-card__head">
                            <h2>
                                Your draft list {s.list.length > 0 && <span className="tr-muted">{s.list.length}</span>}
                            </h2>
                            <Button variant="secondary" className="lw-edit" onClick={onEditList}>
                                {s.list.length > 0 ? 'Add or reorder' : 'Add gymnasts'}
                            </Button>
                        </div>
                        {top.length > 0 ? (
                            <ol className="ls-order">
                                {top.map((g, i) => (
                                    <li key={g.id}>
                                        <span className="ls-order__n">{i + 1}</span>
                                        <SchoolLogo team={g.team} size={24} />
                                        <span className="ls-order__name">
                                            {g.firstName} {g.lastName}
                                        </span>
                                    </li>
                                ))}
                            </ol>
                        ) : (
                            <>
                                {!statsHidden && <div className="dl-gcl">
                                    <div>
                                        <strong>Gymcord list</strong>
                                        <span>Healthy gymnasts ranked by the Gymcord community</span>
                                    </div>
                                    <Button variant="secondary" onClick={onUseGymcord}>
                                        Use this list
                                    </Button>
                                </div>}
                                <p className="tr-fine">Without a list, you get {siteChoice(poolLimit, statsHidden)} when your time runs out.{s.themesOwn && ' The site spins for your theme first.'}</p>
                            </>
                        )}
                    </section>
                )}
                <DraftPlayers draft={draft} myTeamId={myTeamId} isHost={isHost} withWhom={withWhom} drawn={drawn} />
                <DraftRules draft={draft} myTeamId={myTeamId} isHost={isHost} noWheel={noWheel} />
            </div>
        </>
    );
}

export function TurnClock({ endsAt, pausedMs, seconds, mine, slow = false }: { endsAt: number | null; pausedMs: number | null; seconds: number; mine: boolean; slow?: boolean }) {
    const [, tick] = useState(0);
    useEffect(() => {
        if (endsAt == null) return;
        const id = window.setInterval(() => tick((x) => x + 1), 250);
        return () => window.clearInterval(id);
    }, [endsAt]);
    if (slow) {
        // Time until the turn ends on a real clock, because that's how long they have.
        const left = Math.max(0, endsAt != null ? endsAt - Date.now() : pausedMs ?? 0);
        return (
            <div className="ld-clock ld-clock--slow" role="timer">
                <span>{turnLeft(left)}<span className="sr-only"> left</span></span>
                {/* Its line stays while you hold the wheel's button and the clock waits, so the time doesn't move. */}
                {(endsAt != null || mine) && <small>{endsAt != null ? `until ${turnEnds(endsAt)}` : '\u00a0'}</small>}
            </div>
        );
    }
    const ms = Math.min(seconds * 1000, Math.max(0, endsAt != null ? endsAt - Date.now() : pausedMs ?? 0));
    const secs = Math.ceil(ms / 1000);
    return (
        <div className={`ld-clock${mine && endsAt != null && secs <= 10 ? ' ld-clock--low' : ''}`} role="timer" aria-label={`${secs} seconds left`}>
            {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}
            <span className="ld-clock__bar" aria-hidden="true">
                <span style={{ width: `${(ms / (seconds * 1000)) * 100}%` }} />
            </span>
        </div>
    );
}

/** The next turns in order. The team on the clock is always first, so the row moves along as picks are made. */
export function UpNext({ s, myTeamId, autopickers }: { s: DraftState; myTeamId: number; autopickers: Set<number> }) {
    const n = s.picks.length;
    if (s.teams.length === 1) return null; // Drafting alone, every turn is yours.
    const count = Math.min(s.teams.length * 2, totalPicks(s) - n);
    return (
        <ol className="ld-next" aria-label="Upcoming turns">
            {Array.from({ length: count }, (_, i) => {
                const t = teamForPick(s, n + i);
                const newRound = i > 0 && (n + i) % s.teams.length === 0;
                return (
                    <li key={n + i} className={`tr-order__chip${t.id === myTeamId ? ' tr-order__chip--you' : ''}${i === 0 ? ' ld-next--now' : ''}`}>
                        {newRound && <span className="ld-next__round">R{Math.floor((n + i) / s.teams.length) + 1}</span>}
                        <TeamBadge color1={t.color1} color2={t.color2} size="sm" />
                        <span className="tr-order__name">{t.id === myTeamId ? 'You' : t.name}</span>
                        {autopickers.has(t.id) && (
                            <span className="ld-next__auto" title="On autopick">
                                <MagicWandIcon size={14} />
                                <span className="sr-only">on autopick</span>
                            </span>
                        )}
                    </li>
                );
            })}
        </ol>
    );
}

const LIST_SHOWN = 30;

/** Your ranked list, reordered the same way as on the Draft tab. Drafted gymnasts drop off it as the draft goes on. */
function MyList({
    compact,
    helpFor,
    helpOn,
    everyoneCounts,
    someoneOut,
    onHelp,
    countScore,
    pasteText,
    onPasteText,
    list,
    taken,
    fullSchools,
    poolLimit,
    byId,
    practice,
    wheel,
    alone,
    missLimit,
    autopick,
    onAutopick,
    onChange,
    onClear,
    onDropPaste,
    onUseGymcord,
    onPick,
    fits,
    themed,
    onOpen
}: {
    /** Who fits this round's theme. Null for anyone. */
    fits: ReadonlySet<number> | null;
    /** Who decides the themes, in a draft that has them. */
    themed: ThemesBy | null;
    /** In the narrow column beside the draft pool. */
    compact: boolean;
    helpOn: boolean;
    /** No rule about who's likely to count: this league goes by Level 10 scores. */
    everyoneCounts: boolean;
    /** Someone on your team is out long term, so her scores don't count. */
    someoneOut: boolean;
    /** Turns it on or off. Not set where it can't be shown. */
    onHelp?: (on: boolean) => void;
    /** What each gymnast would do for your team, or null while that isn't shown. */
    helpFor: Map<number, PickHelp> | null;
    countScore: number;
    pasteText: string;
    onPasteText: (text: string) => void;
    list: number[];
    taken: { has: (id: number) => boolean };
    /** Schools you can't pick from any more. Their gymnasts are hidden but stay on the list, in case your pick is undone. */
    fullSchools: ReadonlySet<number>;
    poolLimit: PoolLimit;
    byId: Map<number, Gymnast>;
    practice: boolean;
    /** On a school wheel, the site picks from your list at the school it spun. */
    wheel: Wheel | null;
    /** The only team in the draft. Missed turns pause it. */
    alone: boolean;
    /** Missed turns in a row that turn on autopick. */
    missLimit: string;
    autopick: boolean;
    onAutopick: (on: boolean) => void;
    onChange: (list: number[]) => void;
    /** Asks first, then runs what it was given. */
    onClear: (go: () => void) => void;
    /** The same, before pasted names that weren't added are thrown away. */
    onDropPaste: (go: () => void) => void;
    onUseGymcord: () => void;
    /** Set on your turn: choose a gymnast, then confirm in the bar at the bottom. */
    onPick?: (g: Gymnast) => void;
    onOpen: (g: Gymnast) => void;
}) {
    const statsHidden = useStatsHidden();
    const aliases = statsHidden === 'aliases';
    const [limit, setLimit] = useState(LIST_SHOWN);
    const [pasting, setPasting] = useState(Boolean(pasteText));
    const [note, setNote] = useState<{ text: string; undo: number[] } | null>(null);
    /** The list as it was when a drag began. Someone being drafted mid-drag mustn't shift the rows under your finger. */
    const [held, setHeld] = useState<number[] | null>(null);
    const olRef = useRef<HTMLOListElement>(null);
    const focusRef = useRef<string | null>(null);
    /** The newest list, for when the answer comes a while after the question. */
    const latest = useRef(list);
    latest.current = list;
    const open = useMemo(() => list.filter((id) => !fullSchools.has(byId.get(id)?.team.id ?? 0)), [list, byId, fullSchools]);
    const hidden = list.length - open.length;
    const ids = held ?? open;
    const gymnasts = useMemo(() => ids.flatMap((id) => byId.get(id) ?? []), [ids, byId]);
    const view = useListView(gymnasts);
    const shown = view.rows.slice(0, limit);
    // Another score has its own numbers in the row.
    const help = !shown.some((r) => r.stats) ? helpFor : null;
    const name = (id: number) => `${byId.get(id)?.firstName} ${byId.get(id)?.lastName}`;

    function moveTo(from: number, to: number) {
        const order = gymnasts.map((g) => g.id);
        if (from === to || from < 0 || to < 0 || from >= order.length || to >= order.length) return;
        const [id] = order.splice(from, 1);
        order.splice(to, 0, id);
        const now = new Set(open);
        if (!now.has(id)) {
            setNote({ text: list.includes(id) ? `You just got someone from ${byId.get(id)?.team.shortName}` : `${name(id)} was just drafted`, undo: [] });
            return;
        }
        const moved = order.filter((x) => now.has(x));
        setNote({ text: `Moved ${name(id)} to ${moved.indexOf(id) + 1}`, undo: list });
        // Hidden gymnasts keep their places.
        let at = 0;
        onChange(list.map((x) => (now.has(x) ? moved[at++] : x)));
    }
    const actions = useRowActions({
        count: () => gymnasts.length,
        move: (from, to, focus) => {
            if (to < 0 || to >= gymnasts.length) return;
            focusRef.current = focus ?? null;
            moveTo(from, to);
        },
        step: (at, by, focus) => {
            const places = view.places(at, at + by);
            // An arrow key can't push a row past the ones on screen.
            if (!places || at + by >= shown.length) return;
            focusRef.current = focus;
            moveTo(...places);
        },
        open: onOpen,
        remove: (g) => {
            setNote({ text: `Removed ${name(g.id)}`, undo: list });
            onChange(list.filter((x) => x !== g.id));
        },
        pick: (g) => onPick?.(g)
    });
    useDragToReorder(olRef, !pasting && gymnasts.length > 0, (from, to) => {
        const places = view.places(from, to);
        if (places) moveTo(...places);
    }, (on) => setHeld(on ? open : null));

    // Moving a row by keyboard drops focus; put it back.
    useLayoutEffect(() => {
        if (focusRef.current == null) return;
        olRef.current?.querySelector<HTMLElement>(focusRef.current)?.focus({ preventScroll: !focusRef.current.startsWith('[data-grip') });
        focusRef.current = null;
    }, [list]);

    const bar = (
        <div className="dls__bar" role="status">
            {note && (
                <>
                    <span>{note.text}</span>
                    {note.undo.length > 0 && (
                        <button
                            type="button"
                            onClick={() => {
                                onChange(note.undo.filter((id) => !taken.has(id)));
                                setNote(null);
                            }}
                        >
                            Undo
                        </button>
                    )}
                </>
            )}
        </div>
    );

    return (
        <div className={`ld-panel ld-listpanel${onPick ? ' ld-listpanel--pick' : ''}`}>
            <div className="tr-card__head">
                <h2 className="tr-h2">{pasting ? 'Paste a list' : `Draft list (${gymnasts.length})`}</h2>
                {!pasting && (
                    <span className="ld-listlinks">
                        {!aliases && (
                            <button type="button" className="dl-link" onClick={() => setPasting(true)}>
                                Paste a list
                            </button>
                        )}
                        {gymnasts.length > 0 && (
                            <button
                                type="button"
                                className="dl-link"
                                onClick={() =>
                                    onClear(() => {
                                        setNote({ text: 'Cleared your list', undo: latest.current });
                                        onChange([]);
                                    })
                                }
                            >
                                Clear list
                            </button>
                        )}
                    </span>
                )}
                <span className="ld-autopick">
                    <Switch on={autopick} onChange={onAutopick}>
                        <MagicWandIcon size={18} /> {autopickLabel(null)}
                    </Switch>
                    <HelpTip label="What is autopick?">
                        {themed === 'own'
                            ? `As soon as your turn starts, the site spins for you and picks the top gymnast on your draft list who fits your theme. If nobody on your list fits, the site chooses someone who does.`
                            : wheel
                            ? 'As soon as your turn starts, the site spins for you and picks the top gymnast from that school on your draft list. If your list has nobody from there, the site chooses someone from that school for you.'
                            : `As soon as your turn starts, the site picks the top ${aliases ? 'alias' : 'gymnast'} ${themed ? 'on your draft list who fits the round' : 'left on your draft list'}. If your list is empty, you get ${siteChoice(poolLimit, statsHidden)}.`}
                        {!practice && !alone && ` It also turns on if you miss ${missLimit} turns in a row.`}
                    </HelpTip>
                    {/* An easter egg: nothing on screen says what it does until it's on. */}
                    {onHelp && !pasting && gymnasts.length > 0 && (
                        <button
                            type="button"
                            className="ld-sparkle"
                            aria-pressed={helpOn}
                            aria-label="Show what she adds to your team"
                            onClick={() => {
                                // Another score would show instead of what she adds.
                                if (!helpOn) view.showAverages();
                                onHelp(!helpOn);
                            }}
                        >
                            <DraftIcon name={helpOn ? 'sparkleFilled' : 'sparkle'} size={20} />
                        </button>
                    )}
                </span>
            </div>
            {!pasting && hidden > 0 && gymnasts.length > 0 && <p className="ld-hidden">{hidden} hidden, one gymnast per school</p>}
            {pasting ? (
                <DraftListPaste
                    text={pasteText}
                    setText={onPasteText}
                    askLeave={onDropPaste}
                    onLeave={() => setPasting(false)}
                    poolLimit={poolLimit}
                    onList={new Set(list)}
                    taken={taken}
                    onAdd={(gs, text) => {
                        onChange([...list, ...gs.map((g) => g.id)]);
                        setNote({ text, undo: list });
                        setPasting(false);
                    }}
                />
            ) : gymnasts.length === 0 ? (
                <div className="ld-empty">
                    {bar}
                    <p className="tr-fine">
                        {hidden > 0
                            ? `${hidden === 1 ? 'The 1 gymnast' : `All ${hidden} gymnasts`} on your list ${hidden === 1 ? 'is' : 'are'} from schools you already have. Add more from the Draft pool tab.`
                            : wheel
                              ? 'Add gymnasts from lots of schools on the Draft pool tab. If your time runs out, the site spins for you and picks from here.'
                              : `Add ${aliases ? 'aliases' : 'gymnasts'} you want next from the Draft pool tab. If your time runs out, you get the top one ${themed === 'own' ? 'who fits your theme' : themed ? 'who fits the round' : 'still free'}.`}
                    </p>
                    {!statsHidden && (
                        <Button variant="secondary" onClick={onUseGymcord}>
                            Use the Gymcord list
                        </Button>
                    )}
                </div>
            ) : (
                <>
                    {/* A short list needs no search, but whatever is on must be possible to turn off. */}
                    {(!compact || gymnasts.length > 12 || view.partial || view.otherScores) && view.box}
                    {bar}
                    {view.none}
                    {!help && <EventHeads gymnasts={shown.map((r) => r.g)} />}
                    <ol className={`dls__list ld-mylist${view.loadingScores ? ' dls__list--wait' : ''}`} aria-busy={view.loadingScores} ref={olRef} style={rankRoom(gymnasts.length)}>
                        {shown.map(({ g, index, stats }, at) => (
                            <DraftRow key={g.id} g={g} index={index} at={at} stats={stats} canDrag logoOnly help={help?.get(g.id)} canPick={onPick ? (!fits || fits.has(g.id) ? 'now' : 'misfit') : 'later'} actions={actions} />
                        ))}
                    </ol>
                </>
            )}
            {!pasting && view.rows.length > limit && (
                <button type="button" className="dls__more" onClick={() => setLimit((x) => x + 60)}>
                    Show more ({view.rows.length - limit} left)
                </button>
            )}
            {!pasting && help && (
                <p className="ld-adds__about">
                    The number is how much your team’s scoring potential would go up if you drafted her. “Fills VT” means your team doesn’t have {countScore} vault {countScore === 1 ? 'score' : 'scores'} yet{someoneOut ? ', without anyone out long term' : ''}.
                    {!everyoneCounts && ` For gymnasts on your list, an event only counts if she had ${LEAST_SCORES} or more scores there last season and one of the ${TOP_AT_SCHOOL} best averages at her school.`}
                </p>
            )}
        </div>
    );
}

export interface Side {
    id: number;
    name: string;
    /** The side you're on. */
    mine: boolean;
    teams: SideTeam[];
}

/** Both sides' scoring potential, to watch while you pick. Opens your whole side. */
export function SidesLine({ sides, countScore, choice, onOpen }: { sides: Side[]; countScore: number; choice: PotentialChoice; onOpen: () => void }) {
    return (
        <button type="button" className="ld-sides" title="See both sides" onClick={onOpen}>
            <span className="ld-sides__label">{POTENTIAL_SCORES[choice.by].sides}</span>
            {sides.map((x) => (
                <span key={x.id} className="ld-sides__side">
                    <span>{sideTeam(x.name)}</span> <strong>{points(sidePotential(x.teams.map((t) => t.roster), countScore, choice.scores).total)}</strong>
                </span>
            ))}
        </button>
    );
}

/** The Team tab. In a Versus league you can switch from one team to a whole side. */
function TeamView({
    sides,
    view,
    onView: setView,
    myTeamId,
    playing,
    teamId,
    rounds,
    countScore,
    choice,
    onTeam,
    team
}: {
    /** Empty when there are no sides to look at. */
    sides: Side[];
    view: 'team' | 'side';
    onView: (v: 'team' | 'side') => void;
    myTeamId: number;
    /** False for a host who only runs the draft. */
    playing: boolean;
    /** The team that's open. */
    teamId: number;
    rounds: number;
    countScore: number;
    choice: PotentialChoice;
    onTeam: (id: number) => void;
    /** What to show for one team, with the switch on top if there is one. */
    team: (top?: ReactNode) => ReactNode;
}) {
    const [sideId, setSideId] = useState<number | null>(null);
    const side = sides.find((x) => x.id === sideId) ?? sides[0];
    if (!side) return <>{team()}</>;
    const top = (
        <SegmentedToggle
            size="sm"
            // Neither is on while you look at someone else's team or the other side.
            value={!playing ? view : view === 'side' ? (side.mine ? 'side' : 'other') : teamId === myTeamId ? 'team' : 'other'}
            onChange={(v: 'team' | 'side' | 'other') => {
                if (v === 'other') return;
                setView(v);
                if (!playing) return;
                if (v === 'side') setSideId(null);
                else onTeam(myTeamId);
            }}
            options={[
                { value: 'team', label: playing ? 'My Team' : 'One team' },
                { value: 'side', label: playing ? sideTeam(sides[0].name) : 'Whole side' }
            ]}
        />
    );
    if (view === 'team') return <>{team(top)}</>;
    return (
        <div className="ld-panel">
            <div className="tr-card__head">
                {top}
                <h2 className="tr-h2">
                    <span className="ld-count">
                        {side.teams.reduce((n, x) => n + x.roster.length, 0)}/{rounds * side.teams.length} picked
                    </span>
                </h2>
                <div className="ld-teampick ld-teampick--with">
                    <Dropdown options={sides.map((x) => ({ value: String(x.id), label: x.mine ? `${sideTeam(x.name)} (your side)` : sideTeam(x.name) }))} value={String(side.id)} onChange={(v) => setSideId(Number(v))} />
                </div>
            </div>
            <SidePotential
                name={sideTeam(side.name)}
                teams={side.teams}
                countScore={countScore}
                choice={choice}
                onTeam={(id) => {
                    onTeam(id);
                    setView('team');
                }}
            />
        </div>
    );
}

export function TeamPanel({
    top,
    s,
    byId,
    teamId,
    upCount,
    countScore,
    choice,
    options,
    withWhom,
    noPicker,
    onTeam,
    onOpen,
    everyTeam
}: {
    /** The choice of scores is somewhere else on the page. */
    noPicker?: boolean;
    s: DraftState;
    byId: Map<number, Gymnast>;
    teamId: number;
    upCount: number;
    countScore: number;
    choice: PotentialChoice;
    /** Every team, to switch between them. Left out where a list beside it does that. */
    options?: { value: string; label: string }[];
    /** The options say who each team is with, so they need more room. */
    withWhom: boolean;
    onTeam: (id: number) => void;
    onOpen: (g: Gymnast) => void;
    /** Takes the place of the heading. */
    top?: ReactNode;
    /** In a league where every team has one of each. */
    everyTeam?: EveryTeam | null;
}) {
    const statsHidden = useStatsHidden();
    /** Picks made before this team came up here. Later ones slide in. */
    const already = useRef({ teamId, picks: s.picks.length });
    if (already.current.teamId !== teamId) already.current = { teamId, picks: s.picks.length };
    const mine = s.picks
        .map((p, i) => ({ ...p, round: Math.floor(i / s.teams.length) + 1, isNew: i >= already.current.picks }))
        .filter((p) => p.teamId === teamId)
        .map((p) => ({ ...p, g: byId.get(p.gymnastId) }))
        .filter((p): p is typeof p & { g: Gymnast } => Boolean(p.g));
    const team = s.teams.find((t) => t.id === teamId);
    return (
        <div className="ld-panel">
            <div className="tr-card__head">
                {top}
                <h2 className="tr-h2">
                    {top ? <span className="ld-count">{mine.length}/{s.rounds} picked</span> : <>{options ? 'Team' : team?.name} <span className="tr-muted">{mine.length}/{s.rounds}</span></>}
                </h2>
                {options && (
                    <div className={`ld-teampick${withWhom ? ' ld-teampick--with' : ''}`}>
                        <Dropdown
                            options={options}
                            value={String(teamId)}
                            onChange={(v) => onTeam(Number(v))}
                        />
                    </div>
                )}
            </div>
            {everyTeam && <EveryTeamList et={everyTeam} team={mine.map((p) => p.g)} onOpen={onOpen} />}
            {!statsHidden && <ScoringPotential gymnasts={mine.map((p) => p.g)} upCount={upCount} countScore={countScore} choice={choice} noPicker={noPicker} />}
            {mine.length === 0 ? (
                <p className="tr-muted">No picks yet.</p>
            ) : (
                <div className="ld-roster">
                    <EventHeads gymnasts={mine.map((p) => p.g)} />
                    <ol className="ls-order ld-scroll">
                        {mine.map((p) => (
                            <li key={p.gymnastId} className={p.isNew ? 'ld-settle' : undefined}>
                                <span className="ls-order__n" title={`Round ${p.round}`}>
                                    {p.round}
                                </span>
                                <GymnastLine g={p.g} stats={statsHidden ? undefined : choice.row(p.g)} onOpen={onOpen} aaTotal injuryIcon tag={p.auto && <span className="tr-chip">Auto</span>} />
                            </li>
                        ))}
                    </ol>
                </div>
            )}
        </div>
    );
}

/** What whoever is up is doing. On a school wheel they pick once they've spun. */
const onTurn = (s: DraftState) => {
    const n = s.picks.length;
    const wheel = wheelAt(s, n);
    return unspun(s, n) || (wheel && !(wheel === 'school' && s.spin?.n === n)) ? 'Spinning' : 'Picking';
};

/** The draft board on computers. */
export function Board({ s, byId, myTeamId, totals, onOpen }: { s: DraftState; byId: Map<number, Gymnast>; myTeamId: number; totals: Map<number, TeamTotal> | null; onOpen: (g: Gymnast) => void }) {
    const n = s.picks.length;
    const T = s.teams.length;
    const cells = useMemo(() => {
        const m = new Map<string, number>();
        // Who made a pick counts, not whose turn the order says it was: the order can have changed since.
        for (let i = 0; i < totalPicks(s); i++) m.set(`${Math.floor(i / T)}:${s.picks[i]?.teamId || teamForPick(s, i).id}`, i);
        return m;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [s.teams, s.order, s.rounds, s.picks]);
    const cell = (r: number, id: number) => {
        const i = cells.get(`${r}:${id}`)!;
        const now = i === n && s.phase === 'live';
        return { n: i + 1, gymnast: i < n ? byId.get(s.picks[i].gymnastId) : undefined, now, label: now ? onTurn(s) : i < n ? 'Skipped' : undefined };
    };
    return <DraftBoard teams={s.teams} rounds={s.rounds} cell={cell} totals={totals} myTeamId={myTeamId} at={n} onOpen={onOpen} />;
}

/** The draft board on phones: every pick in one list, newest first, so nothing scrolls sideways. */
export function PickLog({ s, byId, myTeamId, onOpen }: { s: DraftState; byId: Map<number, Gymnast>; myTeamId: number; onOpen: (g: Gymnast) => void }) {
    const T = s.teams.length;
    const n = s.picks.length;
    const last = Math.min(n, totalPicks(s) - 1);
    const names = useAliasNames();
    return (
        <div className="ld-log">
            {Array.from({ length: Math.floor(last / T) + 1 }, (_, i) => Math.floor(last / T) - i).map((r) => (
                <section key={r}>
                    <h3 className="tr-kicker">Round {r + 1}</h3>
                    <ol>
                        {Array.from({ length: Math.min(T, last - r * T + 1) }, (_, i) => Math.min(last, r * T + T - 1) - i).map((i) => {
                            const t = i < n ? s.teams.find((x) => x.id === s.picks[i].teamId) ?? teamForPick(s, i) : teamForPick(s, i);
                            const g = i < n ? byId.get(s.picks[i].gymnastId) : undefined;
                            return (
                                <li key={i} className={`${t.id === myTeamId ? 'ld-log--you' : ''}${i === n ? ' ld-log--now' : ''}`}>
                                    <span className="ld-log__n">{i + 1}</span>
                                    <TeamBadge color1={t.color1} color2={t.color2} size="sm" />
                                    <span className="ld-log__team">{t.id === myTeamId ? 'You' : t.name}</span>
                                    {g && isAlias(g) ? (
                                        <strong>{g.lastName}</strong>
                                    ) : g ? (
                                        <button type="button" className="tr-linkish" onClick={() => onOpen(g)}>
                                            <SchoolLogo team={g.team} size={22} />
                                            <span>
                                                <strong>
                                                    {g.firstName} {g.lastName}
                                                </strong>
                                                {names.has(g.id) && <small>{names.get(g.id)}</small>}
                                            </span>
                                        </button>
                                    ) : (
                                        <span className="tr-muted">{i === n ? onTurn(s) : 'Skipped'}</span>
                                    )}
                                </li>
                            );
                        })}
                    </ol>
                </section>
            ))}
        </div>
    );
}
