import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useHoldPage } from './backToTab';
import type { DraftOrder } from './api';
import { syncDiscord, tellTurnNow } from './discord';
import { themeSpin, type DraftState, type DraftTeam } from './liveDraft';
import { wheelAt, type Round } from './roundThemes';
import { pollWait } from './draftPolling';
import type { Spin, Wheel } from './wheel';
import { useRefresh } from './refresh';
import { fetchLeagueTeams } from './standings';
import { supabase } from './supabase';
import { tradeErrorMessage } from './trades';

/**
 * A live draft shared by everyone in the league. The database owns the draft
 * (db/migrations/20261222_live_draft.sql): whose turn it is, the clock, and
 * every pick. This hook asks it for changes every few seconds and sends
 * it what this player does.
 */

export interface CanceledDraft {
    by: string | null;
    by_id: string | null;
    picks: number;
    /** When (database clock, ms). */
    at: number;
    /** How many times this league's draft has been canceled. */
    times: number;
}

/** The newest spin, as the database sends it. `ago` is how long since it was spun (ms). */
export interface SpinView {
    n: number;
    team: number | null;
    school: number;
    gymnast: number | null;
    options: number[];
    choices: number;
    /** These three are missing until the database step for holding is applied. `ring` only comes with a gymnast wheel, while the spin is new. */
    ring?: number[] | null;
    hold?: number | null;
    luck?: number | null;
    ago: number;
}

/** `at` is when it was spun by this device's clock, whose difference to the database's is `skew` (ms). */
export const toSpin = (s: SpinView | null | undefined, now: number, skew: number): Spin | null =>
    s ? { n: s.n, teamId: s.team, schoolId: s.school, gymnastId: s.gymnast, options: s.options, choices: s.choices, ring: s.gymnast == null ? s.options : s.ring ?? undefined, hold: s.hold, luck: s.luck, at: now - s.ago - skew } : null;

/** What the live_draft_* database functions return. */
export interface DraftView {
    /** Database clock (ms), so a wrong clock on someone's phone doesn't matter. */
    now: number;
    phase: 'lobby' | 'live' | 'done';
    teams: number[];
    order: DraftOrder;
    /** The order gets drawn when the draft starts. Missing until the database step for this is applied. */
    random?: boolean;
    rounds: number;
    seconds: number;
    /** Missing until the database step for wheels is applied. */
    wheel?: Wheel | null;
    /** Missing until the database step for it is applied. */
    wheel_ready?: boolean;
    spin?: SpinView | null;
    /** Rows of the league's themes in the order they were spun, and how long ago the last one was (ms). Null when no wheel picks them. */
    theme_order?: number[] | null;
    theme_ago?: number | null;
    theme_spin?: Pick<Spin, 'ring' | 'hold' | 'luck'> | null;
    n: number;
    undos: number;
    ends_at: number | null;
    paused_ms: number | null;
    /** Missing until the database step for this is applied. */
    auto_paused?: boolean;
    /** Missing until the database step for slow drafts is applied. */
    slow?: boolean;
    finish_by?: number | null;
    slow_seconds?: number | null;
    autopick: boolean;
    /** Before the start: the last time the league host canceled this draft. Missing until the database step for this is applied. */
    canceled?: CanceledDraft | null;
    /** Before the start: the planned time (ms), or null without one. Missing until the same step. */
    start_at?: number | null;
    /** A slow draft that starts once the league is full. */
    when_full?: boolean | null;
    /** The host made a spec link, so other members can watch. Missing until the database step for this is applied. */
    watch?: boolean;
    /** Teams whose player has the draft room open. */
    here: number[];
    /** Teams on autopick. The database does not send this yet, so only your own shows. */
    autopickers?: number[];
    /** The picks from this number on: [team, gymnast, automatic]. */
    from: number;
    picks: [number | null, number | null, boolean][];
}

export type SettingsPatch = Partial<Pick<DraftState, 'order' | 'random' | 'seconds' | 'teams' | 'wheel' | 'readyOnly'>>;

export interface Held {
    ring: number[];
    ago: number;
}

export interface DraftControls {
    s: DraftState;
    /** One browser playing against made-up opponents, or a real draft. */
    practice: boolean;
    /** Waiting for the database to confirm what you just did. */
    busy: boolean;
    /** Several updates in a row have failed. */
    offline: boolean;
    /** Teams in the draft room now. Null in practice. */
    here: Set<number> | null;
    /** Teams the site is picking for. */
    autopickers: Set<number>;
    settings: (patch: SettingsPatch) => void;
    start: () => void;
    /** Resolves to false if the pick didn't go through. */
    pick: (gymnastId: number) => Promise<boolean>;
    /** Pressing Spin: what's on the wheel, in the order it goes by, and how long ago this turn's first press was (ms). Null when there's nothing to hold. */
    hold: (theme: boolean) => Promise<Held | null>;
    /** Letting go of a wheel that was held this long (ms): for this round's theme, or for your turn. A gymnast wheel picks at the same time. False if it didn't go through. */
    letGo: (theme: boolean, hold: number) => Promise<boolean>;
    pause: () => void;
    resume: () => void;
    undo: () => void;
    /** Throws out every pick and goes back to waiting for the start. Not in practice. */
    cancel?: () => Promise<boolean>;
    canceled?: CanceledDraft | null;
    /** The planned time as it is now (ms). Undefined until the database says. */
    startAt?: number | null;
    /** Other members can watch this draft with a spec link. */
    watched?: boolean;
    setList: (list: number[]) => void;
    setAutopick: (on: boolean) => void;
    /** Host, before a real draft: slow or ordinary. */
    slowSettings?: (patch: { slow: boolean }) => void;
    /** A slow draft that starts once the league is full. Undefined until the page has asked. */
    whenFull?: boolean;
    /** Host, slow drafts: seconds for each pick, or null to let the site work it out. True once it's saved. */
    setTurnTime?: (seconds: number | null) => Promise<boolean>;
}

/** Applies a reply to what we already have, or returns null if we've seen a newer one. */
export function mergeView<V extends { now: number; undos: number; from: number; picks: unknown[] }>(prev: V | null, next: V): V | null {
    if (prev && (next.now < prev.now || next.undos < prev.undos)) return null;
    if (next.from === 0) return next;
    // Only the new picks came back. Without the ones before them, ask again from the start.
    if (!prev || prev.undos !== next.undos || prev.picks.length < next.from) return null;
    return { ...next, from: 0, picks: [...prev.picks.slice(0, next.from), ...next.picks] };
}

const NOBODY: ReadonlySet<number> = new Set();

/**
 * The draft room leaves drafted gymnasts off your list. They keep their place in the saved one,
 * so it's whole again if a pick is taken back or the draft is canceled.
 * Gymnasts in `hidden` keep theirs too: a leftover league leaves out your other teams, and those can still change.
 */
export function keepTaken(before: number[], shown: number[], view: Pick<DraftView, 'picks'> | null, hidden: ReadonlySet<number> = NOBODY): number[] {
    if (shown.length === 0) return [];
    const taken = new Set([...hidden, ...(view?.picks ?? []).map(([, g]) => g)]);
    const out = shown.filter((id) => !taken.has(id));
    before.forEach((id, i) => {
        if (!taken.has(id)) return;
        let at = 0;
        for (let j = i - 1; j >= 0 && at === 0; j--) at = out.indexOf(before[j]) + 1;
        out.splice(at, 0, id);
    });
    return out;
}

export function useSharedDraft({
    leagueId,
    myTeamId,
    initialTeams,
    initialList,
    hidden = NOBODY,
    grouped,
    startAt,
    league,
    onError
}: {
    leagueId: number;
    myTeamId: number;
    initialTeams: DraftTeam[];
    initialList: number[];
    /** Who's on that list but can't be picked, so the room doesn't show them. Has to stay the same set. */
    hidden?: ReadonlySet<number>;
    /** A Versus or Duel league, so teams have sides or partners. */
    grouped: boolean;
    /** Planned start (ms), so waiting for it days ahead asks less often. */
    startAt?: number | null;
    /** Its themes and its own wheel. These can't change once the draft is on. */
    league: { draftWheel: Wheel | null; themes: Round[] | null; themesSpun: boolean; themesOwn: boolean };
    onError: (message: string) => void;
}): DraftControls | null {
    const [view, setView] = useState<DraftView | null>(null);
    const [teams, setTeams] = useState(initialTeams);
    const [list, setListState] = useState(initialList);
    const [busy, setBusy] = useState(false);
    const [failures, setFailures] = useState(0);
    /** Host's lobby changes that haven't been confirmed yet, shown straight away. */
    const [patch, setPatch] = useState<SettingsPatch>({});

    const latest = useRef<DraftView | null>(null);
    /** Database time minus this device's time, from the quickest reply so far. */
    const skew = useRef({ rtt: Infinity, ms: 0 });
    const busyRef = useRef(false);
    const errorRef = useRef(onError);
    errorRef.current = onError;

    const call = useCallback(async (fn: string, args: Record<string, unknown> = {}, delta = true): Promise<DraftView> => {
        const have = delta ? { p_have: latest.current?.n ?? null, p_undos: latest.current?.undos ?? null } : {};
        const sent = Date.now();
        const { data, error } = await supabase.rpc(fn, { p_league: leagueId, ...args, ...have });
        if (error) throw error;
        const v = data as DraftView;
        const rtt = Date.now() - sent;
        if (rtt < skew.current.rtt) skew.current = { rtt, ms: v.now - (sent + rtt / 2) };
        const merged = mergeView(latest.current, v);
        if (merged) {
            latest.current = merged;
            setView(merged);
        }
        setFailures(0);
        return v;
    }, [leagueId]);

    // Keep up with everyone else.
    useEffect(() => {
        let stopped = false;
        let timer = 0;
        let running = false;
        async function sync() {
            window.clearTimeout(timer);
            if (stopped || running) return;
            running = true;
            try {
                await call('live_draft_sync');
            } catch (e) {
                // The host removed them, so there's nothing to wait for.
                if (!stopped && /not in this league/.test((e as { message?: string }).message ?? '')) {
                    stopped = true;
                    errorRef.current(tradeErrorMessage(e));
                }
                if (!stopped) setFailures((x) => x + 1);
            }
            running = false;
            if (stopped) return;
            const v = latest.current;
            if (v?.phase === 'done') return;
            const wait = pollWait(v, myTeamId, document.hidden, Date.now() + skew.current.ms, v?.start_at === undefined ? startAt : v.start_at);
            timer = window.setTimeout(sync, wait);
        }
        const onVisible = () => {
            if (!document.hidden) sync();
        };
        sync();
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('online', sync);
        return () => {
            stopped = true;
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('online', sync);
        };
    }, [call, myTeamId, startAt]);

    const loadTeams = useCallback(async () => setTeams((await fetchLeagueTeams(leagueId)).map(toDraftTeam)), [leagueId]);
    useRefresh(() => Promise.all([call('live_draft_sync'), grouped ? loadTeams().catch(() => {}) : null]));

    // Whoever has no side or partner gets one when the draft starts, so look again then. Keeps trying, because people need to know.
    const [settled, setSettled] = useState(() => initialTeams.every((t) => t.group != null));
    const started = view != null && view.phase !== 'lobby';
    useEffect(() => {
        if (!grouped) return;
        // A host can still move people around while everyone waits.
        if (!started) {
            if (view) setSettled(false);
            return;
        }
        if (settled) return;
        let stopped = false;
        let timer = 0;
        const look = () =>
            loadTeams().then(
                () => !stopped && setSettled(true),
                () => !stopped && (timer = window.setTimeout(look, 5000))
            );
        look();
        return () => {
            stopped = true;
            window.clearTimeout(timer);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [grouped, started, view == null, settled, loadTeams]);

    // Keep the phone awake while the draft is on.
    const live = view?.phase === 'live' && !view.slow;
    useHoldPage(live);
    useEffect(() => {
        if (!live || !('wakeLock' in navigator)) return;
        let lock: WakeLockSentinel | null = null;
        let off = false;
        const ask = () => {
            if (document.hidden) return;
            navigator.wakeLock.request('screen').then(
                (l) => (off ? void l.release() : void (lock = l)),
                () => {}
            );
        };
        ask();
        document.addEventListener('visibilitychange', ask);
        return () => {
            off = true;
            document.removeEventListener('visibilitychange', ask);
            lock?.release().catch(() => {});
        };
    }, [live]);

    // Someone joined while the draft room was open.
    const unknown = view && view.phase === 'lobby' ? view.teams.filter((id) => !teams.some((t) => t.id === id)).join() : '';
    useEffect(() => {
        if (!unknown) return;
        loadTeams().catch(() => {});
    }, [unknown, loadTeams]);

    /** Runs one action at a time, and says so if it didn't work. */
    const act = useCallback(async (fn: string, args: Record<string, unknown> = {}, delta = true): Promise<boolean> => {
        if (busyRef.current) return false;
        busyRef.current = true;
        setBusy(true);
        try {
            await call(fn, args, delta);
            return true;
        } catch (e) {
            errorRef.current(tradeErrorMessage(e));
            call('live_draft_sync').catch(() => {});
            return false;
        } finally {
            busyRef.current = false;
            setBusy(false);
        }
    }, [call]);

    // Lobby settings: show the change now, save once the host stops tapping.
    const patchRef = useRef<SettingsPatch>({});
    const patchTimer = useRef(0);
    const saving = useRef<Promise<void>>(Promise.resolve());
    const savePatch = useCallback(() => {
        window.clearTimeout(patchTimer.current);
        const p = patchRef.current;
        if (Object.keys(p).length === 0) return saving.current;
        saving.current = saving.current.then(async () => {
            try {
                if (p.random) {
                    const { error } = await supabase.rpc('use_random_draft_order', { p_league: leagueId });
                    if (error) throw error;
                }
                if ('wheel' in p) await call('wheel_settings', { p_wheel: p.wheel ?? null, ...(p.wheel && p.readyOnly !== undefined && { p_ready_only: p.readyOnly }) }, false);
                if (p.order || p.random !== undefined || p.seconds || p.teams) await call(
                    'live_draft_settings',
                    // Saving an order also turns the random draw off.
                    { p_member_ids: p.random ? null : p.teams?.map((t) => t.id) ?? null, p_order: p.order ?? null, p_seconds: p.seconds ?? null },
                    false
                );
                syncDiscord(leagueId); // the league's post and rules on Discord say all of these
            } catch (e) {
                errorRef.current(tradeErrorMessage(e));
            }
            if (patchRef.current === p) {
                patchRef.current = {};
                setPatch({});
            }
        });
        return saving.current;
    }, [call, leagueId]);
    const settings = useCallback((next: SettingsPatch) => {
        patchRef.current = { ...patchRef.current, ...next };
        setPatch(patchRef.current);
        window.clearTimeout(patchTimer.current);
        patchTimer.current = window.setTimeout(savePatch, 400);
    }, [savePatch]);

    // Draft list: same idea, and saved on the way out if a change is still waiting.
    const listTimer = useRef(0);
    const unsaved = useRef<number[] | null>(null);
    const fullList = useRef(initialList);
    const saveList = useCallback(async () => {
        window.clearTimeout(listTimer.current);
        const ids = unsaved.current;
        if (!ids) return;
        unsaved.current = null;
        const { error } = await supabase.rpc('save_draft_list', { p_member: myTeamId, p_gymnast_ids: ids });
        if (error) {
            if (!unsaved.current) unsaved.current = ids;
            errorRef.current("Your draft list didn't save. Check your connection and change it again.");
        }
    }, [myTeamId]);
    const setList = useCallback((shown: number[]) => {
        const ids = keepTaken(fullList.current, shown, latest.current, hidden);
        fullList.current = ids;
        setListState(ids);
        unsaved.current = ids;
        window.clearTimeout(listTimer.current);
        listTimer.current = window.setTimeout(saveList, 500);
    }, [saveList, hidden]);
    useEffect(() => {
        const flush = () => {
            if (document.hidden) saveList();
        };
        document.addEventListener('visibilitychange', flush);
        return () => {
            document.removeEventListener('visibilitychange', flush);
            saveList();
            savePatch();
        };
    }, [saveList, savePatch]);

    const s = useMemo((): DraftState | null => {
        if (!view) return null;
        const byId = new Map(teams.map((t) => [t.id, t]));
        const picks = view.picks.map(([teamId, gymnastId, auto]) => ({ teamId: teamId ?? 0, gymnastId: gymnastId ?? 0, auto }));
        const taken = new Set(picks.map((p) => p.gymnastId));
        const order = view.theme_order ?? [];
        const inOrder = view.teams.map((id) => byId.get(id) ?? { id, name: 'New player', color1: null, color2: null });
        return {
            v: 1,
            phase: view.phase,
            teams: inOrder,
            order: view.order,
            random: view.random ?? false,
            rounds: view.rounds,
            seconds: view.seconds,
            slow: view.slow ?? false,
            finishBy: view.finish_by ?? null,
            ownSeconds: view.slow_seconds,
            // During the draft, the database says what's on this turn's wheel. The rounds' own wheels are in the themes.
            wheel: league.themes && view.phase === 'live' ? league.draftWheel : view.wheel,
            themes: league.themes,
            themesSpun: league.themesSpun,
            themesOwn: league.themesOwn,
            themeOrder: view.theme_order ?? [],
            readyOnly: view.wheel_ready,
            spin: toSpin(view.spin, view.now, skew.current.ms),
            themeSpin: order.length > 0 && view.theme_ago != null ? themeSpin({ teams: inOrder, order: view.order, themes: league.themes, themesOwn: league.themesOwn }, order.slice(0, -1), order[order.length - 1], view.now - view.theme_ago - skew.current.ms, view.theme_spin ?? undefined) : null,
            picks,
            endsAt: view.ends_at == null ? null : view.ends_at - skew.current.ms,
            pausedMs: view.paused_ms,
            autoPaused: view.auto_paused ?? false,
            list: list.filter((id) => !taken.has(id) && !hidden.has(id)),
            autopick: view.autopick,
            ...(view.phase === 'lobby' ? patch : {})
        };
    }, [view, teams, list, patch, hidden, league]);
    const here = useMemo(() => new Set(view?.here ?? []), [view]);
    const autopickers = useMemo(() => new Set(view?.autopickers ?? []), [view]);

    if (!s) return null;
    const n = s.picks.length;
    /** For what changes whose turn it is. In a slow draft, the bot says so on Discord. */
    const turn = async (fn: string, args: Record<string, unknown> = {}, delta = true) => {
        const ok = await act(fn, args, delta);
        if (ok && s.slow) tellTurnNow();
        return ok;
    };
    return {
        s,
        practice: false,
        busy,
        offline: failures >= 3,
        here,
        autopickers,
        settings,
        start: () => void savePatch().then(() => turn('live_draft_start', {}, false)),
        pick: (gymnastId) => turn('live_draft_pick', { p_n: n, p_gymnast: gymnastId }),
        hold: async (theme) => {
            const { data, error } = await supabase.rpc('live_draft_hold', { p_league: leagueId, p_n: n, p_theme: theme });
            if (error?.code === 'PGRST202') {
                // The database step for holding isn't there, so it's an ordinary spin.
                await act(theme ? 'live_draft_spin_theme' : 'live_draft_spin', { p_n: n });
                return null;
            }
            if (error) {
                onError(tradeErrorMessage(error));
                call('live_draft_sync').catch(() => {});
                return null;
            }
            if (data.spun) {
                // On another device, or just before losing the connection.
                call('live_draft_sync').catch(() => {});
                return null;
            }
            return data as Held;
        },
        // On a school wheel it's still their turn, so there's nothing new for Discord.
        letGo: (theme, hold) => (!theme && wheelAt(s, n) === 'gymnast' ? turn : act)(theme ? 'live_draft_spin_theme' : 'live_draft_spin', { p_n: n, p_hold: Math.round(hold) }),
        pause: () => void act('live_draft_pause', { p_paused: true }),
        resume: () => void act('live_draft_pause', { p_paused: false }),
        undo: () => void turn('live_draft_undo', { p_n: n }, false),
        cancel: () => act('live_draft_cancel', { p_n: n }, false),
        canceled: view?.canceled,
        startAt: view?.start_at,
        whenFull: view?.when_full ?? undefined,
        watched: view?.watch,
        setList,
        slowSettings: (p) => void act('slow_draft_settings', { p_slow: p.slow }, false),
        setTurnTime: async (seconds) => {
            const saved = await act('slow_draft_time', { p_seconds: seconds }, false);
            if (saved) syncDiscord(leagueId); // the league's rules on Discord say the limit
            return saved;
        },
        // The list goes first: turning autopick on can use it seconds later.
        setAutopick: (on) => void saveList().then(() => act('live_draft_set_autopick', { p_on: on }))
    };
}

/** True if the draft is under way. Not knowing in time counts as no: the Draft tab keeps asking, and opens the draft room when it hears. */
export async function draftIsOn(leagueId: number, waitMs = 3000): Promise<boolean> {
    const asked = Promise.resolve(supabase.rpc('live_draft_sync', { p_league: leagueId, p_have: null, p_undos: null })).then(
        ({ data }) => (data as DraftView | null)?.phase === 'live',
        () => false
    );
    return Promise.race([asked, new Promise<boolean>((done) => window.setTimeout(() => done(false), waitMs))]);
}

/** The draft room calls everyone by their Discord username, not their team's name. */
export function toDraftTeam(t: { memberId: number; color1: string | null; color2: string | null; ownerName: string; group: number | null }): DraftTeam {
    return { id: t.memberId, name: t.ownerName, color1: t.color1, color2: t.color2, group: t.group };
}
