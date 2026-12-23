import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Button, CheckIcon, Dialog, LinkSimpleIcon, PlusIcon, type LeagueOption } from 'gymcord-design-system';

/** Phones, upright or sideways. Bigger screens keep the design system's drop-down menu. */
export const LEAGUE_SHEET_QUERY = '(max-width: 640px), (max-height: 500px)';

/**
 * Every league on one full screen, for phones, where the drop-down menu hid
 * some of them below a scroll. Rows shrink to fit more leagues before the list
 * scrolls (see styles/league-sheet.css), and Join and Create stay in view.
 */
export function LeagueSheet({
    leagues,
    activeLeagueId,
    needLineups,
    onPick,
    onJoin,
    onCreate,
    onClose
}: {
    leagues: LeagueOption[];
    /** Null outside a league. */
    activeLeagueId: string | null;
    /** Teams (membership ids) to mark "Lineups not yet set". */
    needLineups: Set<number>;
    onPick: (id: string) => void;
    onJoin: () => void;
    onCreate: () => void;
    onClose: () => void;
}) {
    const listRef = useRef<HTMLUListElement>(null);

    // Keep the keyboard and screen readers in the list while it's open, then hand them back to the button that opened it.
    useEffect(() => {
        const opener = document.activeElement as HTMLElement | null;
        const page = document.getElementById('root');
        page?.setAttribute('inert', '');
        const list = listRef.current;
        (list?.querySelector<HTMLElement>('[aria-current]') ?? list?.querySelector<HTMLElement>('button'))?.focus();
        return () => {
            page?.removeAttribute('inert');
            opener?.focus({ preventScroll: true });
        };
    }, []);

    return createPortal(
        <div className="league-sheet">
            <Dialog
                open
                onClose={onClose}
                title="Your leagues"
                actions={
                    <>
                        <Button variant="secondary" onClick={onJoin}>
                            <LinkSimpleIcon size={18} /> Join a league
                        </Button>
                        <Button variant="secondary" onClick={onCreate}>
                            <PlusIcon size={18} /> Create a league
                        </Button>
                    </>
                }
            >
                <ul className="league-sheet__list" ref={listRef}>
                    {leagues.map((l) => (
                        <li key={l.id}>
                            <button
                                type="button"
                                className="league-sheet__row"
                                aria-current={l.id === activeLeagueId ? 'true' : undefined}
                                onClick={() => onPick(l.id)}
                            >
                                <span className="league-sheet__badge">{l.icon}</span>
                                <span className="league-sheet__text">
                                    <span className="league-sheet__team">{l.teamName}</span>
                                    <span className="league-sheet__league">{l.leagueName}</span>
                                </span>
                                {needLineups.has(Number(l.id)) && <span className="league-sheet__need">Lineups not yet set</span>}
                                {l.id === activeLeagueId && <CheckIcon size={20} />}
                            </button>
                        </li>
                    ))}
                </ul>
            </Dialog>
        </div>,
        document.body
    );
}
