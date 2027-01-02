import { Fragment, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnalyticsIcon, Button, PlusIcon, SwapIcon, type LeagueOption } from 'gymcord-design-system';
import { Dialog } from './Dialog';
import type { LeagueMembership } from '../lib/api';
import { leagueNeeds, myPlaces, type LeagueNeed } from '../lib/leagueNeeds';
import { markTipSeen, tipSeen } from '../lib/seenTips';
import { ordinal } from '../lib/lineups';
import { isDrafting, isMyTurn, type DraftNow } from '../lib/draftNow';
import { DRAFTED, DRAFTING, EMPTY, groupLeagues, isHostOf, isPreDraft, MY_TURN, UNDRAFTED } from '../lib/predraft';
import { useSeason } from '../lib/SeasonContext';
import { DraftWhen } from './DraftWhen';
import { HostBadge } from './HostBadge';
import { LineupIcon } from './LineupIcons';
import { SpotlightTour } from './SpotlightTour';

/** Phones, upright or sideways. Bigger screens keep the design system's drop-down menu. */
export const LEAGUE_SHEET_QUERY = '(max-width: 640px), (max-height: 500px)';

/** The first-time tips. Each points at the first league it's about. */
type LeagueListTip = 'lineups' | 'place';
const tipStep = (tip: LeagueListTip) =>
    tip === 'lineups'
        ? { targets: ['.league-sheet [data-tip="lineups"]'], title: 'A nudge to set lineups', body: 'This symbol means your lineups for the upcoming week still need to be set.' }
        : { targets: ['.league-sheet [data-tip="place"]'], title: 'Your place in the league', body: 'This is your place in the season standings.' };

/** How long to wait to learn which leagues go on top, so rows don't move once they show. */
const WAIT_MS = 500;
/** Tips that come later than this would land under someone's finger. */
const TIPS_WAIT_MS = 1200;

/**
 * Every league on one full screen, for phones, where the drop-down menu hid
 * some of them below a scroll. Drafts where it's your turn go on top, then the other drafts happening now, then the ones that need you, the ones
 * with nobody but you, the ones that haven't drafted, and the rest show your place. Rows shrink to fit more leagues before
 * the list scrolls (see styles/league-sheet.css), and Create stays in view.
 */
export function LeagueSheet({
    leagues,
    memberships,
    activeLeagueId,
    newLeagueIds,
    askDrafts,
    drafts,
    onPick,
    onCreate,
    onAllTeams,
    onClose,
    onEditOrder
}: {
    /** The leagues to show; each id is a membership id. */
    leagues: LeagueOption[];
    memberships: LeagueMembership[];
    /** Null outside a league. */
    activeLeagueId: string | null;
    /** Leagues just joined or created: they say "New". */
    newLeagueIds: string[];
    /** Finds out which drafts are happening now. The answers land in `drafts` too. */
    askDrafts: () => Promise<Map<number, DraftNow>>;
    drafts: Map<number, DraftNow>;
    /** `path` is set when the league needs something: the page that deals with it. */
    onPick: (id: string, path?: string) => void;
    onCreate: () => void;
    /** Left out with fewer than two drafted teams. */
    onAllTeams?: () => void;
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
    // The same for the drafts happening now.
    const [draftsAtOpen, setDraftsAtOpen] = useState(drafts);
    // Tips to show, decided once per opening. One that isn't ready in time comes the next time the list opens.
    const [settled, setSettled] = useState(false);
    const [tips, setTips] = useState<LeagueListTip[]>([]);

    // Looked up each time the list opens, so a lineup just set drops its label. If it fails, the list still works.
    useEffect(() => {
        if (memberships.length === 0) return;
        let cancelled = false;
        // The first answer, or running out of time, decides what's on top.
        let decided = onTop !== null;
        const place = (ids: number[], found?: Map<number, DraftNow>) => {
            if (cancelled || decided) return;
            decided = true;
            if (found) setDraftsAtOpen(found);
            setOnTop(new Set(ids.map(String)));
        };
        const late = window.setTimeout(() => place([]), WAIT_MS);
        const needed = Promise.all([leagueNeeds(memberships, season), askDrafts()]).then(
            ([found, running]) => {
                if (!cancelled) setNeeds(found);
                place([...found.keys()], running);
            },
            () => place([])
        );
        const placed = myPlaces(memberships, season).then((p) => !cancelled && setPlaces(p), () => {});
        const settle = () => !cancelled && setSettled(true);
        const tipsLate = window.setTimeout(settle, TIPS_WAIT_MS);
        Promise.all([needed, placed]).then(settle);
        return () => {
            cancelled = true;
            window.clearTimeout(late);
            window.clearTimeout(tipsLate);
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
        // With a turn waiting, the list stays at the top instead of scrolling to the open league.
        if (ready) (list?.querySelector<HTMLElement>('[aria-current]') ?? list?.querySelector<HTMLElement>('button'))?.focus({ preventScroll: Boolean(list?.querySelector('.league-sheet__head--turn')) });
    }, [ready]);

    const userId = memberships[0]?.userId;
    useEffect(() => {
        if (!ready || !settled || !userId) return;
        setTips((['lineups', 'place'] as const).filter((tip) => !tipSeen(`league-list-${tip}`) && listRef.current?.querySelector(`[data-tip="${tip}"]`)));
    }, [ready, settled, userId]);
    const endTips = () => {
        for (const tip of tips) markTipSeen(`league-list-${tip}`);
        setTips([]);
        (listRef.current?.querySelector<HTMLElement>('[aria-current]') ?? listRef.current?.querySelector<HTMLElement>('button'))?.focus();
    };

    const hosted = new Set(memberships.filter(isHostOf).map((m) => String(m.id)));
    const waiting = new Map(memberships.filter((m) => isPreDraft(m.league)).map((m) => [String(m.id), m.league]));
    const split = groupLeagues(memberships, season.now, (m) => isDrafting(m, season.now, draftsAtOpen), (m) => isMyTurn(m, season.now, draftsAtOpen));
    const of = (group: LeagueMembership[]) => leagues.filter((l) => group.some((m) => String(m.id) === l.id));
    const turn = of(split.turn);
    const live = of(split.live);
    const top = leagues.filter((l) => onTop?.has(l.id) && !live.includes(l) && !turn.includes(l));
    const inGroup = (group: LeagueMembership[]) => leagues.filter((l) => !onTop?.has(l.id) && group.some((m) => String(m.id) === l.id));
    const empty = inGroup(split.empty);
    const undrafted = inGroup(split.undrafted);
    const rest = inGroup(split.drafted);
    const groups = [
        { title: MY_TURN, leagues: turn, green: true },
        { title: DRAFTING, leagues: live },
        { title: 'Needs you', leagues: top },
        { title: EMPTY, leagues: empty },
        { title: UNDRAFTED, leagues: undrafted },
        { title: top.length > 0 ? 'All set' : DRAFTED, leagues: rest }
    ].filter((g) => g.leagues.length > 0);
    // Drafted leagues on their own don't need a heading.
    const headed = turn.length > 0 || live.length > 0 || top.length > 0 || empty.length > 0 || undrafted.length > 0;
    const ROW = 'minmax(min-content, 64px)';
    const rows = groups.flatMap((g, i) => [...(headed ? [i ? '44px' : '32px'] : []), ...g.leagues.map(() => ROW)]);

    const heading = (text: string, green = false) => (
        <li className={`league-sheet__head${green ? ' league-sheet__head--turn' : ''}`}>
            <h4>{text}</h4>
        </li>
    );
    const row = (l: LeagueOption) => {
        const need = needs.get(Number(l.id));
        const place = places.get(Number(l.id));
        const drafting = waiting.get(l.id);
        const here = l.id === activeLeagueId;
        return (
            <li key={l.id}>
                <button type="button" className="league-sheet__row" aria-current={here ? 'true' : undefined} onClick={() => onPick(l.id, need?.path)}>
                    <span className="league-sheet__badge">{l.icon}</span>
                    <span className="league-sheet__text">
                        <span className="league-sheet__name">
                            <span className="league-sheet__team">{l.teamName}</span>
                            {newLeagueIds.includes(l.id) && <span className="league-new">New</span>}
                        </span>
                        <span className="league-sheet__line">
                            <span className="league-sheet__league">{l.leagueName}</span>
                            {hosted.has(l.id) && <HostBadge />}
                        </span>
                    </span>
                    {need && (
                        <span className="league-sheet__place" role="img" aria-label={need.label} data-tip={need.trades ? undefined : 'lineups'}>
                            {need.trades}
                            {need.trades ? <SwapIcon size={22} /> : <LineupIcon name="clipboard" size={22} />}
                        </span>
                    )}
                    {!need && drafting && !turn.includes(l) && <DraftWhen league={drafting} live={live.includes(l)} now={drafts.get(drafting.id)} />}
                    {!need && place && <span className="league-sheet__place" data-tip="place">{ordinal(place)}</span>}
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
                        {onAllTeams && (
                            <Button variant="secondary" onClick={onAllTeams}>
                                <AnalyticsIcon size={18} /> All teams
                            </Button>
                        )}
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
                        {groups.map((g) => (
                            <Fragment key={g.title}>
                                {headed && heading(g.title, 'green' in g)}
                                {g.leagues.map(row)}
                            </Fragment>
                        ))}
                    </ul>
                )}
            </Dialog>
            {tips.length > 0 && (
                <SpotlightTour
                    steps={tips.map((tip) => tipStep(tip))}
                    canSkip
                    onStep={(i) => listRef.current?.querySelector(`[data-tip="${tips[i]}"]`)?.scrollIntoView({ block: 'center' })}
                    onDone={endTips}
                />
            )}
        </div>,
        document.body
    );
}
