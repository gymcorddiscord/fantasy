/**
 * Trade requests: a player asks the commissioner to swap gymnasts on their
 * roster for ones in the draft pool (there are no team-to-team trades). The commissioner
 * approves or declines; an approved request is one atomic trade in History.
 */
import { useEffect, useMemo, useState } from 'react';
import { Button, SwapIcon, TextField } from 'gymcord-design-system';
import { Dialog } from '../components/Dialog';
import { Gymnast, LeagueMembership } from '../lib/api';
import { shortAfter, useEveryTeam } from '../lib/everyTeam';
import { schoolClash, schoolmate } from '../lib/draftPool';
import { usePoolFor } from '../lib/otherTeams';
import { fmtScore } from '../lib/lineups';
import { useTradeFit } from '../lib/roundThemes';
import { effectiveWeek, formatLock, formatWhen, now as clockNow } from '../lib/season';
import { LeagueTeam } from '../lib/standings';
import {
    cancelTradeRequest,
    hurt,
    RequestStatus,
    requestTrade,
    reviewTradeRequest,
    TradeRequest,
    tradeErrorMessage
} from '../lib/trades';
import { canSpin, nextSpin, sharedSpin, spinEnds, spinsForTrades, type TradeSpin } from '../lib/tradeSpin';
import { SpinLine } from '../components/TradeSpin';
import { useDialogFeedback } from '../components/DialogFeedback';
import { TeamBadge } from '../components/TeamBadge';
import { useToast } from '../components/Toast';
import { useGymnastSheet } from '../components/GymnastSheet';
import { FreeAgentPicker, RequestSteps, GymnastLine, PickRow } from './Trades';

const STATUS_LABEL: Record<RequestStatus, string> = {
    pending: 'Waiting on league host',
    approved: 'Approved',
    declined: 'Declined',
    cancelled: 'Withdrawn',
    failed: 'Not possible'
};


/** The two sides of a request, drawn as a ticket: what leaves, what arrives. */
function RequestTicket({ req, onOpen, stack }: { req: TradeRequest; onOpen?: (g: Gymnast) => void; stack?: boolean }) {
    return (
        <div className={`tq-ticket${stack ? ' tq-ticket--stack' : ''}`}>
            <div className="tq-side tq-side--out">
                <span className="tq-side__label">Leaves</span>
                {req.drop.length === 0 ? (
                    <span className="tr-muted">Nobody (open spot)</span>
                ) : (
                    req.drop.map((g) => <GymnastLine key={g.id} g={g} injuryIcon onOpen={onOpen} />)
                )}
            </div>
            <span className="tq-arrow" aria-hidden="true">
                <SwapIcon size={20} />
            </span>
            <div className="tq-side tq-side--in">
                <span className="tq-side__label">Joins from the draft pool</span>
                {req.add.map((g) => (
                    <GymnastLine key={g.id} g={g} injuryIcon onOpen={onOpen} />
                ))}
            </div>
        </div>
    );
}

export function RequestsPanel({
    membership,
    requests,
    isCommish,
    early,
    spin,
    onSpin,
    onNew,
    onChanged,
    onOpen
}: {
    membership: LeagueMembership;
    requests: TradeRequest[];
    isCommish: boolean;
    /** Before Week 1 locks: only injured gymnasts can be replaced, and this is how many the team has. */
    early: { opensAt: Date; hurt: number } | null;
    /** This week's spin, in a league with a wheel. */
    spin: TradeSpin | null;
    onSpin: () => void;
    onNew: () => void;
    onChanged: () => void;
    onOpen: (g: Gymnast) => void;
}) {
    const toast = useToast();
    const [busyId, setBusyId] = useState<number | null>(null);
    const pending = requests.filter((r) => r.status === 'pending');
    const past = requests.filter((r) => r.status !== 'pending' && r.status !== 'cancelled').slice(0, 8);
    const anyReason = !(membership.league.tradeMode === 'waiver' && !membership.league.anyReasonSwaps);
    const injuryOnly = !anyReason || early !== null;
    const wheel = spinsForTrades(membership.league);
    const waivers = membership.league.tradeMode === 'waiver';
    /** Your spin is the open request below, so it isn't said twice. */
    const sent = wheel && spin?.ask && spin.state === 'waiting';
    /** Nobody to replace yet, or this week's spin is used. */
    const open = early?.hurt !== 0 && (!wheel || canSpin(spin));
    const seasonEnding = !anyReason && membership.league.seasonEndingOnly;

    async function withdraw(id: number) {
        setBusyId(id);
        try {
            const s = await cancelTradeRequest(id);
            toast(s === 'cancelled' ? 'Request withdrawn' : `Already ${STATUS_LABEL[s].toLowerCase()}`, 'success');
            onChanged();
        } catch (e) {
            toast(tradeErrorMessage(e), 'warning');
        } finally {
            setBusyId(null);
        }
    }

    return (
        <div className="tq">
            <section className="tr-card tq-intro">
                <div className="tr-card__head">
                    <h2>{wheel && spin && !open ? 'Your spin' : injuryOnly ? 'Replace an injured gymnast' : 'Ask for a roster change'}</h2>
                    {wheel && spin && !sent && <SpinLine spin={spin} waivers={waivers} />}
                    {open && <Button onClick={wheel ? onSpin : onNew}>{!wheel ? 'Request a trade' : spin ? 'Spin again' : 'Spin the wheel'}</Button>}
                </div>
                {early?.hurt === 0 && <p className="tr-muted">Nobody on your team is {seasonEnding ? 'out long term' : 'marked injured'} or has left her school’s roster. If that changes, you can ask to replace her here.</p>}
                {sent && <p className="tr-muted">You have to keep who you spin, so you can’t withdraw your request. {nextSpin(spin, waivers)}</p>}
                {open && <p className="tr-muted">
                    {injuryOnly ? "For a gymnast who's hurt or has left her school's roster. " : ''}
                    {wheel ? `Pick who you’d drop, say why, then spin for the gymnast who takes her place. You have to keep who you spin, and you get one spin until ${spinEnds(waivers, early !== null)}.${early ? '' : sharedSpin(membership.league)} ` : 'Pick someone from the draft pool, who she replaces, and say why. '}Nothing changes until{' '}
                    {isCommish ? 'you approve it on the Host tab' : 'your league host approves it'}.
                </p>}
                {early && anyReason && <p className="tr-muted">Trades for any other reason open when Week 1 locks, {formatLock(early.opensAt)}.</p>}
            </section>

            <section className="tr-card">
                <h2 className="tr-h2">Open requests</h2>
                {pending.length === 0 ? (
                    <p className="tr-muted">No open requests.</p>
                ) : (
                    <ul className="tq-list">
                        {pending.map((r) => (
                            <li key={r.id} className="tq-item">
                                <div className="tq-item__head">
                                    <span className="tr-chip tr-chip--pending">{STATUS_LABEL.pending}</span>
                                    <time className="tr-muted">Sent {formatWhen(r.createdAt)}</time>
                                </div>
                                <RequestTicket req={r} onOpen={onOpen} />
                                <p className="tq-reason">“{r.reason}”</p>
                                {!wheel && (
                                    <div className="tq-item__actions">
                                        <Button variant="tertiary" disabled={busyId === r.id} onClick={() => withdraw(r.id)}>
                                            Withdraw
                                        </Button>
                                    </div>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            {past.length > 0 && (
                <section className="tr-card">
                    <h2 className="tr-h2">Past requests</h2>
                    <ul className="tq-list tq-list--compact">
                        {past.map((r) => (
                            <li key={r.id} className="tq-past">
                                <span className={`tr-chip tr-chip--${r.status}`}>{STATUS_LABEL[r.status]}</span>
                                <span>
                                    Add {r.add.map((g) => `${g.firstName} ${g.lastName}`).join(', ')}
                                    {r.drop.length > 0 && <span className="tr-muted"> · drop {r.drop.map((g) => `${g.firstName} ${g.lastName}`).join(', ')}</span>}
                                </span>
                                {r.status === 'approved' && <span className="tr-muted tq-past__why">Counts from Week {effectiveWeek(r.updatedAt)}</span>}
                                {r.resultNote && <span className="tr-muted tq-past__why">{r.resultNote}</span>}
                            </li>
                        ))}
                    </ul>
                </section>
            )}
        </div>
    );
}

export function RequestDialog({
    membership,
    myRoster,
    rostered,
    early,
    onClose,
    onSent
}: {
    membership: LeagueMembership;
    myRoster: Gymnast[];
    rostered: Map<number, number>;
    /** Before Week 1 locks, only injured gymnasts can be replaced. */
    early: boolean;
    onClose: () => void;
    onSent: () => void;
}) {
    const size = membership.league.rosterSize;
    const [step, setStep] = useState<1 | 2>(1);
    const stats = useGymnastSheet();
    const feedback = useDialogFeedback('trade request');
    const myPool = usePoolFor(membership.league.poolLimit, membership.leagueId, membership.userId);
    useEffect(() => {
        document.querySelector('.gds-dialog__body')?.scrollTo(0, 0);
    }, [step]);
    const [add, setAdd] = useState<Map<number, Gymnast>>(new Map());
    const [drop, setDrop] = useState<Set<number>>(new Set());
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const after = myRoster.length - drop.size + add.size;
    const canGo = early ? myRoster.filter((g) => hurt(membership.league, g)) : myRoster;
    const mustDrop = early ? Math.max(0, add.size - drop.size) : Math.max(0, after - size);
    const fit = useTradeFit(membership.league, rostered, myPool);
    const adds = Array.from(add.values());
    const fullName = (g: Gymnast) => `${g.firstName} ${g.lastName}`;
    const clash =
        schoolClash(membership.league.poolLimit, myRoster.filter((g) => !drop.has(g.id)), adds) ||
        (fit &&
            !fit.fits(adds, myRoster, myRoster.filter((g) => drop.has(g.id))) &&
            (fit.by === 'school'
                ? adds.length === 1 ? `${fullName(adds[0])} has to replace someone from ${adds[0].team.shortName}.` : 'Each gymnast has to replace someone from her own school.'
                : `${adds.map(fullName).join(', ')} ${adds.length === 1 ? 'doesn’t fit the theme of that spot' : 'don’t all fit the themes of those spots'}.`));
    // Anyone who could take someone's place or an open spot.
    const welcome = useMemo(() => {
        const replacing = fit?.takers(myRoster, canGo);
        const filling = !early && myRoster.length < size ? fit?.takers(myRoster, []) : new Set<number>();
        return replacing && filling ? new Set([...replacing, ...filling]) : null;
    }, [fit, myRoster, size]);
    /** On the team, and from the same school as someone to add. */
    const sameSchool = myRoster.filter((g) => !drop.has(g.id) && schoolmate(membership.league.poolLimit, g, Array.from(add.values())));
    /** Two of the gymnasts to add are from one school, so dropping someone can't fix it. */
    const addClash = schoolClash(membership.league.poolLimit, [], Array.from(add.values()));
    const everyTeam = useEveryTeam(membership.league);
    const short = shortAfter(everyTeam, myRoster, [...myRoster.filter((g) => !drop.has(g.id)), ...add.values()], size);
    // Already in drop order: fewest points for this team first. In a school league, only the ones someone you're adding can replace.
    const sorted = fit?.by === 'school' ? canGo.filter((g) => drop.has(g.id) || adds.some((a) => fit.takers(myRoster, [g])?.has(a.id) ?? true)) : canGo;

    function toggleAdd(g: Gymnast) {
        setAdd((cur) => {
            const n = new Map(cur);
            if (n.has(g.id)) n.delete(g.id);
            else n.set(g.id, g);
            return n;
        });
    }
    function toggleDrop(id: number) {
        setDrop((cur) => {
            const n = new Set(cur);
            if (n.has(id)) n.delete(id);
            else n.add(id);
            return n;
        });
    }

    async function submit() {
        setBusy(true);
        setError(null);
        try {
            await requestTrade(membership.leagueId, Array.from(drop), Array.from(add.keys()), reason.trim());
            onSent();
        } catch (e) {
            setError(tradeErrorMessage(e));
            setBusy(false);
        }
    }

    return (
        <>
        <Dialog
            open
            size="lg"
            onClose={feedback.under(stats.under(onClose))}
            title={step === 1 ? 'Who do you want?' : 'Who would she replace, and why?'}
            actions={
                <>
                    {feedback.button}
                    {step === 1 ? (
                        <>
                            <Button variant="tertiary" onClick={onClose}>
                                Cancel
                            </Button>
                            <Button disabled={add.size === 0 || !!addClash} onClick={() => setStep(2)}>
                                Next
                            </Button>
                        </>
                    ) : (
                        <>
                            <Button variant="tertiary" onClick={() => setStep(1)}>
                                Back
                            </Button>
                            <Button disabled={busy || mustDrop > 0 || !!clash || reason.trim().length < 3} onClick={submit}>
                                {busy ? 'Sending' : 'Send to league host'}
                            </Button>
                        </>
                    )}
                </>
            }
        >
            {membership.league.tradeMode === 'waiver' && !membership.league.anyReasonSwaps && membership.league.seasonEndingOnly && (
                <p className="tr-rule-note">In this league, swaps are only for season-ending injuries or gymnasts who've left their school's roster.</p>
            )}
            <RequestSteps step={step} second="Drop and reason" ready={add.size > 0 && !addClash} onStep={setStep} />
            {/* Kept in place so a search or filter is still there when you come back. */}
            <div hidden={step !== 1}>
                {add.size > 0 && (
                    <p className="tq-picked">
                        Adding <strong>{Array.from(add.values()).map((g) => `${g.firstName} ${g.lastName}`).join(', ')}</strong>
                    </p>
                )}
                {addClash && <p className="tr-error">{addClash}</p>}
                {fit && <p className="tr-fine rt-note">{fit.rule}</p>}
                <FreeAgentPicker only={welcome} rostered={rostered} poolLimit={myPool} selected={new Set(add.keys())} onToggle={toggleAdd} onOpen={stats.open} multi />
            </div>
            {step === 2 && (
                <>
                    <div className={`tq-meter${mustDrop > 0 || clash || short ? ' tq-meter--over' : ''}`} aria-live="polite">
                        <span>
                            {mustDrop > 0
                                ? `Pick ${mustDrop === 1 ? 'one gymnast' : `${mustDrop} gymnasts`} to drop.`
                                : clash
                                  ? `${clash} ${sameSchool.length > 0 ? `Drop ${sameSchool.map(fullName).join(' and ')}.` : 'Pick someone else to drop.'}`
                                : short
                                  ? `This would leave your team without ${short}. That’s only OK if there are none left in the draft pool.`
                                : drop.size === 0
                                  ? 'You have room, so nobody has to leave.'
                                  : 'Your roster fits.'}
                        </span>
                    </div>
                    {sorted.length > 0 && sorted.length < canGo.length && <p className="tr-fine rt-note">Only showing gymnasts your picks can replace.</p>}
                    {early && <p className="tr-fine rt-note">Only showing gymnasts who are hurt or have left their school’s roster.</p>}
                    <ul className="tr-pick-list tr-pick-list--short" role="group" aria-label="Gymnasts to drop">
                        {sorted.map((g) => (
                            <PickRow key={g.id} g={g} on={drop.has(g.id)} mark="box" verb="Drop" drop showPts spot={fit?.spot(g)} onToggle={() => toggleDrop(g.id)} onOpen={stats.open} />
                        ))}
                    </ul>
                    <TextField
                        label="Why? (your league host sees this)"
                        value={reason}
                        onChange={setReason}
                        multiline
                        rows={2}
                        placeholder="e.g. Out for the season with an Achilles injury, or no longer on the roster"
                    />
                    <p className="tr-fine">Anyone you drop also comes out of the lineups you've set for upcoming weeks.</p>
                    {error && <p className="tr-error">{error}</p>}
                </>
            )}
        </Dialog>
        {stats.sheet}
        {feedback.form}
        </>
    );
}

/** Commissioner queue on the Commissioner tab. */
export function ReviewQueue({
    early,
    anyReason,
    opensAt,
    beatsWaivers,
    spins,
    requests,
    teamById,
    onChanged
}: {
    /** Only injured gymnasts, until Week 1 locks. */
    early: boolean;
    /** The league takes requests for any reason once Week 1 locks. */
    anyReason: boolean;
    /** When teams can start asking, or null once they can. */
    opensAt: Date | null;
    /** The league has waivers too, so approving can take a gymnast on someone's trade list. */
    beatsWaivers: boolean;
    /** Teams spin for who they ask for, and can't take it back. */
    spins: boolean;
    requests: TradeRequest[];
    teamById: Map<number, LeagueTeam>;
    onChanged: () => void;
}) {
    const toast = useToast();
    const [deciding, setDeciding] = useState<{ req: TradeRequest; approve: boolean } | null>(null);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);

    async function decide() {
        if (!deciding) return;
        setBusy(true);
        try {
            const s = await reviewTradeRequest(deciding.req.id, deciding.approve, note);
            toast(
                s === 'approved'
                    ? 'Approved. Rosters are updated.'
                    : s === 'declined'
                      ? 'Declined'
                      : s === 'failed'
                        ? "That trade isn't possible anymore, so it was closed."
                        : `Already ${STATUS_LABEL[s].toLowerCase()}`,
                s === 'failed' ? 'warning' : 'success'
            );
            setDeciding(null);
            onChanged();
        } catch (e) {
            toast(tradeErrorMessage(e), 'warning');
        } finally {
            setBusy(false);
        }
    }

    return (
        <section className="tr-card tq-queue">
            <div className="tr-card__head">
                <h2>
                    Trade requests {requests.length > 0 && <span className="tq-count">{requests.length}</span>}
                </h2>
            </div>
            {beatsWaivers && !early && requests.length > 0 && (
                <p className="tr-muted">An approved swap happens right away, before any waiver wire trade for the same gymnast.</p>
            )}
            {requests.length === 0 ? (
                <p className="tr-muted">{opensAt ? `Teams can send requests once Week 1 locks, ${formatLock(opensAt)}.` : early && anyReason ? 'No requests waiting for you. Until Week 1 locks, teams can only ask to replace gymnasts who are hurt or have left their school’s roster.' : 'No requests waiting for you.'}</p>
            ) : (
                <ul className="tq-list">
                    {requests.map((r) => {
                        const team = teamById.get(r.memberId);
                        const gain = r.add.reduce((s, g) => s + (g.seasonAverage ?? 0), 0) - r.drop.reduce((s, g) => s + (g.seasonAverage ?? 0), 0);
                        return (
                            <li key={r.id} className="tq-item">
                                <div className="tq-item__head">
                                    <span className="tr-tx__teamname">
                                        <TeamBadge color1={team?.color1 ?? null} color2={team?.color2 ?? null} size="sm" />
                                        {team?.teamName ?? 'Team'}
                                    </span>
                                    <time className="tr-muted">{formatWhen(r.createdAt)}</time>
                                </div>
                                <RequestTicket req={r} />
                                <p className="tq-reason">“{r.reason}”</p>
                                {r.add.length === r.drop.length && r.drop.length > 0 && [...r.add, ...r.drop].every((g) => g.seasonAverage != null) && (
                                    <p className="tr-fine">
                                        Season average change: {gain >= 0 ? '+' : '−'}
                                        {fmtScore(Math.abs(gain))}
                                    </p>
                                )}
                                <div className="tq-item__actions">
                                    <Button variant="tertiary" onClick={() => { setNote(''); setDeciding({ req: r, approve: false }); }}>
                                        Decline
                                    </Button>
                                    <Button onClick={() => { setNote(''); setDeciding({ req: r, approve: true }); }}>Approve</Button>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}

            <Dialog
                open={!!deciding}
                onClose={() => !busy && setDeciding(null)}
                title={deciding?.approve ? 'Approve this trade?' : 'Decline this request?'}
                actions={
                    <>
                        <Button variant="tertiary" disabled={busy} onClick={() => setDeciding(null)}>
                            Back
                        </Button>
                        <Button disabled={busy} onClick={decide}>
                            {busy ? 'Saving' : deciding?.approve ? 'Approve trade' : 'Decline'}
                        </Button>
                    </>
                }
            >
                {deciding && (
                    <>
                        <RequestTicket req={deciding.req} stack />
                        <p className="tr-muted">
                            {deciding.approve
                                ? `Rosters change right away, and the swap counts from Week ${effectiveWeek(clockNow())}. The whole league sees it in History.`
                                : `The team will see that you declined, and your note if you add one.${spins ? ` They can’t spin again until ${spinEnds(beatsWaivers, early)}.` : ''}`}
                        </p>
                        <TextField
                            label={deciding.approve ? 'Note for History (optional, their reason shows if blank)' : 'Note for the team (optional)'}
                            value={note}
                            onChange={setNote}
                            multiline
                            rows={2}
                        />
                    </>
                )}
            </Dialog>
        </section>
    );
}
