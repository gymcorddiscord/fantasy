import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CloseIcon, DotsSixIcon } from 'gymcord-design-system';
import { api, Gymnast } from '../lib/api';
import { Event, EVENTS, EVENT_LONG, EVENT_SHORT } from '../lib/lineups';
import { tradeErrorMessage } from '../lib/trades';
import { useDragToReorder } from '../lib/useDragToReorder';
import { useSeason } from '../lib/SeasonContext';
import { GymnastLine } from '../pages/Trades';
import { GymnastSheet } from './GymnastSheet';
import { teamPotential } from './ScoringPotential';
import { useToast } from './Toast';

const fullName = (g: Gymnast) => `${g.firstName} ${g.lastName}`;

/**
 * Your gymnasts: school, year and every event's average, the ones that make up your scoring potential in bold.
 * A tap on a name opens her stats. VT, UB, BB and FX sort by that event. Your own order is dragged, and Lineups uses it too.
 */
export function RosterList({ gymnasts, leagueId, memberId, countScore, placeholders, canRemove, onChange }: { gymnasts: Gymnast[]; leagueId: number; memberId: number; /** How many scores count on each event. */ countScore: number; placeholders: number; canRemove: boolean; onChange: (next: Gymnast[]) => void }) {
    const toast = useToast();
    const season = useSeason();
    const [sheet, setSheet] = useState<Gymnast | null>(null);
    const [sort, setSort] = useState<Event | null>(null);
    const [removed, setRemoved] = useState<{ g: Gymnast; order: Gymnast[] } | null>(null);
    const listRef = useRef<HTMLOListElement>(null);
    const latest = useRef(gymnasts);
    latest.current = gymnasts;
    const focusRef = useRef<number | null>(null);

    const potential = useMemo(() => teamPotential(gymnasts, countScore), [gymnasts, countScore]);
    const counts = (g: Gymnast) => EVENTS.filter((e) => potential.events[e].best.includes(g));
    const shown = useMemo(() => (sort ? [...gymnasts].sort((a, b) => (b.eventAverages[sort] ?? -1) - (a.eventAverages[sort] ?? -1)) : gymnasts), [gymnasts, sort]);

    function change(next: Gymnast[]) {
        latest.current = next;
        onChange(next);
    }

    async function move(from: number, to: number) {
        const before = latest.current;
        if (to < 0 || to >= before.length) return;
        const next = [...before];
        const [g] = next.splice(from, 1);
        next.splice(to, 0, g);
        change(next);
        try {
            await api.reorderRoster(leagueId, memberId, next.map((x) => x.id));
        } catch {
            if (latest.current === next) change(before);
            toast("Your new order didn't save. Check your connection and try again.", 'warning');
        }
    }
    useDragToReorder(listRef, gymnasts.length > 1 && !sort, move);

    // Moving a row by keyboard drops focus; put it back.
    useLayoutEffect(() => {
        if (focusRef.current == null) return;
        listRef.current?.querySelector<HTMLElement>(`[data-grip="${focusRef.current}"]`)?.focus();
        focusRef.current = null;
    }, [gymnasts]);

    async function remove(g: Gymnast) {
        const order = latest.current;
        change(order.filter((x) => x.id !== g.id));
        try {
            await api.removeFromRoster(memberId, g.id);
            setRemoved({ g, order });
        } catch (e) {
            change(order);
            toast(tradeErrorMessage(e), 'warning');
        }
    }

    async function undo() {
        if (!removed) return;
        const { g, order } = removed;
        setRemoved(null);
        try {
            await api.addToRoster(leagueId, memberId, g.id);
            // Anyone added or removed since then stays that way.
            const now = latest.current;
            const back = order.filter((x) => x.id === g.id || now.some((n) => n.id === x.id));
            const next = [...back, ...now.filter((n) => !back.some((x) => x.id === n.id))];
            change(next);
            await api.reorderRoster(leagueId, memberId, next.map((x) => x.id));
        } catch (e) {
            toast(tradeErrorMessage(e), 'warning');
        }
    }

    return (
        <>
            <div className="dls__bar" role="status">
                {removed && (
                    <>
                        <span>Removed {fullName(removed.g)}</span>
                        <button type="button" onClick={undo}>
                            Undo
                        </button>
                    </>
                )}
            </div>
            <div className="rl-heads">
                {sort && (
                    <button type="button" className="rl-reset" onClick={() => setSort(null)}>
                        My order
                    </button>
                )}
                <div className="ev-heads" role="group" aria-label="Sort by event">
                    {EVENTS.map((e) => (
                        <button key={e} type="button" aria-pressed={sort === e} aria-label={`${EVENT_SHORT[e]}, sort by ${EVENT_LONG[e].toLowerCase()}`} onClick={() => setSort(sort === e ? null : e)}>
                            {EVENT_SHORT[e]}
                        </button>
                    ))}
                </div>
            </div>
            <ol className="dls__list" ref={listRef}>
                {shown.map((g, i) => (
                    <li key={g.id}>
                        <button
                            type="button"
                            className="dls__grip"
                            disabled={sort !== null}
                            data-grip={g.id}
                            aria-label={`Move ${fullName(g)}, number ${i + 1}. Use the up and down arrow keys.`}
                            onKeyDown={(e) => {
                                if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                                e.preventDefault();
                                focusRef.current = g.id;
                                move(i, i + (e.key === 'ArrowUp' ? -1 : 1));
                            }}
                        >
                            <DotsSixIcon size={20} />
                        </button>
                        <GymnastLine g={g} onOpen={setSheet} aaTotal injuryIcon year counted={counts(g)} />
                        {canRemove && (
                            <button type="button" className="dl-remove" aria-label={`Remove ${fullName(g)}`} onClick={() => remove(g)}>
                                <CloseIcon size={14} />
                            </button>
                        )}
                    </li>
                ))}
            </ol>
            {/* Its own list, so placeholders can't be dragged. */}
            {placeholders > 0 && (
                <ul className="dls__list rl-placeholders">
                    {Array.from({ length: placeholders }, (_, i) => (
                        <li key={i}>Placeholder</li>
                    ))}
                </ul>
            )}
            <GymnastSheet gymnast={sheet} season={season.season} onClose={() => setSheet(null)} />
        </>
    );
}
