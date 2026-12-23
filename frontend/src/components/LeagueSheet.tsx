import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, CheckIcon, Dialog, LinkSimpleIcon, PlusIcon, type LeagueOption } from 'gymcord-design-system';
import type { LeagueMembership } from '../lib/api';
import { leagueNeeds, myPlaces, type LeagueNeed } from '../lib/leagueNeeds';
import { ordinal } from '../lib/lineups';
import { useSeason } from '../lib/SeasonContext';

/** Phones, upright or sideways. Bigger screens keep the design system's drop-down menu. */
export const LEAGUE_SHEET_QUERY = '(max-width: 640px), (max-height: 500px)';

/** How long to wait to learn which leagues go on top, so rows don't move once they show. */
const WAIT_MS = 500;

/**
 * Every league on one full screen, for phones, where the drop-down menu hid
 * some of them below a scroll. The ones that need you go on top, and the
 * rest show your place. Rows shrink to fit more leagues before
 * the list scrolls (see styles/league-sheet.css), and Join and Create stay in view.
 */
export function LeagueSheet({
    leagues,
    memberships,
    activeLeagueId,
    newLeagueIds,
    onPick,
    onJoin,
    onCreate,
    onClose,
    onEditOrder
}: {
    /** The leagues to show; each id is a membership id. */
    leagues: LeagueOption[];
    memberships: LeagueMembership[];
    /** Null outside a league. */
    activeLeagueId: string | null;
    /** Leagues just joined or created: they say "New" instead of showing the check. */
    newLeagueIds: string[];
    /** `path` is set when the league needs something: the page that deals with it. */
    onPick: (id: string, path?: string) => void;
    onJoin: () => void;
    onCreate: () => void;
    onClose: () => void;
    /** Left out with a single league. `needsYou` says some leagues are on top because they need something. */
    onEditOrder?: (needsYou: boolean) => void;
}) {
    const season = useSeason();
    const listRef = useRef<HTMLUListElement>(null);
    const [needs, setNeeds] = useState<Map<number, LeagueNeed>>(new Map());
    const [places, setPlaces] = useState<Map<number, number>>(new Map());
    // The leagues on top, decided once per opening. Null until then.
    const [onTop, setOnTop] = useState<Set<string> | null>(null);

    // Looked up each time the list opens, so a lineup just set drops its label. If it fails, the list still works.
    useEffect(() => {
        if (memberships.length === 0) return;
        let cancelled = false;
        // The first answer, or running out of time, decides what's on top.
        const place = (ids: number[]) => !cancelled && setOnTop((was) => was ?? new Set(ids.map(String)));
        const late = window.setTimeout(() => place([]), WAIT_MS);
        leagueNeeds(memberships, season).then(
            (found) => {
                if (!cancelled) setNeeds(found);
                place([...found.keys()]);
            },
            () => place([])
        );
        myPlaces(memberships, season).then((p) => !cancelled && setPlaces(p), () => {});
        return () => {
            cancelled = true;
            window.clearTimeout(late);
        };
        // The season clock ticks every 30 seconds. Only a new week matters here.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [memberships, season.season, season.week, season.phase]);

    // Keep the keyboard and screen readers in the list while it's open, then hand them back to the button that opened it.
    useEffect(() => {
        const opener = document.activeElement as HTMLElement | null;
        const page = document.getElementById('root');
        page?.setAttribute('inert', '');
        return () => {
            page?.removeAttribute('inert');
            opener?.focus({ preventScroll: true });
        };
    }, []);
    const ready = onTop !== null;
    useEffect(() => {
        const list = listRef.current;
        if (ready) (list?.querySelector<HTMLElement>('[aria-current]') ?? list?.querySelector<HTMLElement>('button'))?.focus();
    }, [ready]);

    const top = leagues.filter((l) => onTop?.has(l.id));
    const rest = leagues.filter((l) => !onTop?.has(l.id));
    const ROW = 'minmax(min-content, 64px)';
    const rows = top.length ? ['32px', ...top.map(() => ROW), ...(rest.length ? ['32px', ...rest.map(() => ROW)] : [])] : rest.map(() => ROW);

    const heading = (text: string) => (
        <li className="league-sheet__head">
            <h4>{text}</h4>
        </li>
    );
    const row = (l: LeagueOption) => {
        const need = needs.get(Number(l.id));
        const place = places.get(Number(l.id));
        const here = l.id === activeLeagueId;
        return (
            <li key={l.id}>
                <button type="button" className="league-sheet__row" aria-current={here ? 'true' : undefined} onClick={() => onPick(l.id, need?.path)}>
                    <span className="league-sheet__badge">{l.icon}</span>
                    <span className="league-sheet__text">
                        <span className="league-sheet__team">{l.teamName}</span>
                        <span className="league-sheet__league">{l.leagueName}</span>
                    </span>
                    {need ? <span className="league-sheet__need">{need.label}</span> : place && <span className="league-sheet__place">{ordinal(place)}</span>}
                    {newLeagueIds.includes(l.id) ? <span className="league-new">New</span> : here && <CheckIcon size={20} />}
                </button>
            </li>
        );
    };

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
                {onEditOrder && (
                    <button type="button" className="league-sheet__edit" onClick={() => onEditOrder(top.length > 0)}>
                        Edit order
                    </button>
                )}
                {ready && (
                    <ul className="league-sheet__list" ref={listRef} style={{ gridTemplateRows: rows.join(' ') }}>
                        {top.length > 0 && heading('Needs you')}
                        {top.map(row)}
                        {top.length > 0 && rest.length > 0 && heading('All set')}
                        {rest.map(row)}
                    </ul>
                )}
            </Dialog>
        </div>,
        document.body
    );
}
