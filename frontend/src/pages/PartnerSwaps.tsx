/** Duel: the Partner tab on Trades, where two partners swap one gymnast for another. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, SwapIcon } from 'gymcord-design-system';
import { Dialog } from '../components/Dialog';
import { useDialogFeedback } from '../components/DialogFeedback';
import { useGymnastSheet } from '../components/GymnastSheet';
import { useToast } from '../components/Toast';
import { api, Gymnast, LeagueMembership } from '../lib/api';
import { schoolClash } from '../lib/draftPool';
import { answerPartnerSwap, askPartnerSwap, cancelPartnerSwap, fetchNewThisWeek, PartnerSwap, SwapStatus } from '../lib/partnerSwaps';
import { formatLock, lockAt } from '../lib/season';
import { useSeason } from '../lib/SeasonContext';
import { useTradeFit } from '../lib/roundThemes';
import type { LeagueTeam } from '../lib/standings';
import { tradeErrorMessage } from '../lib/trades';
import { EventHeads, GymnastLine, PickRow } from './Trades';

const name = (g: Gymnast) => `${g.firstName} ${g.lastName}`;

function Ticket({ give, get, onOpen, stack }: { give: Gymnast; get: Gymnast; onOpen?: (g: Gymnast) => void; stack?: boolean }) {
    return (
        <div className={`tq-ticket ps-ticket${stack ? ' tq-ticket--stack' : ''}`}>
            <div className="tq-side tq-side--out">
                <span className="tq-side__label">You give</span>
                <GymnastLine g={give} onOpen={onOpen} logoOnly aaTotal injuryIcon />
            </div>
            <span className="tq-arrow" aria-hidden="true">
                <SwapIcon size={20} />
            </span>
            <div className="tq-side tq-side--in">
                <span className="tq-side__label">You get</span>
                <GymnastLine g={get} onOpen={onOpen} logoOnly aaTotal injuryIcon />
            </div>
        </div>
    );
}

export function PartnerPanel({
    membership,
    rostered,
    partner,
    myRoster,
    swap,
    onChanged,
    onOpen
}: {
    membership: LeagueMembership;
    /** Who's on which team, for leagues with theme rounds. */
    rostered: Map<number, number>;
    partner: LeagueTeam;
    myRoster: Gymnast[];
    swap: PartnerSwap | null;
    onChanged: () => Promise<unknown>;
    onOpen: (g: Gymnast) => void;
}) {
    const toast = useToast();
    const { season, week } = useSeason();
    const [asking, setAsking] = useState(false);
    const [confirming, setConfirming] = useState(false);
    const [busy, setBusy] = useState(false);
    const who = partner.ownerName;
    const lock = <span className="pre-nowrap">{formatLock(lockAt(season, week))}</span>;

    async function act(what: () => Promise<SwapStatus>, said: Partial<Record<SwapStatus, string>>) {
        setBusy(true);
        try {
            const s = await what();
            toast(said[s] ?? 'That swap was already answered', said[s] && s !== 'failed' ? 'success' : 'warning');
        } catch (e) {
            toast(tradeErrorMessage(e), 'warning');
        }
        await onChanged();
        setConfirming(false);
        setBusy(false);
    }
    const answer = (yes: boolean) =>
        act(() => answerPartnerSwap(swap!.id, yes), { done: `${name(swap!.get)} is on your team`, declined: `We’ll show ${who} you said no`, failed: 'That swap can’t happen anymore' });

    if (swap?.status === 'pending' && !swap.mine) {
        return (
            <section className="tr-card ps">
                <h2>{who} wants to swap</h2>
                <Ticket give={swap.give} get={swap.get} onOpen={onOpen} />
                <p className="tr-muted">
                    If you say yes, it counts from Week {week} and uses your pair’s swap for this week. You have until {lock}.
                </p>
                <div className="tq-item__actions">
                    <Button variant="tertiary" disabled={busy} onClick={() => answer(false)}>
                        No thanks
                    </Button>
                    <Button disabled={busy} onClick={() => setConfirming(true)}>
                        Swap them
                    </Button>
                </div>
                <Dialog
                    open={confirming}
                    onClose={() => !busy && setConfirming(false)}
                    title="Make this swap?"
                    actions={
                        <>
                            <Button variant="tertiary" disabled={busy} onClick={() => setConfirming(false)}>
                                Back
                            </Button>
                            <Button disabled={busy} onClick={() => answer(true)}>
                                {busy ? 'Swapping' : 'Yes, swap them'}
                            </Button>
                        </>
                    }
                >
                    <Ticket give={swap.give} get={swap.get} stack />
                    <p className="tr-muted">
                        It happens right away, and you can’t undo it. {name(swap.give)} comes out of the lineups you’ve set for Week {week} and later.
                    </p>
                </Dialog>
            </section>
        );
    }
    if (swap?.status === 'pending') {
        return (
            <section className="tr-card ps">
                <h2>Waiting for {who}</h2>
                <Ticket give={swap.give} get={swap.get} onOpen={onOpen} />
                <p className="tr-muted">
                    Nobody moves unless {who} says yes by {lock}. The site doesn’t message them, so let them know you asked.
                </p>
                <div className="tq-item__actions">
                    <Button variant="tertiary" disabled={busy} onClick={() => act(() => cancelPartnerSwap(swap.id), { cancelled: 'Swap withdrawn', done: `${who} already said yes`, declined: `${who} already said no` })}>
                        Withdraw
                    </Button>
                </div>
            </section>
        );
    }
    if (swap?.status === 'done') {
        return (
            <section className="tr-card ps">
                <h2>You two swapped this week</h2>
                <p className="tr-muted">
                    You got {name(swap.get)} and gave up {name(swap.give)}. Check your lineups for Week {week} and later, since you may have a spot to fill. You can swap again after {lock}.
                </p>
                <Link to={`/leagues/${membership.id}/lineups`} className="tr-cta">
                    Set your Week {week} lineup
                </Link>
            </section>
        );
    }
    return (
        <section className="tr-card ps">
            <h2>Swap with {who}</h2>
            {swap?.status === 'declined' && swap.mine && (
                <p className="ps-note" role="status">
                    {who} said no to {name(swap.get)} for {name(swap.give)}.
                </p>
            )}
            {swap?.status === 'failed' && (
                <p className="ps-note" role="status">
                    Your last swap didn’t go through. {swap.note}.
                </p>
            )}
            <p className="tr-muted">
                Send {who} one of your gymnasts and get one back. You both have to say yes, and your pair gets one swap a week.
            </p>
            <div>
                <Button onClick={() => setAsking(true)}>Pick the gymnasts</Button>
            </div>
            {asking && (
                <SwapDialog
                    rostered={rostered}
                    membership={membership}
                    partner={partner}
                    mine={myRoster}
                    onClose={() => setAsking(false)}
                    onSent={() => {
                        setAsking(false);
                        toast(`You asked ${who}`, 'success');
                        onChanged();
                    }}
                />
            )}
        </section>
    );
}

function SwapDialog({ rostered, membership, partner, mine, onClose, onSent }: { rostered: Map<number, number>; membership: LeagueMembership; partner: LeagueTeam; mine: Gymnast[]; onClose: () => void; onSent: () => void }) {
    const { season, week } = useSeason();
    const [step, setStep] = useState<1 | 2>(1);
    const [theirs, setTheirs] = useState<Gymnast[] | null>(null);
    const [waiting, setWaiting] = useState<Set<number>>(new Set());
    const [get, setGet] = useState<Gymnast | null>(null);
    const [give, setGive] = useState<Gymnast | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const stats = useGymnastSheet();
    const feedback = useDialogFeedback('partner swap');
    const who = partner.ownerName;

    useEffect(() => {
        Promise.all([api.rosterForMember(partner.memberId), fetchNewThisWeek([partner.memberId, membership.id], season, week)])
            .then(([roster, fresh]) => {
                setTheirs(roster.map((r) => r.gymnast));
                setWaiting(fresh);
            })
            .catch((e) => setError(tradeErrorMessage(e)));
    }, [partner.memberId, membership.id, season, week]);
    useEffect(() => {
        document.querySelector('.gds-dialog__body')?.scrollTo(0, 0);
    }, [step]);

    const all = (step === 1 ? theirs : mine) ?? [];
    // In theme rounds, each one has to fit the round the other was drafted in. In a school league, they're from the same school.
    const fit = useTradeFit(membership.league, rostered, membership.league.poolLimit);
    const swaps = (a: Gymnast, b: Gymnast) => !fit || (fit.fits([a], mine, [b]) && fit.fits([b], theirs ?? [], [a]));
    const ready = all.filter((g) => !waiting.has(g.id));
    const list = !fit ? ready : ready.filter((g) => (step === 1 ? mine.some((m) => !waiting.has(m.id) && swaps(g, m)) : get && swaps(get, g)));
    const later = all.filter((g) => waiting.has(g.id));
    const picked = step === 1 ? get : give;
    // One per school and limits like it, for both teams.
    const limit = membership.league.poolLimit;
    const clash = get && give && theirs && (schoolClash(limit, mine.filter((g) => g.id !== give.id), [get]) || schoolClash(limit, theirs.filter((g) => g.id !== get.id), [give]));

    async function send() {
        setBusy(true);
        setError(null);
        try {
            await askPartnerSwap(membership.id, give!.id, get!.id);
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
                onClose={feedback.under(stats.under(() => !busy && onClose()))}
                title={step === 1 ? `Who do you want from ${who}?` : 'Who are you sending back?'}
                actions={
                    <>
                        {feedback.button}
                        {step === 1 ? (
                            <>
                                <Button variant="tertiary" onClick={onClose}>
                                    Cancel
                                </Button>
                                <Button disabled={!get} onClick={() => setStep(2)}>
                                    Next
                                </Button>
                            </>
                        ) : (
                            <>
                                <Button variant="tertiary" disabled={busy} onClick={() => setStep(1)}>
                                    Back
                                </Button>
                                <Button disabled={!give || busy || Boolean(clash)} onClick={send}>
                                    {busy ? 'Asking' : `Ask ${who}`}
                                </Button>
                            </>
                        )}
                    </>
                }
            >
                <div className="tr-steps" role="group" aria-label="Steps">
                    <button type="button" className={step === 1 ? 'on' : undefined} aria-current={step === 1 ? 'step' : undefined} onClick={() => setStep(1)}>
                        <span>1 You get</span>
                    </button>
                    <button type="button" className={step === 2 ? 'on' : undefined} aria-current={step === 2 ? 'step' : undefined} disabled={!get} onClick={() => setStep(2)}>
                        <span>2 You give</span>
                    </button>
                </div>
                {step === 2 && get && (
                    <p className="tq-picked">
                        You’re getting <strong>{name(get)}</strong>
                    </p>
                )}
                {step === 2 && clash && <p className="tr-error">{clash}</p>}
                {error && <p className="tr-error">{error}</p>}
                {list.length > 0 && (
                    <div className="tr-fa" role="group" aria-label={step === 1 ? `${who}’s gymnasts` : 'Your gymnasts'}>
                        <EventHeads gymnasts={list} />
                        <ul className="tr-pick-list">
                            {list.map((g) => (
                                <PickRow key={g.id} g={g} on={picked?.id === g.id} mark="round" logoOnly verb="Pick" spot={fit?.spot(g)} onToggle={() => (step === 1 ? setGet(g) : setGive(g))} onOpen={stats.open} />
                            ))}
                        </ul>
                    </div>
                )}
                {fit && theirs && (
                    <p className="tr-fine">{fit.by === 'school' ? 'You two can only swap gymnasts from the same school.' : 'Each gymnast has to fit the theme of the round she takes over on her new team.'}</p>
                )}
                {theirs && list.length === 0 && <p className="tr-muted">{ready.length > 0 ? fit?.by === 'school' ? 'You two have no gymnasts from the same school to swap.' : 'Nobody here fits the themes for a swap.' : `${step === 1 ? `${who} has` : 'You have'} nobody to swap this week.`}</p>}
                {later.length > 0 && (
                    <p className="tr-fine">
                        {later.map(name).join(', ')} joined this week, so {later.length === 1 ? 'she' : 'they'} can’t be swapped until Week {week} locks.
                    </p>
                )}
                {step === 2 && <p className="tr-fine">Whoever you send also comes out of the lineups you’ve set for Week {week} and later.</p>}
            </Dialog>
            {stats.sheet}
            {feedback.form}
        </>
    );
}
