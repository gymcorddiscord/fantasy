import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, ClockIcon, Dialog } from 'gymcord-design-system';
import type { League, LeagueMembership } from '../lib/api';
import { groupLabel, leagueGroups } from '../lib/groups';
import { LIVE_DRAFTS } from '../lib/liveDraft';
import { formatCountdownClock, formatLock } from '../lib/season';
import { useSeason } from '../lib/SeasonContext';
import { markTipSeen, tipSeen } from '../lib/seenTips';
import type { LeagueTeam } from '../lib/standings';
import { DraftControls, toDraftTeam, useSharedDraft } from '../lib/useSharedDraft';
import { DraftIcon } from './DraftIcons';
import { DraftPlayers, DraftRules } from './DraftLobby';
import { ShareDraftLink } from './ShareDraftLink';
import { useToast } from './Toast';
import '../styles/league.css';
import '../styles/trades.css';
import '../styles/live-draft.css';

/**
 * The Draft tab of a league with a live draft ahead. Being on this page counts as being here,
 * and when the league host starts the draft it opens by itself.
 */
export function DraftWaiting({ membership, teams, isHost, joined, onMakeList, onDone, list, group }: {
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
    /** Under the countdown: the host's Discord post, and your side or partner in leagues that have them. */
    group: ReactNode;
}) {
    const { league } = membership;
    const navigate = useNavigate();
    const toast = useToast();
    const season = useSeason();
    const startAt = league.autodraftStartAt ? new Date(league.autodraftStartAt).getTime() : null;
    const draft = useSharedDraft({
        leagueId: league.id,
        myTeamId: membership.id,
        initialTeams: useMemo(() => teams.map(toDraftTeam), []), // eslint-disable-line react-hooks/exhaustive-deps
        initialList: [],
        grouped: league.format !== 'solo',
        startAt,
        onError: useCallback((message: string) => toast(message, 'warning'), [toast])
    });
    const phase = draft?.s.phase;
    useEffect(() => {
        if (phase === 'live') navigate(`/leagues/${membership.id}/draft`);
        if (phase === 'done') onDone();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [phase]);

    const [guide, setGuide] = useState(() => membership.isPlaying && (tipSeen('live-draft-guide') ? null : 'first'));
    useEffect(() => {
        if (joined && !guide) toast(`You're in ${league.name}`, 'success');
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    function closeGuide() {
        markTipSeen('live-draft-guide');
        setGuide(null);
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

    const here = draft ? draft.s.teams.filter((t) => t.id === membership.id || draft.here?.has(t.id)).length : null;
    const total = draft?.s.teams.length ?? teams.length;
    return (
        <>
            <DraftHero league={league} startAt={startAt} here={here} total={total} draft={draft} isHost={isHost} reveal={reveal} />
            {group}
            <div className="dw">
                {membership.isPlaying && (
                    <div className="dw__list">
                        {list(
                            draft && (
                                <label className="ls-check dw__auto">
                                    <input type="checkbox" checked={draft.s.autopick} disabled={draft.busy} onChange={(e) => draft.setAutopick(e.target.checked)} />
                                    Can't make it? Autopick from my list.
                                </label>
                            )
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
                        <DraftRules draft={draft} myTeamId={membership.id} isHost={isHost}>
                            <div className="dw__links">
                                <button type="button" className="dl-link" onClick={() => setGuide('again')}>
                                    How it works
                                </button>
                                {LIVE_DRAFTS && membership.isPlaying && (
                                    <Link className="dl-link" to={`/leagues/${membership.id}/draft/practice`}>
                                        Try a practice draft
                                    </Link>
                                )}
                            </div>
                        </DraftRules>
                    </div>
                )}
            </div>
            {guide && draft && (
                <LiveDraftGuide
                    title={joined && guide === 'first' ? `You're in ${league.name}` : 'How the live draft works'}
                    startAt={startAt === null ? null : new Date(startAt)}
                    soon={startAt !== null && startAt - season.now.getTime() < 3600_000}
                    seconds={draft.s.seconds}
                    onMakeList={() => {
                        // One lesson is enough: the list opens without its own guide.
                        markTipSeen('draft-list-guide');
                        closeGuide();
                        onMakeList();
                    }}
                    onClose={closeGuide}
                />
            )}
        </>
    );
}

/** Time left and who's here, first thing on the page. The league host starts the draft from here. */
function DraftHero({ league, startAt, here, total, draft, isHost, reveal }: { league: League; startAt: number | null; here: number | null; total: number; draft: DraftControls | null; isHost: boolean; reveal: string | null }) {
    const season = useSeason();
    const [sure, setSure] = useState(false);
    const opened = useRef(Date.now());
    const [, tick] = useState(0);
    useEffect(() => {
        const id = window.setInterval(() => tick((n) => n + 1), 1000);
        return () => window.clearInterval(id);
    }, []);
    // season.now stands still, and follows the test date on the test site.
    const base = useRef(season.now);
    if (base.current !== season.now) {
        base.current = season.now;
        opened.current = Date.now();
    }
    const left = startAt === null ? null : startAt - (season.now.getTime() + Date.now() - opened.current);
    const due = left !== null && left <= 0;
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
                {!isHost ? (due ? 'Keep this page open. The draft opens automatically as soon as your league host starts it.' : 'Keep this page open, and the draft opens automatically when your league host starts it.') : !sure && total > 1 && "You can start the draft whenever you're ready."}
                {reveal && !sure && !(isHost && total < 2) && ` That's when you'll see ${reveal}.`}
            </p>
            {isHost && draft && <StartDraft league={league} draft={draft} here={here ?? 0} early={left !== null && left > 0} sure={sure} setSure={setSure} />}
        </section>
    );
}

function StartDraft({ league, draft, here, early, sure, setSure }: { league: League; draft: DraftControls; here: number; early: boolean; sure: boolean; setSure: (on: boolean) => void }) {
    const { s, busy } = draft;
    const away = s.teams.length - here;
    if (s.teams.length < 2)
        return (
            <>
                <p className="tr-meta">You need at least two teams to draft. Invite your players first.</p>
                <div className="ld-actions">
                    <ShareDraftLink league={league} primary />
                </div>
            </>
        );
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
    return (
        <div className="ld-actions">
            <Button variant={early && away > 0 ? 'secondary' : 'primary'} disabled={busy} onClick={() => (away > 0 || early ? setSure(true) : draft.start())}>
                Start the draft
            </Button>
            <ShareDraftLink league={league} />
        </div>
    );
}

/** Shown once per person, and again from "How it works". */
function LiveDraftGuide({ title, startAt, soon, seconds, onMakeList, onClose }: { title: string; startAt: Date | null; soon: boolean; seconds: number; onMakeList: () => void; onClose: () => void }) {
    return (
        <Dialog
            open
            title={title}
            onClose={onClose}
            actions={
                <>
                    <Button variant="tertiary" onClick={onClose}>
                        Not now
                    </Button>
                    <Button onClick={onMakeList}>Make my draft list</Button>
                </>
            }
        >
            <ol className="dw-guide">
                <li>
                    <DraftIcon name="bookmark" size={24} />
                    <div>
                        <strong>Make your draft list</strong>
                        <p>Rank the gymnasts you want, with your favorites first. It's there when it's your turn, and you can keep changing it.</p>
                    </div>
                </li>
                <li>
                    <ClockIcon size={24} />
                    <div>
                        <strong>{soon ? 'Stay on this page' : 'Be back here for the draft'}</strong>
                        <p>{!soon && startAt ? `It's ${formatLock(startAt)}. ` : ''}The draft opens automatically when your league host starts it.</p>
                    </div>
                </li>
                <li>
                    <DraftIcon name="check" size={24} />
                    <div>
                        <strong>Pick when it's your turn</strong>
                        <p>Everyone takes turns picking one gymnast at a time. You get {seconds} seconds. If you run out, the site picks the top gymnast left on your list.</p>
                    </div>
                </li>
            </ol>
        </Dialog>
    );
}
