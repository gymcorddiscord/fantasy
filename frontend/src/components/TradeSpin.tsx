import { useEffect, useMemo, useState } from 'react';
import { Button, LoadingIndicator, TextField } from 'gymcord-design-system';
import { api, type Gymnast, type LeagueMembership } from '../lib/api';
import { inPool } from '../lib/draftPool';
import { usePoolFor } from '../lib/otherTeams';
import { hurt, tradeErrorMessage } from '../lib/trades';
import { holdForTrade, spinEnds, spinForTrade, spinHelp, spunName, tradeReady, type SpinPlan, type TradeSpin } from '../lib/tradeSpin';
import { onWheel, useSpinShow } from '../lib/wheel';
import { PickRow } from '../pages/Trades';
import { Dialog } from './Dialog';
import { useGymnastSheet } from './GymnastSheet';
import { SchoolLogo } from './SchoolLogo';
import { gymnastItem, SpinWheel } from './SpinWheel';

/** What you spun, and what happens with her. */
export function SpinLine({ spin, waivers }: { spin: TradeSpin; waivers: boolean }) {
    return (
        <div className="ts-line">
            <SchoolLogo team={spin.school} size={36} />
            <div>
                <strong>You spun {spunName(spin)}</strong>
                <p>{spinHelp(spin, waivers)}</p>
            </div>
        </div>
    );
}

/**
 * A trade in a gymnast wheel league: pick who you'd drop, then spin. The spin makes the trade, so there's nothing to do after it.
 * Until the wheel is let go, closing this changes nothing.
 */
export function SpinDialog({
    membership,
    myRoster,
    leaving,
    rostered,
    waivers,
    asking,
    early,
    onSpun,
    onClose
}: {
    membership: LeagueMembership;
    /** In drop order: fewest points for this team first. */
    myRoster: Gymnast[];
    /** Gymnasts who already leave if the host approves an earlier request. */
    leaving: ReadonlySet<number>;
    rostered: Map<number, number>;
    waivers: boolean;
    /** It goes to the league host, who wants to know why. */
    asking: boolean;
    /** Before Week 1 locks, only injured gymnasts can be replaced. */
    early: boolean;
    /** Called once the wheel has stopped, or when it's closed before that. */
    onSpun: (spin: TradeSpin) => void;
    onClose: () => void;
}) {
    const { league } = membership;
    const [step, setStep] = useState<1 | 2>(1);
    /** Undefined until someone is picked. Null is an open spot. */
    const [drop, setDrop] = useState<Gymnast | null | undefined>(undefined);
    const [reason, setReason] = useState('');
    const [all, setAll] = useState<Gymnast[] | null>(null);
    const [spin, setSpin] = useState<TradeSpin | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const stats = useGymnastSheet();
    const pool = usePoolFor(league.poolLimit, membership.leagueId, membership.userId);
    const show = useSpinShow(spin, true);
    const done = Boolean(spin) && !show;
    const plan: SpinPlan = { dropId: drop?.id ?? null, reason: asking ? reason.trim() : null };
    const canGo = myRoster.filter((g) => !leaving.has(g.id) && (!early || hurt(league, g)));
    const hasRoom = !early && myRoster.length < league.rosterSize;
    const ready = drop !== undefined && (!asking || reason.trim().length >= 3);

    useEffect(() => {
        let gone = false;
        api.gymnasts({}).then(
            (r) => !gone && setAll(r.gymnasts),
            (e) => !gone && setError(tradeErrorMessage(e))
        );
        return () => {
            gone = true;
        };
    }, []);
    useEffect(() => {
        document.querySelector('.gds-dialog__body')?.scrollTo(0, 0);
    }, [step, done]);

    const items = useMemo(() => {
        if (!all) return [];
        const free = onWheel(
            all.filter((g) => !rostered.has(g.id) && inPool(g, pool)),
            tradeReady(league)
        );
        return (spin && !free.some((g) => g.id === spin.gymnastId) ? [...free, spin.gymnast] : free).map(gymnastItem);
    }, [all, rostered, pool, spin, league]);

    /** Anyone who can go by, also when she was picked up a moment ago. */
    const itemOf = useMemo(() => {
        const by = new Map((all ?? []).map((g) => [g.id, gymnastItem(g)]));
        return (id: number) => by.get(id);
    }, [all]);

    async function hold() {
        setError(null);
        try {
            const press = await holdForTrade(membership.id, plan);
            if (!press) await letGo();
            return press;
        } catch (e) {
            setError(tradeErrorMessage(e));
            return null;
        }
    }
    async function letGo(ms?: number) {
        setBusy(true);
        try {
            setSpin({ ...(await spinForTrade(membership.id, plan, ms)), at: Date.now() });
            return true;
        } catch (e) {
            setError(tradeErrorMessage(e));
            return false;
        } finally {
            setBusy(false);
        }
    }
    useEffect(() => {
        if (done) onSpun(spin!);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [done]);
    function close() {
        if (spin && !done) onSpun(spin);
        onClose();
    }

    return (
        <>
            <Dialog
                open
                onClose={stats.under(close)}
                title={done ? `You spun ${spunName(spin!)}` : step === 1 ? (asking ? 'Who would you drop, and why?' : 'Who would you drop?') : 'Spin for a gymnast'}
                actions={
                    done ? (
                        <Button onClick={close}>Done</Button>
                    ) : step === 1 ? (
                        <>
                            <Button variant="tertiary" onClick={close}>
                                Cancel
                            </Button>
                            <Button disabled={!ready} onClick={() => setStep(2)}>
                                Next
                            </Button>
                        </>
                    ) : spin ? (
                        <Button variant="tertiary" onClick={close}>
                            Close
                        </Button>
                    ) : (
                        <Button
                            variant="tertiary"
                            disabled={busy}
                            onClick={() => {
                                setError(null);
                                setStep(1);
                            }}
                        >
                            Back
                        </Button>
                    )
                }
            >
                {done ? (
                    <div className="ts-won" role="status">
                        <SchoolLogo team={spin!.school} size={96} />
                        <span>{spin!.school.shortName}</span>
                        <p>{spinHelp(spin!, waivers)}</p>
                    </div>
                ) : step === 1 ? (
                    <>
                        <p className="tr-muted">
                            Next, you spin for the gymnast who {drop === null ? 'joins your team' : 'takes her place'}. You have to keep who you spin.
                        </p>
                        {early && <p className="tr-fine rt-note">Only showing gymnasts who are hurt or have left their school’s roster.</p>}
                        <ul className={`tr-pick-list${asking ? ' tr-pick-list--short' : ''}`} aria-label="Gymnasts to drop">
                            {hasRoom && (
                                <li>
                                    <button type="button" className={`tr-pick${drop === null ? ' tr-pick--on' : ''}`} aria-pressed={drop === null} onClick={() => setDrop(null)}>
                                        <span className="tr-pick__mark" aria-hidden="true" />
                                        <span className="tr-g__name">{league.placeholders ? 'A placeholder' : 'Nobody. I have an open spot'}</span>
                                    </button>
                                </li>
                            )}
                            {canGo.map((g) => (
                                <PickRow key={g.id} g={g} on={drop?.id === g.id} mark="round" verb="Drop" drop showPts onToggle={() => setDrop(g)} onOpen={stats.open} />
                            ))}
                        </ul>
                        {asking && (
                            <TextField
                                label="Why? (your league host sees this)"
                                value={reason}
                                onChange={setReason}
                                multiline
                                rows={2}
                                placeholder="e.g. Out for the season with an Achilles injury, or no longer on the roster"
                            />
                        )}
                    </>
                ) : (
                    <>
                        <p>
                            <strong>You have to keep who you spin, and you can’t undo the trade.</strong> {drop ? `${drop.firstName} ${drop.lastName} leaves your team for her` : league.placeholders ? 'She takes a placeholder’s spot' : 'She fills your open spot'}
                            {asking ? ` if your league host approves it. If they say no, you can’t spin again until ${spinEnds(waivers, early)}.` : ' when waivers run. You get one spin until then.'}
                        </p>
                        {all ? <SpinWheel items={items} kind="gymnasts" show={show} itemOf={itemOf} busy={busy} onHold={hold} onLetGo={letGo} /> : !error && <LoadingIndicator />}
                        {all && items.length === 0 && <p>There’s nobody left on the wheel.</p>}
                    </>
                )}
                {error && (
                    <p className="tr-error" role="alert">
                        {error}
                    </p>
                )}
            </Dialog>
            {stats.sheet}
        </>
    );
}
