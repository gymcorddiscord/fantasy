import { useEffect, useMemo, useState } from 'react';
import { Button, LoadingIndicator } from 'gymcord-design-system';
import { api, type Gymnast, type LeagueMembership } from '../lib/api';
import { inPool } from '../lib/draftPool';
import { usePoolFor } from '../lib/otherTeams';
import { tradeErrorMessage } from '../lib/trades';
import { holdForTrade, spinForTrade, spinHelp, spunName, tradeReady, type TradeSpin } from '../lib/tradeSpin';
import { onWheel, schoolsOf, useSpinShow, type Wheel } from '../lib/wheel';
import { Dialog } from './Dialog';
import { SchoolLogo } from './SchoolLogo';
import { gymnastItem, schoolItem, SpinWheel, type WheelItem } from './SpinWheel';

/** What you spun, and what you can do with it. */
export function SpinLine({ wheel, spin, waivers, asking, listed }: { wheel: Wheel; spin: TradeSpin | null; waivers: boolean; /** On the Requests tab. */ asking?: boolean; /** She's on the trade list already. */ listed?: boolean }) {
    return (
        <div className="ts-line">
            {spin && <SchoolLogo team={spin.school} size={36} />}
            <div>
                {spin && <strong>You spun {spunName(spin)}</strong>}
                <p>{spinHelp(wheel, spin, waivers, asking, listed)}</p>
            </div>
        </div>
    );
}

/** The wheel in a pop-up: spin, see where it lands, go on. Closing it changes nothing, because the spin is saved. */
export function SpinDialog({ membership, wheel, rostered, waivers, asking, onSpun, onNext, onClose }: { membership: LeagueMembership; wheel: Wheel; rostered: Map<number, number>; waivers: boolean; /** Opened from the Requests tab. */ asking: boolean; /** Called once the wheel has stopped, or when it's closed before that. */ onSpun: (spin: TradeSpin) => void; onNext: () => void; onClose: () => void }) {
    const [all, setAll] = useState<Gymnast[] | null>(null);
    const [spin, setSpin] = useState<TradeSpin | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const pool = usePoolFor(membership.league.poolLimit, membership.leagueId, membership.userId);
    const show = useSpinShow(spin, true);
    const done = Boolean(spin) && !show;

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

    const items = useMemo(() => {
        if (!all) return [];
        const free = onWheel(
            all.filter((g) => !rostered.has(g.id) && inPool(g, pool)),
            tradeReady(membership.league, wheel)
        );
        if (wheel === 'school') {
            // Once it's spun, exactly the schools the database had on it.
            const schools = schoolsOf(spin ? all : free);
            return (spin ? schools.filter((t) => spin.options.includes(t.id)) : schools).map(schoolItem);
        }
        return (spin?.gymnast && !free.some((g) => g.id === spin.gymnastId) ? [...free, spin.gymnast] : free).map(gymnastItem);
    }, [all, rostered, pool, wheel, spin, membership.league]);

    /** Anyone who can go by, also when she was picked up a moment ago. */
    const itemOf = useMemo(() => {
        const by = new Map<number, WheelItem>(wheel === 'school' ? schoolsOf(all ?? []).map((t) => [t.id, schoolItem(t)]) : (all ?? []).map((g) => [g.id, gymnastItem(g)]));
        return (id: number) => by.get(id);
    }, [all, wheel]);

    async function hold() {
        setError(null);
        try {
            const press = await holdForTrade(membership.id);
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
            setSpin({ ...(await spinForTrade(membership.id, ms)), at: Date.now() });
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
        <Dialog
            open
            onClose={close}
            title={done ? `You spun ${spunName(spin!)}` : wheel === 'school' ? 'Spin for a school' : 'Spin for a gymnast'}
            actions={
                <>
                    <Button variant="tertiary" onClick={close}>
                        {spin ? 'Close' : 'Not now'}
                    </Button>
                    {done && !spin!.used && <Button onClick={onNext}>{wheel === 'school' ? (asking ? 'Pick a gymnast' : 'Pick gymnasts') : asking ? 'Ask for her' : 'Add her'}</Button>}
                </>
            }
        >
            {done ? (
                <div className="ts-won" role="status">
                    <SchoolLogo team={spin!.school} size={96} />
                    {spin!.gymnast && <span>{spin!.school.shortName}</span>}
                    <p>{spinHelp(wheel, spin, waivers, asking)}</p>
                </div>
            ) : (
                <>
                    <p className="tr-muted">You get one spin until {waivers ? 'waivers run' : 'lineups lock'}.</p>
                    {all ? <SpinWheel items={items} kind={wheel === 'school' ? 'schools' : 'gymnasts'} show={show} itemOf={itemOf} busy={busy} onHold={hold} onLetGo={letGo} /> : !error && <LoadingIndicator />}
                    {all && items.length === 0 && <p>There’s nobody left on the wheel.</p>}
                </>
            )}
            {error && (
                <p className="tr-error" role="alert">
                    {error}
                </p>
            )}
        </Dialog>
    );
}
