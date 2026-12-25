import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, ChevronDownIcon, ChevronUpIcon, type LeagueOption } from 'gymcord-design-system';
import { Dialog } from './Dialog';
import { DragIcon } from './RowIcons';
import { useDragToReorder } from '../lib/useDragToReorder';

/**
 * Put your leagues in your own order: drag one by its dots, tap it for up and
 * down arrows, use the arrow keys on the dots, or sort them all A to Z.
 * Nothing changes until Save. On phones it fills the screen, like the list of
 * leagues it opens from (LeagueSheet).
 */
export function LeagueOrder({ leagues, fullScreen, onSave, onClose }: { leagues: LeagueOption[]; fullScreen: boolean; onSave: (ids: string[]) => Promise<void>; onClose: () => void }) {
    const [list, setList] = useState(leagues);
    /** The order before A to Z, for Undo. */
    const [unsorted, setUnsorted] = useState<LeagueOption[] | null>(null);
    /** The league showing its arrows. */
    const [picked, setPicked] = useState<string | null>(null);
    const [spoken, setSpoken] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const listRef = useRef<HTMLOListElement>(null);
    const focusRef = useRef<string | null>(null);

    /** `focus` finds what the keyboard should stay on, because moving a row can drop it. */
    function move(from: number, to: number, focus?: string) {
        if (to < 0 || to >= list.length) return;
        const next = [...list];
        const [league] = next.splice(from, 1);
        next.splice(to, 0, league);
        focusRef.current = focus ?? null;
        setList(next);
        setUnsorted(null);
        setSpoken(`${league.teamName} is now number ${to + 1} of ${next.length}.`);
    }
    useDragToReorder(listRef, true, move);
    useEffect(() => {
        if (focusRef.current) listRef.current?.querySelector<HTMLElement>(focusRef.current)?.focus();
        focusRef.current = null;
    }, [list]);

    // By league, not team: many people give their teams the same name everywhere.
    function sort() {
        setUnsorted(list);
        setList([...list].sort((a, b) => a.leagueName.localeCompare(b.leagueName, undefined, { numeric: true, sensitivity: 'base' })));
        setPicked(null);
        setSpoken('Sorted by league name.');
    }
    function undo() {
        if (unsorted) setList(unsorted);
        setUnsorted(null);
        setSpoken('Your order is back.');
    }

    async function save() {
        if (saving) return;
        setSaving(true);
        setError('');
        try {
            await onSave(list.map((l) => l.id));
        } catch (e) {
            // On the test site, a test date makes leagues look-only, and the database says so.
            const why = (e as { message?: string }).message ?? '';
            setError(why.includes('test date') ? why : 'Your order wasn\u2019t saved. Check your connection and try again.');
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
            document.querySelector<HTMLElement>('button.gds-league-switcher')?.focus({ preventScroll: true });
        };
    }, []);

    return createPortal(
        <div className={`league-order${fullScreen ? ' league-sheet' : ''}`}>
            <Dialog
                open
                onClose={onClose}
                title="Edit order"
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
                <div className="league-order__bar">
                    <span>{unsorted ? 'Sorted by league name.' : `Drag a league, or ${fullScreen ? 'tap' : 'click'} it to use arrows.`}</span>
                    <button type="button" onClick={unsorted ? undo : sort}>
                        {unsorted ? 'Undo' : 'Sort A to Z'}
                    </button>
                </div>
                <ol className="league-order__list" ref={listRef}>
                    {list.map((l, i) => {
                        const open = picked === l.id;
                        return (
                            <li key={l.id} className={open ? 'league-order__row--open' : undefined}>
                                <button type="button" className="league-order__pick" aria-expanded={open} onClick={() => setPicked(open ? null : l.id)}>
                                    <span className="league-sheet__badge">{l.icon}</span>
                                    <span className="league-sheet__text">
                                        <span className="league-sheet__team">{l.teamName}</span>
                                        <span className="league-sheet__league">{l.leagueName}</span>
                                    </span>
                                </button>
                                {open && (
                                    <>
                                        <button type="button" className="league-order__arrow" data-up={l.id} aria-disabled={i === 0} aria-label={`Move ${l.teamName} up`} onClick={() => move(i, i - 1, `[data-up="${l.id}"]`)}>
                                            <ChevronUpIcon size={20} />
                                        </button>
                                        <button type="button" className="league-order__arrow" data-down={l.id} aria-disabled={i === list.length - 1} aria-label={`Move ${l.teamName} down`} onClick={() => move(i, i + 1, `[data-down="${l.id}"]`)}>
                                            <ChevronDownIcon size={20} />
                                        </button>
                                    </>
                                )}
                                <button
                                    type="button"
                                    className="dls__grip"
                                    data-grip={l.id}
                                    aria-label={`Move ${l.teamName}, number ${i + 1} of ${list.length}. Use the up and down arrow keys.`}
                                    onKeyDown={(e) => {
                                        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                                        e.preventDefault();
                                        move(i, i + (e.key === 'ArrowUp' ? -1 : 1), `[data-grip="${l.id}"]`);
                                    }}
                                >
                                    <DragIcon />
                                </button>
                            </li>
                        );
                    })}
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
