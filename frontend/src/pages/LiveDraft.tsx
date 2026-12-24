import { ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { Button, Dropdown, FastForwardIcon, LoadingIndicator, MagicWandIcon, PauseIcon, SegmentedToggle } from 'gymcord-design-system';
import { useToast } from '../components/Toast';
import { api, DraftOrder, Gymnast, LeagueMembership } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { GYMCORD_LIST } from '../lib/gymcordList';
import { announceLeaguesChanged } from '../lib/firstRun';
import { withHostOverride } from '../lib/hostOverride';
import { loadDraftListIds } from '../lib/draftList';
import { HARD_MODE_NOTE, hidesStats, StatsHiddenProvider, useStatsHidden } from '../lib/hardMode';
import { groupLabel, leagueGroups, sideTeam } from '../lib/groups';
import { inPool, PoolLimit, schoolClash, schoolmate, siteChoice } from '../lib/draftPool';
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
import { POTENTIAL_SCORES, sidePotential } from '../lib/potential';
import { formatLock } from '../lib/season';
import { useRefresh } from '../lib/refresh';
import { useSeason } from '../lib/SeasonContext';
import { fetchLeagueTeams } from '../lib/standings';
import { DraftControls, SettingsPatch, toDraftTeam, useSharedDraft } from '../lib/useSharedDraft';
import { usePinned } from '../lib/usePinned';
import { useTurnSound } from '../lib/turnSound';
import { MOBILE_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import { DraftListPaste } from '../components/DraftListPaste';
import { DraftRow, rankRoom, useListView, useRowActions } from '../components/DraftListDialog';
import { DraftIcon } from '../components/DraftIcons';
import { HelpTip } from '../components/HelpTip';
import { formatTimeLeft, useDraftTimeLeft } from '../lib/useDraftTimeLeft';
import { useDragToReorder } from '../lib/useDragToReorder';
import { GymnastSheet } from '../components/GymnastSheet';
import { launchConfetti } from '../lib/confetti';
import { markTipSeen, tipSeen } from '../lib/seenTips';
import { TeamWall } from '../components/DraftTeamArt';
import { DraftReport } from '../components/DraftReport';
import { points, PotentialChoice, ScoringPotential, SidePotential, SideTeam, usePotentialChoice } from '../components/ScoringPotential';
import { SchoolLogo } from '../components/SchoolLogo';
import { TeamBadge } from '../components/TeamBadge';
import { DRAFT_ORDER_OPTIONS } from './CreateLeague';
import { EventAverages } from '../components/EventAverages';
import { EventHeads, FreeAgentPicker, GymnastLine } from './Trades';
import '../styles/league.css';
import '../styles/trades.css';
import '../styles/live-draft.css';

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

type Clock = '30' | '60' | '90' | '120';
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
    myTeamId: number;
    upCount: number;
    countScore: number;
    fresh: DraftState;
}

const storageKey = (membershipId?: string) => `gymcord-practice-draft:${membershipId ?? 'sample'}`;

function loadSaved(key: string, fresh: DraftState): DraftState {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as DraftState | null;
        if (!saved || saved.v !== 1 || saved.phase === 'lobby') return fresh;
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
                const live = ls.filter((l) => l.league.draftStyle === 'live' && l.isPlaying);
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
            if (m && m.league.draftStyle !== 'live') {
                navigate(`/leagues/${m.id}`, { replace: true });
                return;
            }
            const pool = everyone.filter((g) => inPool(g, m?.league.poolLimit ?? null));
            let teams: DraftTeam[] = [{ id: YOU_SAMPLE, name: 'You', color1: '#249e6b', color2: '#f5f5fa' }];
            let list: number[] = [];
            if (m) {
                const [ts, saved] = await Promise.all([
                    fetchLeagueTeams(m.leagueId),
                    loadDraftListIds(m.id)
                ]);
                teams = ts.map(toDraftTeam);
                list = saved;
            }
            if (cancelled) return;
            const missing = m && !practice ? 0 : Math.max(0, PRACTICE_TEAMS - teams.length);
            teams = [...teams, ...FILLERS.slice(0, missing).map((f, i) => ({ ...f, id: -1 - i }))];
            const active = new Set(pool.map((g) => g.id));
            setSetup({
                membership: m,
                pool,
                myTeamId: m ? m.id : YOU_SAMPLE,
                upCount: m?.league.upCount ?? 10,
                countScore: m?.league.countScore ?? 5,
                fresh: {
                    v: 1,
                    phase: 'lobby',
                    teams,
                    order: m?.league.draftOrder ?? 'snake',
                    random: true,
                    rounds: m?.league.rosterSize ?? 20,
                    seconds: 60,
                    picks: [],
                    endsAt: null,
                    pausedMs: null,
                    list: list.filter((id) => active.has(id)),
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
    const draft = useSharedDraft({
        leagueId: membership.leagueId,
        myTeamId: setup.myTeamId,
        initialTeams: setup.fresh.teams,
        initialList: setup.fresh.list,
        grouped: membership.league.format !== 'solo',
        onError: useCallback((message: string) => toast(message, 'warning'), [toast])
    });
    // The league now has rosters, so the header's tabs change.
    const phase = draft?.s.phase;
    const before = useRef(phase);
    useEffect(() => {
        if (before.current === 'live' && phase === 'done') announceLeaguesChanged();
        before.current = phase;
    }, [phase]);
    if (!draft) return <Loading />;
    return (
        <StatsHiddenProvider value={membership.league.hardMode && phase !== 'done'}>
            <DraftRoom setup={setup} draft={draft} />
        </StatsHiddenProvider>
    );
}

interface PracticeControls extends DraftControls {
    /** Play out every pick up to your next turn, or to the end if you're on autopick. */
    skipAhead: () => void;
    startOver: () => void;
}

const isHurt = (g: Gymnast) => Boolean(g.injuryStatus && g.injuryStatus !== 'healthy');

/** Practice: this browser runs the draft, and the other teams pick on their own. */
function PracticeDraft({ setup, saveKey }: { setup: Setup; saveKey: string }) {
    const { pool, myTeamId, fresh } = setup;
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
        return GYMCORD_LIST.filter((id) => ids.has(id));
    }, [pool]);

    const n = s.picks.length;
    const live = s.phase === 'live';
    const onClock = live ? teamForPick(s, n) : null;

    const poolLimit = setup.membership?.league.poolLimit ?? null;
    /** Everyone this team can't get: drafted, or from a school it already has when the league allows one of each. */
    const offLimits = useCallback(
        (teamId: number, picks: DraftPick[]) => {
            const gone = new Set(picks.map((p) => p.gymnastId));
            const ids = new Set(picks.flatMap((p) => (p.teamId === teamId ? p.gymnastId : [])));
            const team = pool.filter((g) => ids.has(g.id));
            for (const g of pool) if (schoolmate(poolLimit, g, team)) gone.add(g.id);
            return gone;
        },
        [pool, poolLimit]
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

    // Whoever is on the clock: practice teams pick after a moment, you get the full clock.
    useEffect(() => {
        if (!live || s.endsAt == null || !onClock) return;
        const mine = onClock.id === myTeamId;
        const wait = !mine ? 1400 + Math.random() * 1200 : s.autopick ? 900 : s.endsAt - Date.now();
        const id = window.setTimeout(() => {
            const g = autoChoice(onClock.id, offLimits(onClock.id, s.picks), s.list);
            if (g != null) dispatch({ type: 'pick', n, gymnastId: g, auto: mine, at: Date.now() });
        }, Math.max(0, wait));
        return () => window.clearTimeout(id);
        // The list is read when the timer is set, so changing it resets only the wait that's left.
    }, [live, s.endsAt, onClock, myTeamId, s.autopick, s.picks, s.list, n, autoChoice, offLimits]);

    function skipAhead() {
        const picks: DraftPick[] = [];
        for (let i = n; i < totalPicks(s); i++) {
            const t = teamForPick(s, i);
            if (t.id === myTeamId && !s.autopick) break;
            const g = autoChoice(t.id, offLimits(t.id, [...s.picks, ...picks]), s.list);
            if (g == null) break;
            picks.push({ teamId: t.id, gymnastId: g, auto: t.id === myTeamId });
        }
        dispatch({ type: 'pickMany', picks, at: Date.now() });
    }

    const draft: PracticeControls = {
        s,
        practice: true,
        busy: false,
        offline: false,
        here: null,
        autopickers: new Set(s.autopick ? [myTeamId] : []),
        settings: (patch) => dispatch({ type: 'settings', patch }),
        start: () => dispatch({ type: 'start', at: Date.now(), teams: s.random ? shuffled(s.teams) : s.teams }),
        pick: async (gymnastId) => {
            dispatch({ type: 'pick', n, gymnastId, auto: false, at: Date.now() });
            return true;
        },
        pause: () => dispatch({ type: 'pause', at: Date.now() }),
        resume: () => dispatch({ type: 'resume', at: Date.now() }),
        undo: () => dispatch({ type: 'undo' }),
        setList: (list) => dispatch({ type: 'list', list }),
        setAutopick: (on) => dispatch({ type: 'autopick', on }),
        skipAhead,
        startOver: () => dispatch({ type: 'reset', state: { ...fresh, order: s.order, random: s.random, seconds: s.seconds, teams: s.teams } })
    };
    return (
        <StatsHiddenProvider value={statsHidden}>
            <DraftRoom setup={setup} draft={draft} />
        </StatsHiddenProvider>
    );
}

function DraftRoom({ setup, draft }: { setup: Setup; draft: DraftControls | PracticeControls }) {
    const { membership, pool, myTeamId, upCount, countScore } = setup;
    const { s, practice, busy } = draft;
    const { user } = useAuth();
    const toast = useToast();
    const statsHidden = useStatsHidden();
    const poolLimit = membership?.league.poolLimit ?? null;
    const season = useSeason();
    const phone = useMediaQuery(MOBILE_QUERY);
    const wide = useMediaQuery('(min-width: 1100px)');
    const [chosenTab, setTab] = useState<Tab>('pick');
    /** On a computer the draft list or a team stays open beside the draft pool. */
    const [side, setSide] = useState<'list' | 'teams'>('list');
    const timeLeft = useDraftTimeLeft(s);
    const [selected, setSelected] = useState<Gymnast | null>(null);
    const [sheet, setSheet] = useState<Gymnast | null>(null);
    /** Something that affects everyone, waiting for a second tap at the bottom of the screen. */
    const [ask, setAsk] = useState<{ kind: 'undo' | 'pause' } | { kind: 'clear'; go: () => void } | { kind: 'pickFor'; g: Gymnast } | null>(null);
    /** Working on your draft list before the draft starts. */
    const [prepping, setPrepping] = useState(false);
    const prep = s.phase === 'lobby' && prepping;
    const sound = useTurnSound();
    const pinRef = useRef<HTMLDivElement>(null);
    const markRef = useRef<HTMLDivElement>(null);
    const { small, listTop } = usePinned(pinRef, markRef, s.phase === 'live' || prep);
    /** How far down you were on each tab, for when you come back to it. */
    const places = useRef<Partial<Record<Tab, number>>>({});
    // A host who isn't playing watches and runs the draft without a team.
    const playing = s.teams.some((t) => t.id === myTeamId);
    const beside = wide && playing;
    const tab: Tab = beside && chosenTab !== 'board' ? 'pick' : chosenTab;
    const [teamsView, setTeamsView] = useState<'team' | 'side'>('team');
    const choice = usePotentialChoice();
    const [viewTeam, setViewTeam] = useState(playing ? myTeamId : s.teams[0]?.id ?? 0);

    const byId = useMemo(() => new Map(pool.map((g) => [g.id, g])), [pool]);
    const taken = useMemo(() => new Map(s.picks.map((p) => [p.gymnastId, p.teamId])), [s.picks]);
    const gymcordRanked = useMemo(() => GYMCORD_LIST.filter((id) => byId.has(id) && !isHurt(byId.get(id)!)), [byId]);

    const teamById = useMemo(() => new Map(s.teams.map((t) => [t.id, t])), [s.teams]);
    const draftedBy = useMemo(() => new Map(s.picks.map((p) => [p.gymnastId, p.teamId === myTeamId ? 'you' : teamById.get(p.teamId)?.name ?? 'another team'])), [s.picks, teamById, myTeamId]);
    const listIds = useMemo(() => new Set(s.list), [s.list]);

    const n = s.picks.length;
    const live = s.phase === 'live';
    const paused = live && s.pausedMs != null;
    const onClock = live ? teamForPick(s, n) : null;
    const myTurn = onClock?.id === myTeamId;
    const until = live ? picksUntil(s, myTeamId) : null;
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

    // What you were asked about may be out of date once someone picks or the draft pauses.
    useEffect(() => setAsk((a) => (a?.kind === 'clear' ? a : null)), [n, paused]);

    // Only one thing at a time fits at the bottom of the screen.
    useEffect(() => {
        if (selected) setAsk(null);
    }, [selected]);

    // The bar at the bottom is for confirming a pick, so it goes when your turn does.
    useEffect(() => {
        if (playing && !myTurn) setSelected(null);
    }, [playing, myTurn]);

    // Your turn: play a sound, buzz the phone, bring up gymnasts to pick from, and say so in the browser tab.
    const wasMyTurn = useRef(false);
    useEffect(() => {
        const now = myTurn && !paused;
        if (now && !wasMyTurn.current && !s.autopick) {
            // You can pick from your draft list too, so don't take it away mid-drag.
            setTab((t) => (t === 'list' ? t : 'pick'));
            sound.play();
            navigator.vibrate?.(200);
        }
        wasMyTurn.current = now;
        if (!now) return;
        const title = document.title;
        document.title = 'Your pick! · Gymcord';
        return () => {
            document.title = title;
        };
    }, [myTurn, paused, s.autopick, sound.play]);

    const rosterOf = useCallback((id: number) => s.picks.flatMap((p) => (p.teamId === id ? byId.get(p.gymnastId) ?? [] : [])), [s.picks, byId]);

    /** The sides with everyone on them. None while stats are hidden. */
    const sides = useMemo<Side[]>(
        () => (statsHidden ? [] : sideTeams.map((x) => ({ ...x, teams: x.teams.map((team) => ({ team, roster: rosterOf(team.id), name: team.id === myTeamId ? 'You' : team.name })) }))),
        [sideTeams, statsHidden, rosterOf, myTeamId]
    );

    const myPicks = useMemo(() => rosterOf(myTeamId), [rosterOf, myTeamId]);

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
        draft.setList(s.list.includes(g.id) ? s.list.filter((id) => id !== g.id) : [...s.list, g.id]);
    }

    async function pick(g: Gymnast) {
        const clash = onClock && schoolClash(poolLimit, rosterOf(onClock.id), [g]);
        if (clash) {
            toast(clash, 'warning');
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
        <Link to={`/leagues/${membership.id}`} className="ld-back">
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
                    myTeamId={myTeamId}
                    isHost={isHost}
                    byId={byId}
                    poolLimit={poolLimit}
                    draft={draft}
                    playing={playing}
                    withWhom={withWhom}
                    drawn={practice || !membership || membership.league.format === 'solo' ? null : membership.league.format === 'versus' ? 'a side' : 'a partner'}
                    startAt={practice ? null : membership?.league.autodraftStartAt ?? null}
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

    const BoardView = phone ? PickLog : Board;
    const boardView = <BoardView s={s} byId={byId} myTeamId={myTeamId} onOpen={setSheet} />;
    const teams = (top?: ReactNode) => <TeamPanel top={top} s={s} byId={byId} teamId={viewTeam} upCount={upCount} countScore={countScore} choice={choice} options={teamOptions} withWhom={hasGroups} onTeam={setViewTeam} onOpen={setSheet} />;
    const teamView = <TeamView sides={sides} view={teamsView} onView={setTeamsView} myTeamId={myTeamId} playing={playing} teamId={viewTeam} rounds={s.rounds} countScore={countScore} choice={choice} onTeam={setViewTeam} team={teams} />;

    if (s.phase === 'done') {
        const sheetEl = sheet && <GymnastSheet gymnast={sheet} season={season.season} onClose={() => setSheet(null)} />;
        return (
            <main className="page ld">
                {back}
                <section className="tr-card ld-done">
                    <div className="ld-done__say">
                        <span className="tr-kicker">{practice ? 'Practice draft' : 'Live draft'}</span>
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
                    {playing && !statsHidden && s.teams.length > 1 && <DraftReport onOpen={setSheet} names={{ kicker: practice && membership ? 'Practice draft' : undefined, league: membership?.league.name ?? 'Practice draft', team: membership?.teamName ?? 'My team' }} teams={s.teams} roster={rosterOf} teamId={myTeamId} countScore={countScore} choice={choice} sides={sides} />}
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
    const lastG = last && byId.get(last.gymnastId);
    const lastTeam = last && teamById.get(last.teamId);
    const lastLine =
        last && lastG && lastTeam ? (
            last.auto && !practice && last.teamId === myTeamId ? (
                `Time ran out. You got ${lastG.firstName} ${lastG.lastName}`
            ) : (
                <span className="ld-news">
                    <TeamBadge color1={lastTeam.color1} color2={lastTeam.color2} size="sm" />
                    {last.teamId === myTeamId ? 'You' : lastTeam.name}
                    <span className="sr-only">{last.auto && !practice ? 'automatically got' : 'picked'}</span>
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
    const boardButton = beside && !prep && (
        <button type="button" className={`ld-boardbtn${tab === 'board' ? ' on' : ''}`} aria-pressed={tab === 'board'} onClick={() => openTab(tab === 'board' ? 'pick' : 'board')}>
            <DraftIcon name="board" />
            Draft board
        </button>
    );
    const lastName = lastG ? `${lastG.firstName} ${lastG.lastName}` : 'The gymnast';
    const askBar = ask && (ask.kind !== 'pickFor' || onClock) && {
        undo: {
            title: 'Undo the last pick?',
            text: `${lastName} goes back to the draft pool. The draft pauses, and ${last?.teamId === myTeamId ? 'you pick' : `${lastTeam?.name ?? 'the team'} picks`} again.`,
            no: 'Keep the pick',
            yes: 'Undo the pick',
            go: draft.undo
        },
        pause: { title: 'Pause the draft?', text: 'It stops for everyone until you tap Resume.', no: 'Keep going', yes: 'Pause', go: draft.pause },
        pickFor: {
            title: `Pick for ${onClock?.name}?`,
            text: ask.kind === 'pickFor' ? `${onClock?.name} gets ${ask.g.firstName} ${ask.g.lastName}.` : '',
            no: 'Cancel',
            yes: ask.kind === 'pickFor' ? `Draft ${ask.g.lastName}` : '',
            go: () => ask.kind === 'pickFor' && pick(ask.g)
        },
        clear: {
            title: 'Clear your draft list?',
            text: `This takes everyone off your list. With an empty list, ${s.autopick ? 'autopick gives you' : 'if your time runs out you get'} ${siteChoice(poolLimit, statsHidden)}.`,
            no: 'Keep my list',
            yes: 'Clear list',
            go: () => ask.kind === 'clear' && ask.go()
        }
    }[ask.kind];
    // Your top choice who's still free, ready to draft without looking for her.
    const nextUp =
        myTurn && !paused && !s.autopick && !draft.offline && !(beside && tab === 'pick' && side === 'list')
            ? s.list.flatMap((id) => (taken.has(id) ? [] : byId.get(id) ?? [])).find((g) => !schoolmate(poolLimit, g, myPicks))
            : undefined;
    const turnLine = prep
        ? 'Your draft list'
        : paused
        ? 'Draft paused'
        : myTurn
          ? 'Your pick'
          : !playing
            ? `${onClock?.name} is up`
          : until == null
            ? 'Your team is full'
            : until === 1
              ? "You're up next"
              : `You're up in ${until} picks`;
    const newsLine = draft.offline
        ? 'Connection lost. Trying again.'
        : prep
          ? `${s.list.length === 0 ? 'Tap a bookmark to add someone.' : 'Changes save as you go.'} The draft opens here when ${isHost ? 'you start it' : 'your league host starts it'}.`
        : paused && s.autoPaused
          ? `The draft paused itself, so nobody misses a turn. ${isHost || playing ? "Tap Resume when everyone's back." : ''}`
        : myTurn && paused
          ? "You're next when it resumes"
          : s.autopick
            ? 'Autopick is on.'
            : lastLine ?? (myTurn ? 'Tap Draft beside a gymnast' : practice ? 'The other teams pick on their own.' : 'The draft is on.');
    const onList = selected ? s.list.includes(selected.id) : false;

    const picker = (
        <FreeAgentPicker
            pool={pool}
            poolLimit={poolLimit}
            inRoom
            drafts
            draftList={listIds}
            drafting={myTurn && !paused && !s.autopick}
            onSave={playing ? toggleList : undefined}
            rostered={taken}
            draftedBy={draftedBy}
            // A host can pick for others between turns, so they see everyone then.
            myTeam={isHost && !myTurn && !practice ? undefined : myPicks}
            selected={new Set(selected ? [selected.id] : [])}
            onToggle={(g) => setSelected((cur) => (cur?.id === g.id ? null : g))}
            onOpen={setSheet}
        />
    );
    const listPanel = (
        <MyList
            compact={beside}
            list={s.list}
            taken={taken}
            team={myPicks}
            poolLimit={poolLimit}
            byId={byId}
            practice={practice}
            autopick={s.autopick}
            onAutopick={draft.setAutopick}
            onChange={draft.setList}
            onClear={(go) => askFirst({ kind: 'clear', go })}
            onUseGymcord={() => {
                const have = new Set(s.list);
                draft.setList([...s.list, ...gymcordRanked.filter((id) => !have.has(id) && !taken.has(id))]);
            }}
            onPick={myTurn && !paused ? setSelected : undefined}
            onOpen={setSheet}
        />
    );

    // Her stats, with the clock and the same buttons as the bar, so a turn isn't missed while reading.
    const sheetPick = sheet && s.picks.find((p) => p.gymnastId === sheet.id);
    const sheetListed = sheet ? s.list.includes(sheet.id) : false;
    const sheetEl = sheet && (
        <GymnastSheet
            gymnast={sheet}
            season={season.season}
            onClose={() => setSheet(null)}
            top={
                <div className={`ld-sheettop${myTurn && !paused ? ' ld-top--you' : ''}`}>
                    <strong>{turnLine}</strong>
                    <TurnClock endsAt={s.endsAt} pausedMs={s.pausedMs} seconds={s.seconds} mine={myTurn} />
                </div>
            }
            actions={
                sheetPick ? (
                    <span className="ld-sheetnote">{sheetPick.teamId === myTeamId ? 'On your team' : `Drafted by ${teamById.get(sheetPick.teamId)?.name}`}</span>
                ) : playing ? (
                    <>
                        <Button variant={myTurn || sheetListed ? 'secondary' : 'primary'} onClick={() => toggleList(sheet)}>
                            {sheetListed ? 'Take off draft list' : 'Add to draft list'}
                        </Button>
                        {!myTurn && isHost && onClock && (
                            <Button
                                variant="secondary"
                                disabled={busy}
                                onClick={() => {
                                    setSheet(null);
                                    askFirst({ kind: 'pickFor', g: sheet });
                                }}
                            >
                                Pick for {onClock.name}
                            </Button>
                        )}
                        {myTurn && (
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
    const tabs = (beside ? BESIDE_TABS : TABS).filter((t) => (prep ? t.value === 'pick' || t.value === 'list' : playing || t.value !== 'list'));
    const listCount = s.list.filter((id) => byId.has(id) && !taken.has(id)).length;
    const panels = (
        <>
            {/* Kept mounted so a search isn't lost when you check another tab. */}
            <div hidden={tab !== 'pick'}>
                {picker}
            </div>
            {tab === 'board' && boardView}
            {!beside && tab === 'list' && listPanel}
            {!beside && tab === 'teams' && teamView}
        </>
    );

    return (
        <main className={`page ld ld--room${selected || ask ? ' ld--picking' : ''}`}>
            <div className="ld-bar">
                {back}
                <div className="ld-tools">
                    {playing && (
                        <button type="button" className="tr-text-btn ld-tool" aria-label={sound.on ? 'Mute sound' : 'Turn on sound'} onClick={sound.toggle}>
                            <DraftIcon name={sound.on ? 'soundOn' : 'soundOff'} size={18} />
                            <span>{sound.on ? 'Mute sound' : 'Turn on sound'}</span>
                        </button>
                    )}
                    {!paused && isHost && !prep && (
                        <button type="button" className="tr-text-btn ld-tool" aria-label="Pause" title="Pause the draft" disabled={busy} onClick={() => (phone ? askFirst({ kind: 'pause' }) : draft.pause())}>
                            <PauseIcon size={18} />
                            <span>Pause</span>
                        </button>
                    )}
                    {isHost && !prep && (
                        <button type="button" className="tr-text-btn ld-tool" aria-label="Undo last pick" title="Undo last pick" disabled={busy || n === 0} onClick={() => askFirst({ kind: 'undo' })}>
                            <DraftIcon name="undo" size={18} />
                            <span>Undo last pick</span>
                        </button>
                    )}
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
                </div>
            </div>

            <div ref={markRef} className="ld-mark" />
            <div ref={pinRef} className={`ld-pin${small ? ' ld-pin--small' : ''}`}>
                <div className="ld-pin__in">
                    <section className={`ld-top${myTurn && !paused ? ' ld-top--you' : ''}${paused ? ' ld-top--paused' : ''}`} aria-label="On the clock">
                        <div className="ld-top__row">
                            <div className="ld-top__who">
                                {!prep && (
                                    <span className="ld-top__round">
                                        <span className="tr-kicker">
                                            Round {Math.floor(n / s.teams.length) + 1} of {s.rounds}
                                        </span>
                                        {timeLeft != null && <span className="ld-top__left">{phone ? `Ends in ${formatTimeLeft(timeLeft).replace('about ', '~')}` : `Draft ends in ${formatTimeLeft(timeLeft)}`}</span>}
                                    </span>
                                )}
                                <strong className="ld-top__turn">{turnLine}</strong>
                                {groupLine && !prep && <span className="ld-group">{groupLine}</span>}
                            </div>
                            {paused && (isHost || practice || (s.autoPaused && playing)) && (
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
                            ) : (
                                <TurnClock endsAt={s.endsAt} pausedMs={s.pausedMs} seconds={s.seconds} mine={myTurn} />
                            )}
                        </div>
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
                        <div className="ld-last">
                            <span aria-live="polite">{newsLine}</span>
                            {s.autopick && !draft.offline && (
                                <button type="button" className="dl-link" disabled={busy} onClick={() => draft.setAutopick(false)}>
                                    Turn off autopick
                                </button>
                            )}
                        </div>
                        {!prep && (
                            <div className="ld-turns">
                                <UpNext s={s} myTeamId={myTeamId} autopickers={draft.autopickers} />
                                {!small && boardButton}
                            </div>
                        )}
                    </section>
                    {myPicks.length > 0 && !statsHidden && (
                        <div className="ld-mine">
                            <EventAverages gymnasts={myPicks} upCount={upCount} label="Your team" />
                        </div>
                    )}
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
                    <div className={`dl-tabs ld-tabs${beside ? ' ld-tabs--beside' : ''}${beside && prep ? ' ld-tabs--two' : ''}`} role="tablist">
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
                </div>
            </div>
            <div className={beside && tab !== 'board' ? 'ld-beside' : undefined}>
                <div className="ld-panels">{panels}</div>
                {beside && tab !== 'board' && <aside className="ld-side">{side === 'list' ? listPanel : teamView}</aside>}
            </div>

            {selected && (
                <div className={`ld-pickbar${myTurn ? ' ld-pickbar--you' : ''}`} role="region" aria-label="Selected gymnast">
                    <div className="ld-pickbar__in">
                        <GymnastLine g={selected} onOpen={setSheet} aaTotal injuryIcon />
                        <div className="ld-pickbar__btns">
                            {!myTurn && isHost && onClock && (
                                <Button variant="secondary" className="ld-arm" disabled={busy} onClick={() => pick(selected)}>
                                    Pick for {onClock.name}
                                </Button>
                            )}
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
            {askBar && (
                <div className="ld-pickbar" role="region" aria-label={askBar.title}>
                    <div className="ld-pickbar__in">
                        <p className="ld-ask" role="status">
                            <strong>{askBar.title}</strong>
                            {askBar.text}
                        </p>
                        <div className="ld-pickbar__btns">
                            <Button variant="secondary" onClick={() => setAsk(null)}>
                                {askBar.no}
                            </Button>
                            <Button
                                className={`ld-arm${ask?.kind === 'clear' ? ' btn-danger' : ''}`}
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
        </main>
    );
}

// ---------------------------------------------------------------------------

function Lobby({
    draft,
    playing,
    withWhom,
    drawn,
    startAt,
    myTeamId,
    isHost,
    byId,
    poolLimit,
    onUseGymcord,
    onEditList,
    onStart
}: {
    draft: DraftControls;
    playing: boolean;
    /** Each team's partner or side, once it has one. */
    withWhom: Map<number, string | null>;
    /** What a team without one gets at the start: "a partner" or "a side". Null when there is nothing to get. */
    drawn: string | null;
    /** When the league planned to draft. Null in practice. */
    startAt: string | null;
    myTeamId: number;
    isHost: boolean;
    byId: Map<number, Gymnast>;
    poolLimit: PoolLimit;
    onUseGymcord: () => void;
    /** Add to your list or reorder it, in the same place you'd do it during the draft. */
    onEditList: () => void;
    onStart: () => void;
}) {
    const { s, practice, here } = draft;
    const statsHidden = useStatsHidden();
    const onSettings = (patch: SettingsPatch) => draft.settings(patch);
    function move(i: number, dir: -1 | 1) {
        const next = [...s.teams];
        [next[i], next[i + dir]] = [next[i + dir], next[i]];
        onSettings({ teams: next });
    }
    const isHere = (id: number) => id === myTeamId || Boolean(here?.has(id));
    const missing = drawn && s.teams.some((t) => !withWhom.get(t.id));
    const top = s.list.slice(0, 3).map((id) => byId.get(id)).filter((g): g is Gymnast => Boolean(g));

    return (
        <>
            <section className="tr-card ld-hero">
                {practice && <span className="tr-kicker">Practice draft</span>}
                <h1 className="tr-title">Live draft</h1>
                {practice ? (
                    <>
                        <p className="tr-meta">
                            Teams take turns picking until everyone has {s.rounds} gymnasts. Here the other teams pick on their own, and nothing changes your real roster.
                        </p>
                        <Button onClick={onStart}>Start practice draft</Button>
                    </>
                ) : (
                    <StartPanel draft={draft} startAt={startAt} isHost={isHost} onStart={onStart} />
                )}
                {statsHidden && <p className="tr-fine">{HARD_MODE_NOTE}</p>}
            </section>
            <div className="ld-lobby">
                {playing && (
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
                                <p className="tr-fine">Without a list, you get {siteChoice(poolLimit, statsHidden)} when your time runs out.</p>
                            </>
                        )}
                        {!practice && (
                            <label className="ls-check">
                                <input type="checkbox" checked={s.autopick} disabled={draft.busy} onChange={(e) => draft.setAutopick(e.target.checked)} />
                                Can't make it? Autopick from my list.
                            </label>
                        )}
                    </section>
                )}
                <section className="tr-card lw-who">
                    <div className="tr-card__head">
                        <h2>
                            {practice ? 'Teams' : 'Players'}{' '}
                            {!practice && (
                                <span className="tr-muted">
                                    {s.teams.filter((t) => isHere(t.id)).length} of {s.teams.length} here
                                </span>
                            )}
                        </h2>
                        {isHost && !s.random && (
                            <button type="button" className="tr-text-btn ld-quiet" onClick={() => onSettings({ teams: shuffled(s.teams) })}>
                                Shuffle
                            </button>
                        )}
                    </div>
                    {/* In order once there is one. Until then, whoever is here comes first. */}
                    <ol className={s.random ? 'lw-players' : 'ls-order'}>
                        {(s.random ? [...s.teams].sort((x, y) => Number(isHere(y.id)) - Number(isHere(x.id))) : s.teams).map((t, i) => (
                            <li key={t.id} className={practice || isHere(t.id) ? undefined : 'lw-away'}>
                                {!s.random && <span className="ls-order__n">{i + 1}</span>}
                                <TeamBadge color1={t.color1} color2={t.color2} size="sm" />
                                <span className="ls-order__name">
                                    {t.id === myTeamId ? 'You' : t.name}
                                    {withWhom.get(t.id) && <small className="ld-with">{withWhom.get(t.id)}</small>}
                                </span>
                                {!practice && isHere(t.id) && (
                                    <span className="lw-here" title="Here">
                                        <DraftIcon name="check" />
                                        <span className="sr-only">Here</span>
                                    </span>
                                )}
                                {isHost && !s.random && (
                                    <>
                                        <button type="button" aria-label={`Move ${t.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                                            ↑
                                        </button>
                                        <button type="button" aria-label={`Move ${t.name} down`} disabled={i === s.teams.length - 1} onClick={() => move(i, 1)}>
                                            ↓
                                        </button>
                                    </>
                                )}
                            </li>
                        ))}
                    </ol>
                    {missing && <p className="tr-fine">Anyone without {drawn} gets one at random when the draft starts.</p>}
                </section>
                <section className="tr-card lw-rules">
                    <h2>Draft rules</h2>
                    {isHost ? (
                        <>
                            <div className="ls-field">
                                <span className="ls-label">Team order</span>
                                <SegmentedToggle
                                    size="sm"
                                    value={s.random ? 'random' : 'set'}
                                    onChange={(v: 'random' | 'set') => onSettings(v === 'random' ? { random: true } : { random: false, teams: s.teams })}
                                    options={[
                                        { value: 'random', label: 'Random' },
                                        { value: 'set', label: 'Set it myself' }
                                    ]}
                                />
                                {s.random && <p className="tr-fine">Drawn when you start the draft.</p>}
                            </div>
                            <div className="ls-field">
                                <span className="ls-label">Turn order</span>
                                <Dropdown options={DRAFT_ORDER_OPTIONS} value={s.order} onChange={(v) => onSettings({ order: v as DraftOrder })} />
                            </div>
                            {!s.random && <Rounds s={s} myTeamId={myTeamId} />}
                            <div className="ls-field">
                                <span className="ls-label">Time for each pick</span>
                                <SegmentedToggle
                                    size="sm"
                                    value={String(s.seconds) as Clock}
                                    onChange={(v: Clock) => onSettings({ seconds: Number(v) })}
                                    options={[
                                        { value: '30', label: '30 sec' },
                                        { value: '60', label: '1 min' },
                                        { value: '90', label: '90 sec' },
                                        { value: '120', label: '2 min' }
                                    ]}
                                />
                            </div>
                        </>
                    ) : (
                        <>
                            <dl>
                                <div>
                                    <dt>Team order</dt>
                                    <dd>{s.random ? 'Random, drawn at the start' : 'Set by your league host'}</dd>
                                </div>
                                <div>
                                    <dt>Turn order</dt>
                                    <dd>{DRAFT_ORDER_OPTIONS.find((o) => o.value === s.order)?.label}</dd>
                                </div>
                                <div>
                                    <dt>Time for each pick</dt>
                                    <dd>{s.seconds} seconds</dd>
                                </div>
                                <div>
                                    <dt>Rounds</dt>
                                    <dd>{s.rounds}</dd>
                                </div>
                            </dl>
                            {!s.random && <Rounds s={s} myTeamId={myTeamId} />}
                        </>
                    )}
                </section>
            </div>
        </>
    );
}

/** Before a real draft: when it is, who's here, and for the host a way to start it. */
function StartPanel({ draft, startAt, isHost, onStart }: { draft: DraftControls; startAt: string | null; isHost: boolean; onStart: () => void }) {
    const { s, here, busy } = draft;
    const [sure, setSure] = useState(false);
    const season = useSeason();
    const total = s.teams.length;
    const count = s.teams.filter((t) => here?.has(t.id)).length;
    const early = Boolean(startAt && season.now.getTime() < new Date(startAt).getTime());
    let action: ReactNode;
    if (!isHost) action = null;
    else if (total < 2) action = <p className="tr-meta">You need at least two teams to draft. Invite your players first.</p>;
    else if (sure && (count < total || early)) {
        action = (
            <>
                <p className="tr-meta">
                    {count < total
                        ? `${total - count === 1 ? "1 player isn't" : `${total - count} players aren't`} here yet. When their time runs out, the site picks for them.`
                        : "It's earlier than planned, but everyone is here."}{' '}
                    No one can join the league once you start.
                </p>
                <div className="ld-actions">
                    <Button disabled={busy} onClick={onStart}>
                        Start now
                    </Button>
                    <Button variant="tertiary" onClick={() => setSure(false)}>
                        Wait
                    </Button>
                </div>
            </>
        );
    } else {
        action = (
            <Button disabled={busy} onClick={() => (count < total || early ? setSure(true) : onStart())}>
                Start the draft
            </Button>
        );
    }
    return (
        <>
            <p className="tr-meta">
                {startAt && <strong>{formatLock(new Date(startAt))}. </strong>}
                {isHost ? `${count} of ${total} ${total === 1 ? 'player is' : 'players are'} here. Everyone drafts ${s.rounds} gymnasts.` : 'It opens here when your league host starts it.'}
            </p>
            {action}
        </>
    );
}

/** The first three rounds as team colors, so the turn order can be seen instead of explained. */
function Rounds({ s, myTeamId }: { s: DraftState; myTeamId: number }) {
    return (
        <div className="ld-rounds">
            {[0, 1, 2].filter((r) => r < s.rounds).map((r) => (
                <div key={r} className="ld-rounds__row">
                    <span className="ls-label">Round {r + 1}</span>
                    <ol>
                        {s.teams.map((_, i) => {
                            const t = teamForPick(s, r * s.teams.length + i);
                            return (
                                <li key={t.id} className={t.id === myTeamId ? 'ld-rounds--you' : ''} title={t.name}>
                                    <TeamBadge color1={t.color1} color2={t.color2} size="sm" />
                                    <span className="sr-only">{t.name}</span>
                                </li>
                            );
                        })}
                    </ol>
                </div>
            ))}
        </div>
    );
}

function TurnClock({ endsAt, pausedMs, seconds, mine }: { endsAt: number | null; pausedMs: number | null; seconds: number; mine: boolean }) {
    const [, tick] = useState(0);
    useEffect(() => {
        if (endsAt == null) return;
        const id = window.setInterval(() => tick((x) => x + 1), 250);
        return () => window.clearInterval(id);
    }, [endsAt]);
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
function UpNext({ s, myTeamId, autopickers }: { s: DraftState; myTeamId: number; autopickers: Set<number> }) {
    const n = s.picks.length;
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
    list,
    taken,
    team,
    poolLimit,
    byId,
    practice,
    autopick,
    onAutopick,
    onChange,
    onClear,
    onUseGymcord,
    onPick,
    onOpen
}: {
    /** In the narrow column beside the draft pool. */
    compact: boolean;
    list: number[];
    taken: { has: (id: number) => boolean };
    /** Who you've drafted so far. */
    team: Gymnast[];
    poolLimit: PoolLimit;
    byId: Map<number, Gymnast>;
    practice: boolean;
    autopick: boolean;
    onAutopick: (on: boolean) => void;
    onChange: (list: number[]) => void;
    /** Asks first, then runs what it was given. */
    onClear: (go: () => void) => void;
    onUseGymcord: () => void;
    /** Set on your turn: choose a gymnast, then confirm in the bar at the bottom. */
    onPick?: (g: Gymnast) => void;
    onOpen: (g: Gymnast) => void;
}) {
    const statsHidden = useStatsHidden();
    const [limit, setLimit] = useState(LIST_SHOWN);
    const [pasting, setPasting] = useState(false);
    const [note, setNote] = useState<{ text: string; undo: number[] } | null>(null);
    /** The list as it was when a drag began. Someone being drafted mid-drag mustn't shift the rows under your finger. */
    const [held, setHeld] = useState<number[] | null>(null);
    const olRef = useRef<HTMLOListElement>(null);
    const focusRef = useRef<string | null>(null);
    /** The newest list, for when the answer comes a while after the question. */
    const latest = useRef(list);
    latest.current = list;
    const ids = held ?? list;
    const gymnasts = useMemo(() => ids.flatMap((id) => byId.get(id) ?? []), [ids, byId]);
    const view = useListView(gymnasts);
    const shown = view.rows.slice(0, limit);
    const name = (id: number) => `${byId.get(id)?.firstName} ${byId.get(id)?.lastName}`;

    function moveTo(from: number, to: number) {
        const order = gymnasts.map((g) => g.id);
        if (from === to || from < 0 || to < 0 || from >= order.length || to >= order.length) return;
        const [id] = order.splice(from, 1);
        order.splice(to, 0, id);
        if (!list.includes(id)) {
            setNote({ text: `${name(id)} was just drafted`, undo: [] });
            return;
        }
        const now = new Set(list);
        const next = order.filter((x) => now.has(x));
        setNote({ text: `Moved ${name(id)} to ${next.indexOf(id) + 1}`, undo: list });
        onChange(next);
    }
    const actions = useRowActions({
        count: () => gymnasts.length,
        move: (from, to, focus) => {
            // An arrow key can't push a row past the ones on screen.
            if (to < 0 || to >= (focus?.startsWith('[data-grip') ? shown.length : gymnasts.length)) return;
            focusRef.current = focus ?? null;
            moveTo(from, to);
        },
        open: onOpen,
        remove: (g) => {
            setNote({ text: `Removed ${name(g.id)}`, undo: list });
            onChange(list.filter((x) => x !== g.id));
        },
        pick: (g) => onPick?.(g)
    });
    useDragToReorder(olRef, !pasting && gymnasts.length > 0 && !view.arranged, moveTo, (on) => setHeld(on ? list : null));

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
                <h2 className="tr-h2">Draft list ({gymnasts.length})</h2>
                <span className="ld-listlinks">
                    <button type="button" className="dl-link" onClick={() => setPasting(!pasting)}>
                        {pasting ? 'Back to my list' : 'Paste a list'}
                    </button>
                    {!pasting && gymnasts.length > 0 && (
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
                <span className="ld-autopick">
                    <label className="tr-toggle">
                        <input type="checkbox" checked={autopick} onChange={(e) => onAutopick(e.target.checked)} />
                        <MagicWandIcon size={18} />
                        Autopick for me
                    </label>
                    <HelpTip label="What is autopick?">
                        On your turn, the site picks the top gymnast left on your draft list. If your list is empty, you get {siteChoice(poolLimit, statsHidden)}.
                        {!practice && ' It also turns on if you miss two turns in a row.'}
                    </HelpTip>
                </span>
            </div>
            {pasting ? (
                <DraftListPaste
                    poolLimit={poolLimit}
                    onList={new Set(list)}
                    taken={taken}
                    onAdd={(gs) => {
                        onChange([...list, ...gs.map((g) => g.id)]);
                        setNote({ text: `Added ${gs.length} from your pasted list`, undo: list });
                        setPasting(false);
                    }}
                />
            ) : gymnasts.length === 0 ? (
                <div className="ld-empty">
                    {bar}
                    <p className="tr-fine">Add gymnasts you want next from the Draft pool tab. If your time runs out, you get the top one still free.</p>
                    {!statsHidden && (
                        <Button variant="secondary" onClick={onUseGymcord}>
                            Use the Gymcord list
                        </Button>
                    )}
                </div>
            ) : (
                <>
                    {(!compact || gymnasts.length > 12) && view.box}
                    {bar}
                    {view.none}
                    {view.event === 'all' && <EventHeads gymnasts={shown.map((r) => r.g)} />}
                    <ol className="dls__list ld-mylist" ref={olRef} style={rankRoom(gymnasts.length)}>
                        {shown.map(({ g, index, stats }, at) => (
                            <DraftRow key={g.id} g={g} index={index} at={at} event={view.event} stats={stats} canDrag={!view.arranged} canPick={schoolmate(poolLimit, g, team) ? 'school' : onPick ? 'now' : 'later'} actions={actions} />
                        ))}
                    </ol>
                </>
            )}
            {!pasting && view.rows.length > limit && (
                <button type="button" className="dls__more" onClick={() => setLimit((x) => x + 60)}>
                    Show more ({view.rows.length - limit} left)
                </button>
            )}
        </div>
    );
}

interface Side {
    id: number;
    name: string;
    /** The side you're on. */
    mine: boolean;
    teams: SideTeam[];
}

/** Both sides' scoring potential, to watch while you pick. Opens your whole side. */
function SidesLine({ sides, countScore, choice, onOpen }: { sides: Side[]; countScore: number; choice: PotentialChoice; onOpen: () => void }) {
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

function TeamPanel({
    top,
    s,
    byId,
    teamId,
    upCount,
    countScore,
    choice,
    options,
    withWhom,
    onTeam,
    onOpen
}: {
    s: DraftState;
    byId: Map<number, Gymnast>;
    teamId: number;
    upCount: number;
    countScore: number;
    choice: PotentialChoice;
    options: { value: string; label: string }[];
    /** The options say who each team is with, so they need more room. */
    withWhom: boolean;
    onTeam: (id: number) => void;
    onOpen: (g: Gymnast) => void;
    /** Takes the place of the heading. */
    top?: ReactNode;
}) {
    const statsHidden = useStatsHidden();
    const mine = s.picks
        .map((p, i) => ({ ...p, round: Math.floor(i / s.teams.length) + 1 }))
        .filter((p) => p.teamId === teamId)
        .map((p) => ({ ...p, g: byId.get(p.gymnastId) }))
        .filter((p): p is typeof p & { g: Gymnast } => Boolean(p.g));
    return (
        <div className="ld-panel">
            <div className="tr-card__head">
                {top}
                <h2 className="tr-h2">
                    {top ? <span className="ld-count">{mine.length}/{s.rounds} picked</span> : <>Team <span className="tr-muted">{mine.length}/{s.rounds}</span></>}
                </h2>
                <div className={`ld-teampick${withWhom ? ' ld-teampick--with' : ''}`}>
                    <Dropdown
                        options={options}
                        value={String(teamId)}
                        onChange={(v) => onTeam(Number(v))}
                    />
                </div>
            </div>
            {!statsHidden && <ScoringPotential gymnasts={mine.map((p) => p.g)} upCount={upCount} countScore={countScore} choice={choice} />}
            {mine.length === 0 ? (
                <p className="tr-muted">No picks yet.</p>
            ) : (
                <div className="ld-roster">
                    <EventHeads gymnasts={mine.map((p) => p.g)} />
                    <ol className="ls-order ld-scroll">
                        {mine.map((p) => (
                            <li key={p.gymnastId}>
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

/** Every pick: a row for each round, a column for each team. */
function Board({ s, byId, myTeamId, onOpen }: { s: DraftState; byId: Map<number, Gymnast>; myTeamId: number; onOpen: (g: Gymnast) => void }) {
    const n = s.picks.length;
    const T = s.teams.length;
    const nowRef = useRef<HTMLTableCellElement>(null);
    useEffect(() => {
        // Scroll the board itself, never the page.
        const cell = nowRef.current;
        const box = cell?.closest<HTMLElement>('.ld-board');
        if (!cell || !box) return;
        // The middle of the part that's on screen, below the names.
        const head = box.querySelector('thead')?.offsetHeight ?? 0;
        const seen = Math.min(box.clientHeight, window.innerHeight - box.getBoundingClientRect().top);
        box.scrollTo({ left: cell.offsetLeft - box.clientWidth / 2, top: cell.offsetTop - head - Math.max(0, (seen - head - cell.offsetHeight) / 2) });
    }, [n]);
    const cells = useMemo(() => {
        const m = new Map<string, number>();
        for (let i = 0; i < totalPicks(s); i++) m.set(`${Math.floor(i / T)}:${teamForPick(s, i).id}`, i);
        return m;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [s.teams, s.order, s.rounds]);
    return (
        <div className="ld-board" tabIndex={0} aria-label="Draft board">
            <table>
                <thead>
                    <tr>
                        <th scope="col">
                            <span className="sr-only">Round</span>
                        </th>
                        {s.teams.map((t) => (
                            <th key={t.id} scope="col" className={t.id === myTeamId ? 'ld-board--you' : ''}>
                                <TeamBadge color1={t.color1} color2={t.color2} teamName={t.id === myTeamId ? 'You' : t.name} size="sm" />
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {Array.from({ length: s.rounds }, (_, r) => (
                        <tr key={r}>
                            <th scope="row">{r + 1}</th>
                            {s.teams.map((t) => {
                                const i = cells.get(`${r}:${t.id}`)!;
                                const g = i < n ? byId.get(s.picks[i].gymnastId) : undefined;
                                const now = i === n && s.phase === 'live';
                                return (
                                    <td key={t.id} ref={now ? nowRef : undefined} className={`${t.id === myTeamId ? 'ld-board--you' : ''}${now ? ' ld-board--now' : ''}`}>
                                        {g ? (
                                            <button type="button" className="tr-linkish" onClick={() => onOpen(g)}>
                                                <SchoolLogo team={g.team} size={20} />
                                                <span>
                                                    {g.firstName} <strong>{g.lastName}</strong>
                                                </span>
                                            </button>
                                        ) : (
                                            <span className="ld-board__n">{now ? 'Picking' : i < n ? 'Skipped' : i + 1}</span>
                                        )}
                                    </td>
                                );
                            })}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

/** The draft board on phones: every pick in one list, newest first, so nothing scrolls sideways. */
function PickLog({ s, byId, myTeamId, onOpen }: { s: DraftState; byId: Map<number, Gymnast>; myTeamId: number; onOpen: (g: Gymnast) => void }) {
    const T = s.teams.length;
    const n = s.picks.length;
    const last = Math.min(n, totalPicks(s) - 1);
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
                                    {g ? (
                                        <button type="button" className="tr-linkish" onClick={() => onOpen(g)}>
                                            <SchoolLogo team={g.team} size={22} />
                                            <strong>
                                                {g.firstName} {g.lastName}
                                            </strong>
                                        </button>
                                    ) : (
                                        <span className="tr-muted">{i === n ? 'Picking' : 'Skipped'}</span>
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
