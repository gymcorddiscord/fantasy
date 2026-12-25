import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, InjuryIcon } from 'gymcord-design-system';
import { useDragToReorder } from '../lib/useDragToReorder';
import type { Gymnast } from '../lib/api';
import { EVENTS, EVENT_SHORT } from '../lib/lineups';
import { injuryLabel } from '../lib/injury';
import { Dialog } from './Dialog';
import { RankNumber, rankRoom } from './DraftListDialog';
import { DragIcon } from './RowIcons';
import { SchoolLogo } from './SchoolLogo';

const fullName = (g: Gymnast) => `${g.firstName} ${g.lastName}`;

/** What she competes, to tell apart a vaulter and an all-arounder while ordering. */
const events = (g: Gymnast) => {
    const does = EVENTS.filter((e) => g.events[e]);
    return does.length === EVENTS.length ? 'AA' : does.map((e) => EVENT_SHORT[e]).join(' ');
};

/**
 * Put your gymnasts in your own order for Lineups: drag the dots, tap a number to type a new spot,
 * or use the arrow keys on the dots. Nothing changes until Save order. It fills the screen on phones and is a pop-up on computers.
 */
export function GymnastOrder({ gymnasts, fullScreen, someLast, onSave, onClose }: { gymnasts: Gymnast[]; fullScreen: boolean; /** Someone is injured or on a bye week, and phones list them last whatever the order. */ someLast: boolean; onSave: (ids: number[]) => Promise<void>; onClose: () => void }) {
    const [list, setList] = useState(gymnasts);
    const [spoken, setSpoken] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const listRef = useRef<HTMLOListElement>(null);
    const focusRef = useRef<string | null>(null);
    const droppedAtRef = useRef(0);

    function move(from: number, to: number, focus?: string) {
        if (to < 0 || to >= list.length) return;
        const next = [...list];
        const [g] = next.splice(from, 1);
        next.splice(to, 0, g);
        focusRef.current = focus ?? null;
        setList(next);
        setSpoken(`${fullName(g)} is now number ${to + 1} of ${next.length}.`);
    }
    useDragToReorder(listRef, true, move, (on) => {
        if (!on) droppedAtRef.current = Date.now();
    });
    useLayoutEffect(() => {
        if (focusRef.current) listRef.current?.querySelector<HTMLElement>(focusRef.current)?.focus();
        focusRef.current = null;
    }, [list]);

    function close() {
        // Letting go of a row outside the pop-up counts as a click there. Don't close for that.
        if (Date.now() - droppedAtRef.current > 100) onClose();
    }

    async function save() {
        if (saving) return;
        setSaving(true);
        setError('');
        try {
            await onSave(list.map((g) => g.id));
        } catch {
            setError('Your order wasn’t saved. Check your connection and try again.');
            setSaving(false);
        }
    }

    // Keep the keyboard and screen readers in here while it's open, then hand them back.
    useEffect(() => {
        const page = document.getElementById('root');
        page?.setAttribute('inert', '');
        listRef.current?.querySelector<HTMLElement>('button')?.focus();
        return () => {
            page?.removeAttribute('inert');
            document.querySelector<HTMLElement>('.lu-toolbar .gds-dropdown__trigger')?.focus({ preventScroll: true });
        };
    }, []);

    return createPortal(
        <div className={`league-order gymnast-order${fullScreen ? ' league-sheet' : ''}`}>
            <Dialog
                open
                onClose={close}
                title="My order"
                actions={
                    <>
                        <Button variant="secondary" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button variant="primary" onClick={save}>
                            {saving ? 'Saving…' : 'Save order'}
                        </Button>
                    </>
                }
            >
                <p className="gymnast-order__hint">Drag the dots, or {fullScreen ? 'tap' : 'click'} a number to change it.{fullScreen && someLast && ' Injured and bye week gymnasts still go last.'}</p>
                <ol className="dl-rows" ref={listRef} style={rankRoom(list.length)}>
                    {list.map((g, i) => (
                        <li key={g.id}>
                            <button
                                type="button"
                                className="dls__grip"
                                data-grip={g.id}
                                aria-label={`Move ${fullName(g)}, number ${i + 1} of ${list.length}. Use the up and down arrow keys.`}
                                onKeyDown={(e) => {
                                    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                                    e.preventDefault();
                                    move(i, i + (e.key === 'ArrowUp' ? -1 : 1), `[data-grip="${g.id}"]`);
                                }}
                            >
                                <DragIcon />
                            </button>
                            <RankNumber rank={i + 1} count={() => list.length} name={fullName(g)} onMove={(to) => move(i, to - 1)} />
                            <span className="tr-g">
                                <SchoolLogo team={g.team} size={26} />
                                <span className="tr-g__text">
                                    <span className="tr-g__line">
                                        <span className="tr-g__name">{fullName(g)}</span>
                                        {g.injuryStatus !== 'healthy' && (
                                            <span className="tr-g__mark tr-g__mark--injured" title={injuryLabel(g.injuryStatus, g.injuryNote)}>
                                                <InjuryIcon size={15} />
                                                <span className="sr-only">Injured</span>
                                            </span>
                                        )}
                                    </span>
                                    {events(g) && <span className="tr-g__sub">{events(g)}</span>}
                                </span>
                            </span>
                        </li>
                    ))}
                </ol>
                {error && (
                    <p className="league-order__error" role="alert">
                        {error}
                    </p>
                )}
                <p className="league-order__spoken" aria-live="polite">
                    {spoken}
                </p>
            </Dialog>
        </div>,
        document.body
    );
}
