import { ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, CalendarIcon, ClockIcon } from 'gymcord-design-system';
import { DateTimePicker } from './DateTimePicker';
import { Dialog } from './Dialog';
import type { League, LeagueMembership } from '../lib/api';
import { syncDiscord } from '../lib/discord';
import { formatName, groupLabel, leagueGroups } from '../lib/groups';
import { LIVE_DRAFTS } from '../lib/liveDraft';
import { autodraftDeadline, formatCountdownClock, formatLock, now } from '../lib/season';
import { useSeason } from '../lib/SeasonContext';
import { SHORTEST_TURN, slowDraftStart, slowSeconds, turnLength } from '../lib/slowDraft';
import { useTurnSound } from '../lib/turnSound';
import { useNow } from '../lib/useNow';
import { useModals } from '../lib/ModalsContext';
import { markTipSeen, tipSeen } from '../lib/seenTips';
import { supabase } from '../lib/supabase';
import { tradeErrorMessage } from '../lib/trades';
import type { LeagueTeam } from '../lib/standings';
import { DraftControls, toDraftTeam, useSharedDraft } from '../lib/useSharedDraft';
import { DraftIcon } from './DraftIcons';
import { DraftPlayers, DraftRules } from './DraftLobby';
import { SlowStartChoice } from './SlowDraftTime';
import { SlowDraftGuide, SlowDraftHero, slowTime } from './SlowDraftWaiting';
import { ShareDraftLink } from './ShareDraftLink';
import { SpecLine } from './SpecLink';
import { Switch } from './Switch';
import { GuideActions, ThemeStep, WheelStep } from './WheelGuide';
import { autopickLabel, autopickNote, missedTurn, type Wheel } from '../lib/wheel';
import { guideWheel, listless, themesBy, useRounds, type ThemesBy } from '../lib/roundThemes';
import { useToast } from './Toast';
import '../styles/league.css';
import '../styles/trades.css';
import '../styles/live-draft.css';

/**
 * The Draft tab of a league with a live draft ahead. Being on this page counts as being here,
 * and when the league host starts the draft it opens by itself.
 */
export function DraftWaiting({ membership, teams, isHost, joined, onMakeList, onDone, list, elsewhere, group }: {
    membership: LeagueMembership;
    teams: LeagueTeam[];
    isHost: boolean;
    /** They joined the league a moment ago. */
    joined: boolean;
    onMakeList: () => void;
    /** The draft finished without this page noticing it start. */
    onDone: () => void;
    /** Your draft list, with this at the bottom of its card. */
    list: (foot: ReactNode) => ReactNode;
    /** The leftover league link for gymnasts drafted elsewhere. The draft list's card has its own, so this is for a wheel that needs no list. */
    elsewhere?: ReactNode;
    /** Under the countdown: the host's Discord post, and your side or partner in leagues that have them. */
    group: ReactNode;
}) {
    const { league } = membership;
    const navigate = useNavigate();
    const toast = useToast();
    const season = useSeason();
    const plannedAt = league.autodraftStartAt ? new Date(league.autodraftStartAt).getTime() : null;
    const themes = useRounds(league);
    const draft = useSharedDraft({
        leagueId: league.id,
        myTeamId: membership.id,
        initialTeams: useMemo(() => teams.map(toDraftTeam), []), // eslint-disable-line react-hooks/exhaustive-deps
        initialList: [],
        grouped: league.format !== 'solo',
        startAt: plannedAt,
        league: useMemo(() => ({ draftWheel: league.draftWheel, themes, themesSpun: league.themesSpun, themesOwn: league.themesOwn }), [league.draftWheel, themes, league.themesSpun, league.themesOwn]),
        onError: useCallback((message: string) => toast(message, 'warning'), [toast])
    });
    // The host can change the time while this page is open.
    const startAt = draft?.startAt === undefined ? plannedAt : draft.startAt;
    const [timing, setTiming] = useState(false);
    /** The host tapped Start and is being asked if they're sure. */
    const [sure, setSure] = useState(false);
    const off = draft?.canceled;
    const phase = draft?.s.phase;
    const slow = draft?.s.slow ?? league.slowDraft;
    const wheel = draft ? draft.s.wheel : league.draftWheel;
    // Turning a wheel on can change the draft pool too, and the rest of this page goes by the league as it was loaded.
    const stale = Boolean(draft && phase === 'lobby' && draft.s.wheel !== undefined && ((draft.s.wheel ?? null) !== league.draftWheel || (draft.s.readyOnly !== undefined && Boolean(draft.s.wheel) && draft.s.readyOnly !== league.wheelReadyOnly)));
    useEffect(() => {
        if (!stale) return;
        const id = window.setTimeout(onDone, 1500);
        return () => window.clearTimeout(id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [stale, league]);
    const pickTime = draft?.s.slow ? slowTime(draft.s, startAt, league) : null;
    useEffect(() => {
        // In this page's place, or Back from the draft room would open the room again.
        if (phase === 'live') navigate(`/leagues/${membership.id}/draft`, { replace: true });
        if (phase === 'done') onDone();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [phase]);

    const [guide, setGuide] = useState(() => membership.isPlaying && (tipSeen('live-draft-guide') ? null : 'first'));
    useEffect(() => {
        if (joined && !guide) toast(`You're in ${league.name}`, 'success');
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    // This page opens underneath a league that was just created. The guide waits until the host is done there.
    const { createLeagueOpen } = useModals();
    function closeGuide() {
        markTipSeen('live-draft-guide');
        setGuide(null);
    }
    function makeList() {
        // One lesson is enough: the list opens without its own guide.
        markTipSeen('draft-list-guide');
        closeGuide();
        onMakeList();
    }

    const withWhom = useMemo(() => {
        const ts = (draft?.s.teams ?? []).map((t) => ({ memberId: t.id, ownerName: t.id === membership.id ? 'you' : t.name, group: t.group ?? null }));
        const g = leagueGroups(league, ts);
        return new Map(ts.map((t) => [t.memberId, groupLabel(g, ts, t.memberId)] as const));
    }, [draft?.s.teams, league, membership.id]);

    // What the start settles for you: your side, your partner, or your place in a random order.
    const placed = withWhom.get(membership.id);
    const reveal =
        !draft || !membership.isPlaying ? null
        : league.format !== 'solo' && league.placedBy === 'random' && !placed ? (league.format === 'versus' ? "which side you're on" : 'who your partner is')
        : draft.s.random ? 'your spot in the draft order'
        : null;

    // Everyone spinning for a theme of their own works like a school wheel here: the site spins, then picks from the list.
    const autoWheel = listless({ wheel, themes }) ? 'gymnast' : wheel || league.themesOwn ? 'school' : null;
    const autopick = draft && (
        <div className="dw__auto">
            <Switch on={draft.s.autopick} disabled={draft.busy} onChange={draft.setAutopick} describedBy="dw-auto-note">
                {autopickLabel(autoWheel)}
            </Switch>
            <p id="dw-auto-note" className="tr-meta">{autopickNote(autoWheel)}</p>
        </div>
    );
    const turnTime = draft && (slow ? `up to ${turnLength(pickTime?.seconds ?? draft.s.seconds)}` : `${draft.s.seconds} seconds`);
    const here = draft ? draft.s.teams.filter((t) => t.id === membership.id || draft.here?.has(t.id)).length : null;
    const total = draft?.s.teams.length ?? teams.length;
    const specLine = <SpecLine leagueId={league.id} name={league.name} isHost={isHost} watched={draft?.watched} />;
    return (
        <>
            {off && (
                <section className="tr-card dw-off" role="status">
                    <h2 className="tr-h2">
                        {off.by_id === membership.userId ? 'You' : off.by ?? 'The league host'} canceled the draft{off.times > 1 && ` (${off.times} times so far)`}
                    </h2>
                    <p className="tr-meta">
                        {off.picks > 0 && `${off.picks === 1 ? 'The 1 pick was' : `All ${off.picks} picks were`} thrown out, so everyone starts over. `}
                        {membership.isPlaying ? 'Your draft list and the draft order' : 'Draft lists and the draft order'} haven’t changed.
                        {off.picks > 0 && !league.aliasMode && (
                            <>
                                {' '}
                                <Link className="dl-link" to={`/leagues/${membership.id}/trades?tab=history`}>
                                    See the old picks
                                </Link>
                            </>
                        )}
                    </p>
                </section>
            )}
            {slow ? (
                draft && <SlowDraftHero league={league} mine={membership.isPlaying} startAt={startAt} draft={draft} isHost={isHost} onSetTime={() => setTiming(true)}>{specLine}</SlowDraftHero>
            ) : <DraftHero league={league} mine={membership.isPlaying} startAt={startAt} here={here} total={total} draft={draft} isHost={isHost} reveal={reveal} sure={sure} setSure={setSure} onSetTime={() => setTiming(true)}>{specLine}</DraftHero>}
            {!slow && league.commissionerId === membership.userId && startAt !== null && <StartSound startAt={startAt} />}
            {timing && <DraftTimeDialog leagueId={league.id} slowPicks={pickTime?.picks} onClose={() => setTiming(false)} onSaved={() => (setTiming(false), syncDiscord(league.id), onDone())} />}
            {/* Someone about to draft alone isn't looking for players. */}
            {!(sure && total < 2) && group}
            <div className="dw">
                {membership.isPlaying && (
                    <div className="dw__list">
                        {listless({ wheel, themes }) ? (
                            <section className="tr-card">
                                <h2 className="tr-h2">The wheel picks for everyone</h2>
                                <p className="tr-meta">{turnTime && `You get ${turnTime} to spin on your turn. `}If your time runs out, the site spins for you.</p>
                                {elsewhere}
                                {autopick}
                            </section>
                        ) : (
                            list(autopick)
                        )}
                    </div>
                )}
                {draft && (
                    <div className="dw__side">
                        <DraftPlayers
                            draft={draft}
                            myTeamId={membership.isPlaying ? membership.id : 0}
                            isHost={isHost}
                            withWhom={withWhom}
                            drawn={league.format === 'solo' ? null : league.format === 'versus' ? 'a side' : 'a partner'}
                            open={league.maxTeams ? Math.max(0, league.maxTeams - total) : 0}
                        />
                        <DraftRules draft={draft} myTeamId={membership.id} isHost={isHost} slowTime={pickTime} noWheel={Boolean(league.everyTeam || league.aliasMode)} poolLimit={stale ? undefined : league.poolLimit}>
                            <div className="dw__links">
                                <button type="button" className="dl-link" onClick={() => setGuide('again')}>
                                    How it works
                                </button>
                                {LIVE_DRAFTS && membership.isPlaying && !league.aliasMode && (
                                    <Link className="dl-link" to={`/leagues/${membership.id}/draft/practice`}>
                                        Try a practice draft
                                    </Link>
                                )}
                            </div>
                        </DraftRules>
                    </div>
                )}
            </div>
            {guide && !draft && <span data-guide-next hidden />}
            {guide && draft && !createLeagueOpen && (slow ? (
                <SlowDraftGuide
                    title={joined && guide === 'first' ? `You're in ${league.name}` : 'How the slow draft works'}
                    startAt={startAt === null ? null : new Date(startAt)}
                    seconds={pickTime?.seconds ?? draft.s.seconds}
                    own={draft.s.ownSeconds != null}
                    {...guideWheel({ wheel, themes })}
                    themesBy={themes ? themesBy(league) : null}
                    readyOnly={draft.s.readyOnly}
                    aliases={league.aliasMode !== null}
                    onMakeList={makeList}
                    onClose={closeGuide}
                />
            ) : (
                <LiveDraftGuide
                    title={joined && guide === 'first' ? `You're in ${league.name}` : 'How the live draft works'}
                    startAt={startAt === null ? null : new Date(startAt)}
                    soon={startAt !== null && startAt - season.now.getTime() < 3600_000}
                    seconds={draft.s.seconds}
                    {...guideWheel({ wheel, themes })}
                    themesBy={themes ? themesBy(league) : null}
                    readyOnly={draft.s.readyOnly}
                    aliases={league.aliasMode !== null}
                    onMakeList={makeList}
                    onClose={closeGuide}
                />
            ))}
        </>
    );
}

/** Time left and who's here, first thing on the page. The league host starts the draft from here. */
function DraftHero({ league, mine, startAt, here, total, draft, isHost, reveal, sure, setSure, onSetTime, children }: { children?: ReactNode; league: League; mine: boolean; startAt: number | null; here: number | null; total: number; draft: DraftControls | null; isHost: boolean; reveal: string | null; sure: boolean; setSure: (on: boolean) => void; onSetTime: () => void }) {
    const season = useSeason();
    const time = useNow();
    const left = startAt === null ? null : startAt - time;
    const due = left !== null && left <= 0;
    const canSetTime = startAt === null && season.now < autodraftDeadline();
    return (
        <section className="dw-hero" aria-label="Live draft">
            <div className="dw-hero__stats">
                <div className="dw-hero__time">
                    <h1>{due || left === null ? 'Live draft' : 'Draft starts in'}</h1>
                    <strong role="timer" className={left !== null && left < 2 * 60_000 ? 'dw-hero--soon' : undefined}>{left === null ? 'No time yet' : due ? "It's time" : formatCountdownClock(left)}</strong>
                </div>
                <div>
                    <h2>Players here</h2>
                    <strong>{here === null ? '\u2013' : `${here} of ${total}`}</strong>
                </div>
            </div>
            <p className="tr-meta">
                {startAt !== null && !due && `${formatLock(new Date(startAt))}. `}
                {!isHost ? (startAt === null ? 'Your league host can set a time, or start when everyone is here.' : due ? 'Keep this page open. The draft opens automatically as soon as your league host starts it.' : 'Keep this page open, and the draft opens automatically when your league host starts it.') : !sure && total > 1 && (canSetTime ? `Set a time so everyone knows when to be here, or start ${draft?.canceled ? 'again ' : ''}now.` : "You can start the draft whenever you're ready.")}
                {reveal && !sure && !(isHost && total < 2) && ` That's when you'll see ${reveal}.`}
            </p>
            {isHost && draft && <StartDraft league={league} mine={mine} draft={draft} here={here ?? 0} early={left !== null && left > 0} sure={sure} setSure={setSure} onSetTime={canSetTime ? onSetTime : undefined} />}
            {children}
        </section>
    );
}

/**
 * Plays the "your turn" sound when the countdown ends, for the league host only (not site admins looking in):
 * nothing happens until they start the draft. Stays quiet if they muted it in a draft before.
 */
function StartSound({ startAt }: { startAt: number }) {
    const { on, playIn } = useTurnSound();
    // Set a little ahead, so it's on time even if the browser slows this page down. Not days ahead: a sleeping computer stops the sound's clock.
    const near = startAt - useNow() < 90_000;
    useEffect(() => {
        const left = startAt - now().getTime();
        if (on && near && left > 0) return playIn(left);
    }, [on, near, startAt, playIn]);
    return null;
}

function StartDraft({ league, mine, draft, here, early, sure, setSure, onSetTime }: { league: League; mine: boolean; draft: DraftControls; here: number; early: boolean; sure: boolean; setSure: (on: boolean) => void; onSetTime?: () => void }) {
    const { s, busy } = draft;
    const away = s.teams.length - here;
    if (s.teams.length < 2) {
        // Versus and Duel can't be played by one person.
        const alone = mine && s.teams.length === 1 && league.format === 'solo';
        // The league has room for one team, so there's nobody to invite.
        const onlyMe = alone && league.maxTeams === 1;
        if (alone && sure)
            return (
                <>
                    <p className="tr-meta">
                        You have {s.seconds} seconds for each pick, and you can pause anytime.{!onlyMe && ' No one can join the league while you draft.'}
                    </p>
                    <div className="ld-actions">
                        <Button disabled={busy} onClick={draft.start}>
                            Start now
                        </Button>
                        <Button variant="tertiary" onClick={() => setSure(false)}>
                            Wait
                        </Button>
                    </div>
                </>
            );
        return (
            <>
                <p className="tr-meta">
                    {onlyMe
                        ? 'This league is just you, so you can draft whenever you’re ready.'
                        : alone
                        ? "You're the only one in this league. Invite players, or draft now and play by yourself."
                        : mine && league.format !== 'solo'
                          ? `${formatName(league.format)} needs at least two players. To play by yourself, change the format to Solo in League settings.`
                          : 'You need at least two players to draft. Invite them first.'}
                </p>
                <div className="ld-actions">
                    {!onlyMe && <ShareDraftLink league={league} full={false} primary />}
                    {alone && (
                        <Button variant={onlyMe ? 'primary' : 'secondary'} onClick={() => setSure(true)}>
                            {onlyMe ? 'Start draft' : 'Draft by myself'}
                        </Button>
                    )}
                </div>
            </>
        );
    }
    if (sure && (away > 0 || early))
        return (
            <>
                <p className="tr-meta">
                    {early && "It's earlier than planned. "}
                    {away > 0 && (away === 1 ? "1 player isn't here yet, and the site picks for them when their turn runs out. " : `${away} players aren't here yet, and the site picks for them when their turns run out. `)}
                    No one can join the league once you start.
                </p>
                <div className="ld-actions">
                    <Button disabled={busy} onClick={draft.start}>
                        Start now
                    </Button>
                    <Button variant="tertiary" onClick={() => setSure(false)}>
                        Wait
                    </Button>
                </div>
            </>
        );
    const start = (
        <Button variant={onSetTime || (early && away > 0) ? 'secondary' : 'primary'} disabled={busy} onClick={() => (away > 0 || early ? setSure(true) : draft.start())}>
            Start draft
        </Button>
    );
    return (
        <div className="ld-actions">
            {onSetTime && <Button onClick={onSetTime}>Set a {draft.canceled ? 'new ' : ''}time</Button>}
            {start}
            <ShareDraftLink league={league} full={s.teams.length >= (league.maxTeams ?? 50)} />
        </div>
    );
}

/** A new time for a draft that doesn't have one. */
function DraftTimeDialog({ leagueId, slowPicks, onClose, onSaved }: { leagueId: number; /** Picks in a slow draft, which needs days. */ slowPicks?: number; onClose: () => void; onSaved: () => void }) {
    const season = useSeason();
    const deadline = autodraftDeadline();
    // Tomorrow at this hour, unless that's too late. Nobody has to be there when a slow draft starts, so that's sooner.
    const [at, setAt] = useState(() => {
        if (slowPicks) return slowDraftStart(season.now);
        const next = new Date(season.now.getTime() + 24 * 3600_000);
        next.setMinutes(0, 0, 0);
        return next < deadline ? next : deadline;
    });
    const [whenFull, setWhenFull] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const problem = whenFull ? '' : at <= season.now ? 'Pick a time that hasn’t passed. ' : at > deadline ? 'Too late. ' : slowPicks && slowSeconds(at, deadline, slowPicks) < SHORTEST_TURN ? 'Too late for a slow draft. Pick an earlier time. ' : '';
    async function save() {
        setBusy(true);
        const { error: e } = await supabase.rpc('update_league_settings', { p_league: leagueId, p_patch: whenFull ? { start_when_full: true } : { autodraft_start_at: at.toISOString() } });
        if (!e) return onSaved();
        setError(tradeErrorMessage(e));
        setBusy(false);
    }
    return (
        <Dialog
            open
            title="Set the draft time"
            onClose={onClose}
            actions={
                <>
                    <Button variant="tertiary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button disabled={busy || problem !== ''} onClick={save}>
                        {busy ? 'Saving' : 'Save'}
                    </Button>
                </>
            }
        >
            {slowPicks ? (
                <SlowStartChoice whenFull={whenFull} onChange={setWhenFull}>
                    <DateTimePicker label="Your time" value={at} onChange={setAt} latest={deadline} />
                </SlowStartChoice>
            ) : <DateTimePicker label="Live draft time" value={at} onChange={setAt} latest={deadline} />}
            <p className={`cl-deadline${problem ? ' cl-deadline--error' : ''}`} role={problem ? 'alert' : undefined}>
                {problem}The draft has to be {slowPicks ? 'done ' : ''}by {formatLock(deadline)}.
            </p>
            {error && <p className="tr-error" role="alert">{error}</p>}
        </Dialog>
    );
}

/** Shown once per person, and again from "How it works". */
function LiveDraftGuide({ aliases, wheel, mixed, readyOnly, themesBy: by, title, startAt, soon, seconds, onMakeList, onClose }: { title: string; /** Players draft aliases. */ aliases: boolean; startAt: Date | null; soon: boolean; seconds: number; wheel?: Wheel | null; mixed?: boolean; readyOnly?: boolean; /** Who decides the themes. Null without them. */ themesBy: ThemesBy | null; onMakeList: () => void; onClose: () => void }) {
    return (
        <Dialog
            open
            title={title}
            onClose={onClose}
            actions={
                <GuideActions wheel={wheel} onMakeList={onMakeList} onClose={onClose} />
            }
        >
            <ol className="dw-guide">
                {by && <ThemeStep by={by} />}
                {wheel && <WheelStep wheel={wheel} mixed={mixed} readyOnly={readyOnly} />}
                {wheel !== 'gymnast' && <li>
                    <DraftIcon name="bookmark" size={24} />
                    <div>
                        <strong>Make your draft list</strong>
                        <p>{aliases ? 'Rank the aliases you want, with your favorites first. You’ll find out which gymnast each one is when the draft ends.' : "Rank the gymnasts you want, with your favorites first. It's there when it's your turn, and you can keep changing it."}</p>
                    </div>
                </li>}
                <li>
                    {wheel && !soon ? <CalendarIcon size={24} /> : <ClockIcon size={24} />}
                    <div>
                        <strong>{soon ? 'Stay on this page' : 'Be back here for the draft'}</strong>
                        <p>{!soon && startAt ? `It's ${formatLock(startAt)}. ` : ''}The draft opens automatically when your league host starts it.</p>
                    </div>
                </li>
                <li>
                    {wheel && !soon ? <ClockIcon size={24} /> : <DraftIcon name="check" size={24} />}
                    <div>
                        <strong>{wheel || by === 'own' ? `You get ${seconds} seconds each turn` : "Pick when it's your turn"}</strong>
                        <p>{wheel ? `If you run out, ${missedTurn(wheel)}.` : by === 'own' ? 'If you run out, the site spins for you and picks the top gymnast on your draft list who fits.' : `Everyone takes turns picking one ${aliases ? 'alias' : 'gymnast'} at a time. You get ${seconds} seconds. If you run out, the site picks the top ${aliases ? 'alias' : 'gymnast'} ${by === null ? 'left on your list' : 'on your list who fits the round'}.`}</p>
                    </div>
                </li>
            </ol>
        </Dialog>
    );
}
