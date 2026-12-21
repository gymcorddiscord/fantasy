/**
 * Trade requests: a player asks the commissioner to swap gymnasts on their
 * roster for free agents (there are no team-to-team trades). The commissioner
 * approves or declines; an approved request is one atomic trade in History.
 */
import { useState } from 'react';
import { Button, Dialog, TextField } from 'gymcord-design-system';
import { Gymnast, LeagueMembership } from '../lib/api';
import { fmtScore } from '../lib/lineups';
import { LeagueTeam } from '../lib/standings';
import {
    cancelTradeRequest,
    RequestStatus,
    requestTrade,
    reviewTradeRequest,
    TradeRequest,
    tradeErrorMessage
} from '../lib/trades';
import { TeamBadge } from '../components/TeamBadge';
import { useToast } from '../components/Toast';
import { FreeAgentPicker, GymnastLine } from './Trades';

const STATUS_LABEL: Record<RequestStatus, string> = {
    pending: 'Waiting on commissioner',
    approved: 'Approved',
    declined: 'Declined',
    cancelled: 'Withdrawn',
    failed: "Couldn't happen"
};

const fmtWhen = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** The two sides of a request, drawn as a ticket: what leaves, what arrives. */
function RequestTicket({ req, onOpen }: { req: TradeRequest; onOpen?: (g: Gymnast) => void }) {
    return (
        <div className="tq-ticket">
            <div className="tq-side tq-side--out">
                <span className="tq-side__label">Leaves</span>
                {req.drop.length === 0 ? (
                    <span className="tr-muted">Nobody (open spot)</span>
                ) : (
                    req.drop.map((g) => <GymnastLine key={g.id} g={g} onOpen={onOpen} />)
                )}
            </div>
            <span className="tq-arrow" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 8h14l-4-4M20 16H6l4 4" />
                </svg>
            </span>
            <div className="tq-side tq-side--in">
                <span className="tq-side__label">Joins from free agents</span>
                {req.add.map((g) => (
                    <GymnastLine key={g.id} g={g} onOpen={onOpen} />
                ))}
            </div>
        </div>
    );
}

export function RequestsPanel({
    membership,
    requests,
    isCommish,
    onNew,
    onChanged,
    onOpen
}: {
    membership: LeagueMembership;
    requests: TradeRequest[];
    isCommish: boolean;
    onNew: () => void;
    onChanged: () => void;
    onOpen: (g: Gymnast) => void;
}) {
    const toast = useToast();
    const [busyId, setBusyId] = useState<number | null>(null);
    const pending = requests.filter((r) => r.status === 'pending');
    const past = requests.filter((r) => r.status !== 'pending' && r.status !== 'cancelled').slice(0, 8);
    const isWaiver = membership.league.tradeMode === 'waiver';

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
                    <div>
                        <span className="tr-kicker">{isWaiver ? 'Injury trades' : 'Trade requests'}</span>
                        <h2>Swap with the free agent pool</h2>
                    </div>
                    <Button onClick={onNew}>Request a trade</Button>
                </div>
                <p className="tr-muted">
                    Pick a free agent you want and who leaves your roster, then tell {isCommish ? 'the league (you are the commissioner)' : 'your commissioner'}{' '}
                    why. {isWaiver ? 'Use this for injuries; everything else goes through waiver claims. ' : ''}Nothing changes until the commissioner
                    approves, and approved trades are posted to History.
                </p>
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
                                    <time className="tr-muted">Sent {fmtWhen.format(new Date(r.createdAt))} ET</time>
                                </div>
                                <RequestTicket req={r} onOpen={onOpen} />
                                <p className="tq-reason">“{r.reason}”</p>
                                <div className="tq-item__actions">
                                    <Button variant="tertiary" disabled={busyId === r.id} onClick={() => withdraw(r.id)}>
                                        Withdraw
                                    </Button>
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            {past.length > 0 && (
                <section className="tr-card">
                    <h2 className="tr-h2">Answered</h2>
                    <ul className="tq-list tq-list--compact">
                        {past.map((r) => (
                            <li key={r.id} className="tq-past">
                                <span className={`tr-chip tr-chip--${r.status}`}>{STATUS_LABEL[r.status]}</span>
                                <span>
                                    Add {r.add.map((g) => `${g.firstName} ${g.lastName}`).join(', ')}
                                    {r.drop.length > 0 && <span className="tr-muted"> · drop {r.drop.map((g) => `${g.firstName} ${g.lastName}`).join(', ')}</span>}
                                </span>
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
    onClose,
    onSent
}: {
    membership: LeagueMembership;
    myRoster: Gymnast[];
    rostered: Map<number, number>;
    onClose: () => void;
    onSent: () => void;
}) {
    const size = membership.league.rosterSize;
    const [step, setStep] = useState<1 | 2>(1);
    const [add, setAdd] = useState<Map<number, Gymnast>>(new Map());
    const [drop, setDrop] = useState<Set<number>>(new Set());
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const after = myRoster.length - drop.size + add.size;
    const mustDrop = Math.max(0, after - size);
    const sorted = [...myRoster].sort((a, b) => (a.seasonAverage ?? 0) - (b.seasonAverage ?? 0));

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
        <Dialog
            open
            size="lg"
            onClose={onClose}
            title={step === 1 ? 'Who do you want?' : 'Who leaves, and why?'}
            actions={
                step === 1 ? (
                    <>
                        <Button variant="tertiary" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button disabled={add.size === 0} onClick={() => setStep(2)}>
                            Next
                        </Button>
                    </>
                ) : (
                    <>
                        <Button variant="tertiary" onClick={() => setStep(1)}>
                            Back
                        </Button>
                        <Button disabled={busy || mustDrop > 0 || reason.trim().length < 3} onClick={submit}>
                            {busy ? 'Sending' : 'Send to commissioner'}
                        </Button>
                    </>
                )
            }
        >
            <div className="tr-steps" aria-hidden="true">
                <span className={step === 1 ? 'on' : 'done'}>1 Add</span>
                <span className={step === 2 ? 'on' : ''}>2 Drop + reason</span>
            </div>
            {step === 1 ? (
                <>
                    {add.size > 0 && (
                        <p className="tq-picked">
                            Adding <strong>{Array.from(add.values()).map((g) => `${g.firstName} ${g.lastName}`).join(', ')}</strong>
                        </p>
                    )}
                    <FreeAgentPicker rostered={rostered} selected={new Set(add.keys())} onToggle={toggleAdd} multi />
                </>
            ) : (
                <>
                    <div className={`tq-meter${mustDrop > 0 ? ' tq-meter--over' : ''}`} aria-live="polite">
                        <span className="tq-meter__n">
                            {after}/{size}
                        </span>
                        <span>
                            {mustDrop > 0
                                ? `Pick ${mustDrop} more to drop so your roster fits.`
                                : drop.size === 0
                                  ? 'You have room, so nobody has to leave.'
                                  : 'Roster fits.'}
                        </span>
                    </div>
                    <ul className="tr-pick-list tr-pick-list--short" role="group" aria-label="Gymnasts to drop">
                        {sorted.map((g) => {
                            const on = drop.has(g.id);
                            return (
                                <li key={g.id}>
                                    <button type="button" className={`tr-pick${on ? ' tr-pick--on tr-pick--drop' : ''}`} aria-pressed={on} onClick={() => toggleDrop(g.id)}>
                                        <span className="tr-pick__mark tr-pick__mark--box" aria-hidden="true" />
                                        <GymnastLine g={g} />
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                    <TextField
                        label="Why? (your commissioner sees this)"
                        value={reason}
                        onChange={setReason}
                        multiline
                        rows={2}
                        placeholder="e.g. Out for the season with an Achilles injury"
                    />
                    <p className="tr-fine">Lowest season averages are listed first. If anyone you drop is in an unlocked lineup, they come out of it.</p>
                    {error && <p className="tr-error">{error}</p>}
                </>
            )}
        </Dialog>
    );
}

/** Commissioner queue on the Commissioner tab. */
export function ReviewQueue({
    requests,
    teamById,
    onChanged
}: {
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
                    ? 'Approved. The trade is done and posted to History.'
                    : s === 'declined'
                      ? 'Declined'
                      : s === 'failed'
                        ? "That trade can't happen any more, so it was closed."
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
            {requests.length === 0 ? (
                <p className="tr-muted">Nothing waiting on you. When a team asks for a free agent swap it shows up here.</p>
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
                                    <time className="tr-muted">{fmtWhen.format(new Date(r.createdAt))} ET</time>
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
                        <RequestTicket req={deciding.req} />
                        <p className="tr-muted">
                            {deciding.approve
                                ? 'Rosters change right away and the trade is posted to History for the whole league.'
                                : 'The team sees that you declined, with your note if you add one.'}
                        </p>
                        <TextField
                            label={deciding.approve ? 'Note for History (optional, defaults to their reason)' : 'Note for the team (optional)'}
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
