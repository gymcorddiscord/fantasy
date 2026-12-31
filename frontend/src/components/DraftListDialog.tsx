import { CSSProperties, memo, ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, LoadingIndicator, SearchBar, Text } from 'gymcord-design-system';
import { Dialog } from './Dialog';
import { api, Gymnast, type League } from '../lib/api';
import { ListRounds } from './DraftRounds';
import { gymcordAdditions, loadDraftList, saveDraftList, SEARCH_FROM, useCanAddGymcord } from '../lib/draftList';
import { markTipSeen, tipSeen } from '../lib/seenTips';
import { EventAverages } from './EventAverages';
import { EventHeads, FreeAgentPicker, GymnastLine, hasScores } from '../pages/Trades';
import type { PickHelp } from '../lib/pickHelp';
import { savedScore, saveScore } from '../lib/draftScores';
import { useClubHighs } from '../lib/clubHighs';
import { isBestSort, isMoreStat, moreRow, needsSeasonStats, rowStats, RowStats, useMoreStats, useSeasonStats } from '../lib/poolStats';
import { tradeErrorMessage } from '../lib/trades';
import { GYMCORD_RANKING } from '../lib/gymcordList';
import { inPool, limitedOnlyByTeams, PoolLimit, poolWho, siteChoice, useDraftPool } from '../lib/draftPool';
import { oneOfEach } from '../lib/everyTeam';
import { listGoal } from '../lib/listGoal';
import { rankBySearch } from '../lib/search';
import { useDragToReorder } from '../lib/useDragToReorder';
import { loadAliasListIds, saveAliasList, useAliases } from '../lib/aliases';
import { HIDDEN_NOTE, useStatsHidden } from '../lib/hardMode';
import { statMeaning } from '../lib/statMeanings';
import { OtherList, useOtherLists } from '../lib/otherLists';
import { useLoad } from '../lib/refresh';
import { useSeason } from '../lib/SeasonContext';
import { GYMNAST_HEADINGS, gymnastCells, saveSpreadsheet } from '../lib/spreadsheet';
import { MOBILE_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import { CopyListDialog } from './CopyListDialog';
import { PasteListDialog } from './DraftListPaste';
import { GymnastSheet } from './GymnastSheet';
import { SpotlightTour, TourStep } from './SpotlightTour';
import { LIST_SCORES, MORE_LIST_SCORES, type ListScore } from './PoolFilters';
import { ScoreMenu } from './ScoreMenu';
import { useToast } from './Toast';
import { DragIcon, RemoveIcon } from './RowIcons';

/** How to put them in order comes after, on the Draft tab (FirstTimeTips). */
const guideSteps = (statsHidden: boolean): TourStep[] => [
    {
        targets: ['.dl-find .tr-pick__add'],
        title: 'Add gymnasts',
        body: `Tap Add to put a gymnast at the end of your list${statsHidden ? '' : ', or tap their name for stats'}. Already have a list? Tap Paste a list.`
    },
    {
        targets: ['.dl-find .tr-fa__filters'],
        title: 'Find who you want',
        body: `Search by name or school${statsHidden ? '' : ', or pick an event'}. Gymnasts out long term are hidden at first. The filter button can show them, or narrow by class, division or conference.`
    }
];

/** The Gymcord ranking, without anyone outside the league's draft pool. */
function useGymcordList(poolLimit: PoolLimit): number[] {
    const pool = useDraftPool(poolLimit, poolLimit !== null);
    return useMemo(() => {
        if (!poolLimit) return GYMCORD_RANKING;
        const ids = new Set((pool ?? []).map((g) => g.id));
        return GYMCORD_RANKING.filter((id) => ids.has(id));
    }, [poolLimit, pool]);
}

/** Said once above a list that holds gymnasts the league can't draft, usually because the host changed the limit. They stay saved. */
function OutsidePool({ count, poolLimit }: { count: number; poolLimit: PoolLimit }) {
    if (count === 0) return null;
    if (limitedOnlyByTeams(poolLimit))
        return (
            <p className="dls__sub">
                {count === 1 ? '1 gymnast on your list is hidden because you have her on another team, so the draft skips her.' : `${count} gymnasts on your list are hidden because you have them on other teams, so the draft skips them.`}
            </p>
        );
    return (
        <p className="dls__sub">
            This league’s draft pool is {poolWho(poolLimit)}, so {count === 1 ? '1 gymnast from your list isn’t' : `${count} gymnasts from your list aren’t`} shown. The draft skips {count === 1 ? 'her' : 'them'}.
        </p>
    );
}

/** What every team in this league must have. The site takes care of it, so this only says why it skips someone. */
function OneOfEach({ kinds, live }: { kinds: string[] | null | undefined; live?: boolean }) {
    if (!kinds) return null;
    return (
        <p className="dls__sub">
            Every team needs {oneOfEach(kinds)}. When the site picks for you, it may skip names on your list to get you one of each.{!live && ' If your list runs out of them, it picks one for you.'}
        </p>
    );
}

/** Where a team's draft list is kept. A league with aliases has a list of those. */
function useSavedList(memberId: number) {
    const aliases = useAliases();
    return {
        aliases,
        load: async () => {
            if (!aliases) return loadDraftList(memberId);
            const byId = new Map(aliases.map((g) => [g.id, g]));
            return (await loadAliasListIds(memberId)).flatMap((id) => byId.get(id) ?? []);
        },
        save: (list: Gymnast[], stored: Set<number>) => (aliases ? saveAliasList(memberId, list.map((g) => g.id)) : saveDraftList(memberId, list, stored))
    };
}

/** The size of a league that autodrafts, to tell how long a draft list should be. */
export interface DraftSize {
    /** The most teams that can join, or the teams in it now if there's no limit. */
    teams: number;
    /** More teams could still join. */
    upTo: boolean;
    rosterSize: number;
}

/** "With up to 10 teams, a list of about 120 gymnasts should be enough." It can still run out. Null once the list is long enough. */
function useListGoal(size: DraftSize | undefined, poolLimit: PoolLimit, count: number): string | null {
    const aliases = useAliases();
    const pool = useDraftPool(poolLimit, Boolean(size && poolLimit));
    if (!size || aliases || (poolLimit && !pool)) return null;
    const goal = listGoal(size.teams, size.rosterSize, poolLimit, pool && pool.length);
    return goal === null || count >= goal ? null : `With ${size.upTo ? 'up to ' : ''}${size.teams} teams, a list of about ${goal} gymnasts should be enough.`;
}

/** Room for the list's longest number (.dl-rank). */
export const rankRoom = (count: number) => ({ '--digits': Math.max(2, String(count).length) }) as CSSProperties;

const fullName = (g: Gymnast) => `${g.firstName} ${g.lastName}`;

/** A gymnast's place in the list. Tap it to type a new one. */
export function RankNumber({ rank, first = 1, count, name, onMove }: { rank: number; /** The list's first number, when it carries on from another one. */ first?: number; count: () => number; name: string; onMove: (to: number, byKeyboard: boolean) => void }) {
    const [draft, setDraft] = useState<string | null>(null);
    // After the keyboard closes the box without a move, focus goes back to the number.
    const refocusRef = useRef(false);

    function commit(byKeyboard: boolean) {
        const typed = parseInt(draft ?? '', 10);
        const to = Number.isNaN(typed) ? rank : Math.min(count(), Math.max(first, typed));
        refocusRef.current = byKeyboard && to === rank;
        setDraft(null);
        if (to !== rank) onMove(to, byKeyboard);
    }

    if (draft === null) {
        return (
            <button type="button" className="dl-rank" autoFocus={refocusRef.current} aria-label={`Number ${rank}, ${name}. Type a new spot.`} onClick={() => setDraft(String(rank))}>
                {rank}
            </button>
        );
    }
    return (
        <input
            className="dl-rank dl-rank--edit"
            type="text"
            inputMode="numeric"
            enterKeyHint="done"
            maxLength={4}
            autoFocus
            aria-label={`New spot for ${name}, ${first} to ${count()}`}
            value={draft}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setDraft(e.target.value.replace(/\D/g, ''))}
            onBlur={() => commit(false)}
            onKeyDown={(e) => {
                if (e.key === 'Enter') {
                    // Otherwise the same key press also taps the number that gets focus next.
                    e.preventDefault();
                    commit(true);
                }
                if (e.key === 'Escape') {
                    // Cancels the typing only; the pop-up stays open.
                    e.stopPropagation();
                    refocusRef.current = true;
                    setDraft(null);
                }
            }}
        />
    );
}

/** "Added Fay Hale to spot 16", where the number is a box to type another spot in. */
export function AddedSpot({ g, rank, count, onMove, onUndo }: { g: Gymnast; rank: number; count: () => number; onMove: (to: number) => void; onUndo?: () => void }) {
    const [moved, setMoved] = useState(false);
    return (
        <span className="spot" style={rankRoom(count())}>
            <span className="spot__who">
                {moved ? 'Moved' : 'Added'} <b>{fullName(g)}</b>
            </span>{' '}
            <span className="spot__place">
                to spot <RankNumber key={g.id} rank={rank} count={count} name={fullName(g)} onMove={(to) => (setMoved(true), onMove(to))} />
                {onUndo && (
                    <button type="button" className="spot__undo" onClick={onUndo}>
                        Undo
                    </button>
                )}
            </span>
        </span>
    );
}

export interface RowActions {
    /** How many gymnasts are on the list. */
    count: () => number;
    /** Moves a gymnast on the full list, then puts the keyboard focus on whatever `focus` finds. */
    move: (from: number, to: number, focus?: string) => void;
    /** Moves the row at this spot on screen past the next one up or down. */
    step: (at: number, by: 1 | -1, focus: string) => void;
    open?: (g: Gymnast) => void;
    remove?: (g: Gymnast) => void;
    /** Live draft: choose this gymnast for the turn that's on now. */
    pick?: (g: Gymnast) => void;
}

/** Callbacks that never change, so moving one gymnast in a long list doesn't redraw every row. */
export function useRowActions(actions: RowActions): RowActions {
    const latest = useRef(actions);
    latest.current = actions;
    const [stable] = useState<RowActions>(() => ({
        count: () => latest.current.count(),
        move: (from, to, focus) => latest.current.move(from, to, focus),
        step: (at, by, focus) => latest.current.step(at, by, focus),
        open: actions.open && ((g) => latest.current.open?.(g)),
        remove: actions.remove && ((g) => latest.current.remove?.(g)),
        pick: actions.pick && ((g) => latest.current.pick?.(g))
    }));
    return stable;
}

/** One gymnast on the list. `at` is the row's place on screen, which differs from `index` in a search. */
export const DraftRow = memo(function DraftRow({ g, index, at, stats, canDrag, logoOnly, help, canPick, actions }: { g: Gymnast; index: number; at: number; /** Shown in place of her averages. */ stats?: RowStats; canDrag: boolean; /** Leave the school's name out: the logo says it. */ logoOnly?: boolean; /** On a computer in the live draft: what she'd do for your team. */ help?: PickHelp; canPick?: /** On your turn, or shown but off until then. */ 'now' | 'later' | /** Not in this round: the theme leaves her out. */ 'misfit'; actions: RowActions }) {
    return (
        <li>
            {canDrag && (
                <button
                    type="button"
                    className="dls__grip"
                    data-grip={g.id}
                    aria-label={`Move ${fullName(g)}, number ${index + 1}. Use the up and down arrow keys.`}
                    onKeyDown={(e) => {
                        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                        e.preventDefault();
                        actions.step(at, e.key === 'ArrowUp' ? -1 : 1, `[data-grip="${g.id}"]`);
                    }}
                >
                    <DragIcon />
                </button>
            )}
            {/* Typing a number by keyboard stays at this spot on screen, ready for the next one. */}
            <RankNumber
                rank={index + 1}
                count={actions.count}
                name={fullName(g)}
                onMove={(to, byKeyboard) => actions.move(index, to - 1, byKeyboard ? `li:nth-child(${at + 1}) .dl-rank` : undefined)}
            />
            <GymnastLine g={g} stats={stats} onOpen={actions.open} aaTotal injuryIcon logoOnly={logoOnly} help={help} green />
            {canPick && (
                <Button className={`ld-mini${canPick === 'now' ? '' : ` ld-mini--${canPick}`}`} disabled={canPick !== 'now'} title={canPick === 'later' ? 'You can draft her on your turn' : undefined} onClick={() => actions.pick?.(g)} aria-label={`Draft ${fullName(g)}`}>
                    Draft
                </Button>
            )}
            {actions.remove && (
                <button type="button" className="dl-remove" aria-label={`Remove ${fullName(g)}`} onClick={() => actions.remove!(g)}>
                    <RemoveIcon />
                </button>
            )}
        </li>
    );
});

/**
 * The list, or the part of it that's searched for, each with their place on the full list.
 * Always in the list's own order, so rows can be dragged whatever is on. The scores picked only change the numbers.
 */
export function useListView(list: Gymnast[] | null) {
    const toast = useToast();
    const statsHidden = useStatsHidden();
    const phone = useMediaQuery(MOBILE_QUERY);
    const [query, setQuery] = useState('');
    const [picked, setPicked] = useState<ListScore>(() => savedScore('list', [...LIST_SCORES, ...MORE_LIST_SCORES]));
    const scores = statsHidden ? 'scores' : picked;
    const showScores = (s: ListScore) => {
        setPicked(s);
        saveScore('list', s);
    };
    const needsSeason = needsSeasonStats(scores);
    const failed = () => {
        // Only for now: what they picked is still there next time.
        setPicked('scores');
        toast("Those scores didn't load. Check your connection and try again.", 'warning');
    };
    const season = useSeasonStats(needsSeason, failed);
    const more = useMoreStats(isMoreStat(scores), failed);
    const clubHighs = useClubHighs(scores === 'club');
    const loadingScores = (needsSeason && !season) || (isMoreStat(scores) && !more);
    /** A score other than averages. While it loads, the rows still hold averages. */
    const stat = scores === 'scores' || scores === 'name' || isBestSort(scores) || loadingScores ? null : scores;

    /** On phones, a longer name on the menu beside it cuts off the words in the search box. */
    const roomy = !phone || scores === 'scores' || scores === 'nqs' || scores === 'median';

    const all = list ?? [];
    /** Only part of the list is on screen. */
    const partial = Boolean(query.trim());
    const rows = useMemo(() => {
        const found = partial ? new Set(rankBySearch(all, query)) : null;
        return all.flatMap((g, index) => (found && !found.has(g) ? [] : [{ g, index, stats: stat && isMoreStat(stat) ? moreRow(g, stat, more, hasScores(g)) : stat ? rowStats(g, stat, 'all', season, clubHighs.get(g.id), hasScores(g)) : undefined }]));
    }, [list, query, partial, stat, season, more, clubHighs]);

    const box = (partial || all.length > (statsHidden ? SEARCH_FROM : 1)) && (
        <div className="dl-search">
            <SearchBar value={query} onChange={setQuery} placeholder={roomy ? 'Search your list' : 'Search'} />
            {!statsHidden && (
                <div className="dl-scores" role="group" aria-label="Scores to show on your list">
                    <ScoreMenu options={LIST_SCORES} more={MORE_LIST_SCORES} value={scores} onChange={showScores} />
                </div>
            )}
        </div>
    );
    const none = partial && all.length > 0 && rows.length === 0 && <p className="dl-hint">No one on your list matches.</p>;
    return {
        rows,
        /** The scores picked aren't here yet, so the rows still show averages. */
        loadingScores,
        partial,
        /** Scores other than averages are picked. */
        otherScores: scores !== 'scores',
        showAverages: () => showScores('scores'),
        /** What the scores on screen mean. Nothing in hard mode, which has none. */
        meaning: statsHidden ? undefined : statMeaning(scores),
        /** The places on the full list for moving a row on screen: right after the row it went down past, or right before the one it went up past. */
        places: (from: number, to: number): [number, number] | null => (rows[from] && rows[to] ? [rows[from].index, rows[to].index] : null),
        box,
        none
    };
}

/**
 * A team's ranked wish list for autodraft. At draft time each team, in turn,
 * gets the highest gymnast on its list who's still free; if the list runs dry,
 * the best available by season average is picked for them.
 * Every change saves by itself.
 */
export function DraftListDialog({
    memberId,
    leagueId,
    rosterSize,
    poolLimit,
    everyTeam,
    offerGymcordList: mayOfferGymcord,
    autodraft,
    onClose
}: {
    memberId: number;
    leagueId: number;
    rosterSize: number;
    /** The league's limit on who can be drafted, if it has one. */
    poolLimit: PoolLimit;
    /** What every team must have one of, if the league has that. */
    everyTeam?: string[] | null;
    /** Offer the community's ranking to start from. For leagues that draft on the site. */
    offerGymcordList: boolean;
    /** For an autodraft: the size of the league. */
    autodraft?: DraftSize;
    onClose: () => void;
}) {
    const season = useSeason();
    const lists = useSavedList(memberId);
    const gymcordList = useGymcordList(poolLimit);
    // The community's ranking is a hint too.
    const statsHidden = useStatsHidden();
    const offerGymcordList = mayOfferGymcord && !statsHidden && gymcordList.length > 0;
    const [outside, setOutside] = useState(0);
    const [list, setList] = useState<Gymnast[] | null>(null);
    const [rostered, setRostered] = useState<Map<number, number>>(new Map());
    const [loadFailed, setLoadFailed] = useState(false);
    const phone = useMediaQuery(MOBILE_QUERY);
    const [sheet, setSheet] = useState<Gymnast | null>(null);
    const [pasting, setPasting] = useState(false);
    const [pasteText, setPasteText] = useState('');
    const [adding, setAdding] = useState(false);
    const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
    const [closing, setClosing] = useState(false);
    /** The last thing that happened, and the list to go back to if it can be undone. */
    const [note, setNote] = useState<{ text: string; undo?: Gymnast[]; added?: Gymnast } | null>(null);
    // With aliases there's only a search box and Add.
    const [guide, setGuide] = useState(() => !lists.aliases && !tipSeen('draft-list-guide'));

    const rowsRef = useRef<HTMLOListElement>(null);
    const listRef = useRef<Gymnast[]>([]);
    const savedRef = useRef<Gymnast[]>([]);
    const storedRef = useRef<Set<number>>(new Set());
    const savingRef = useRef<Promise<boolean> | null>(null);
    const focusRef = useRef<string | null>(null);
    const droppedAtRef = useRef(0);

    useEffect(() => {
        (async () => {
            try {
                const [saved, lr] = await Promise.all([lists.load(), api.rosterForLeague(leagueId)]);
                const rows = saved.filter((g) => inPool(g, poolLimit));
                setOutside(saved.length - rows.length);
                listRef.current = rows;
                savedRef.current = rows;
                storedRef.current = new Set(rows.map((g) => g.id));
                setRostered(new Map(lr.map((r) => [r.gymnastId, r.leagueMemberId])));
                setList(rows);
            } catch {
                setLoadFailed(true);
            }
        })();
    }, [memberId, leagueId, poolLimit]);

    // One save at a time, always of the newest list, so quick changes can't land out of order.
    async function saveAll(): Promise<boolean> {
        setSaveState('saving');
        while (savedRef.current !== listRef.current) {
            const next = listRef.current;
            try {
                await lists.save(next, storedRef.current);
            } catch {
                setSaveState('failed');
                return false;
            }
            savedRef.current = next;
        }
        setSaveState('saved');
        return true;
    }
    function save() {
        savingRef.current ??= saveAll().finally(() => {
            savingRef.current = null;
        });
        return savingRef.current;
    }

    function change(next: Gymnast[], text?: string) {
        setNote(text ? { text, undo: listRef.current } : null);
        listRef.current = next;
        setList(next);
        save();
    }

    function toggle(g: Gymnast) {
        const cur = listRef.current;
        if (cur.some((x) => x.id === g.id)) change(cur.filter((x) => x.id !== g.id), `Removed ${fullName(g)}`);
        else {
            change([...cur, g]);
            setNote({ text: '', undo: cur, added: g });
        }
    }

    /** Right after adding: a new spot for her. Undo still takes her off again. */
    function placeAdded(g: Gymnast, to: number) {
        const undo = note?.undo;
        const next = listRef.current.filter((x) => x.id !== g.id);
        next.splice(to - 1, 0, g);
        change(next);
        setNote({ text: '', undo, added: g });
    }

    function moveTo(from: number, to: number) {
        const cur = listRef.current;
        if (from === to || from < 0 || to < 0 || from >= cur.length || to >= cur.length) return;
        const next = [...cur];
        const [g] = next.splice(from, 1);
        next.splice(to, 0, g);
        change(next, `Moved ${fullName(g)} to ${to + 1}`);
    }

    const hasList = Boolean(list && list.length > 0);
    const goal = useListGoal(autodraft, poolLimit, list?.length ?? 0);
    const view = useListView(list);
    const rowActions = useRowActions({
        count: () => listRef.current.length,
        move: (from, to, focus) => {
            if (to < 0 || to >= listRef.current.length) return;
            focusRef.current = focus ?? null;
            moveTo(from, to);
        },
        step: (at, by, focus) => {
            const places = view.places(at, at + by);
            if (!places) return;
            focusRef.current = focus;
            moveTo(...places);
        },
        open: setSheet,
        remove: toggle
    });
    useDragToReorder(rowsRef, hasList && !pasting, (from, to) => {
        droppedAtRef.current = Date.now();
        const places = view.places(from, to);
        if (places) moveTo(...places);
    });

    // Moving a row by keyboard drops focus; put it back without jumping the page around.
    useLayoutEffect(() => {
        if (!focusRef.current) return;
        const el = rowsRef.current?.querySelector<HTMLElement>(focusRef.current);
        const follow = focusRef.current.startsWith('[data-grip');
        focusRef.current = null;
        el?.focus({ preventScroll: !follow });
    }, [list]);

    async function addGymcordList() {
        setAdding(true);
        try {
            const added = await gymcordAdditions(listRef.current, poolLimit);
            if (added.length === 0) setNote({ text: 'Everyone healthy on the Gymcord list is already on yours' });
            else change([...listRef.current, ...added], `Added ${added.length} from the Gymcord list`);
        } catch (e) {
            setNote({ text: tradeErrorMessage(e) });
        } finally {
            setAdding(false);
        }
    }

    /** Rows for a picker search that only finds gymnasts already here, with their number to change. */
    function listedRows(query: string) {
        const found = rankBySearch(listRef.current, query);
        if (found.length === 0) return null;
        return (
            <>
                <EventHeads gymnasts={found} />
                <ol className="dl-rows" style={rankRoom(listRef.current.length)}>
                    {found.slice(0, 20).map((g, at) => (
                        <DraftRow key={g.id} g={g} index={listRef.current.indexOf(g)} at={at} canDrag={false} actions={rowActions} />
                    ))}
                </ol>
            </>
        );
    }

    async function close() {
        // Escape reaches this pop-up too. Only the stats on top of it should close.
        if (sheet) return;
        // Letting go of a row outside the pop-up counts as a click there. Don't close for that.
        if (Date.now() - droppedAtRef.current < 100) return;
        // Already told that saving failed, and closing anyway.
        if (saveState === 'failed') return onClose();
        setClosing(true);
        const ok = await (savingRef.current ?? true);
        setClosing(false);
        if (ok) onClose();
    }

    let status: ReactNode;
    if (saveState === 'failed') status = <span className="dl-status__failed">Not saved. Check your connection.</span>;
    else if (note)
        status = (
            <>
                {note.added ? (
                    <AddedSpot
                        key={note.added.id}
                        g={note.added}
                        rank={list!.indexOf(note.added) + 1}
                        count={() => listRef.current.length}
                        onMove={(to) => placeAdded(note.added!, to)}
                        onUndo={note.undo && (() => change(note.undo!))}
                    />
                ) : (
                    <span>{note.text}</span>
                )}
                {note.undo && !note.added && (
                    <button type="button" onClick={() => change(note.undo!)}>
                        Undo
                    </button>
                )}
            </>
        );
    else if (list) status = <span>{saveState === 'saving' ? 'Saving' : saveState === 'saved' ? 'All changes saved' : 'Changes save automatically'}</span>;

    const selected = useMemo(() => new Set((list ?? []).map((g) => g.id)), [list]);
    const averages = hasList && <EventAverages gymnasts={list!.slice(0, rosterSize)} label={list!.length > rosterSize ? `Your top ${rosterSize}` : 'Your list'} />;
    const canAddGymcord = useCanAddGymcord(offerGymcordList, list, gymcordList);

    if (pasting && list) {
        return (
            <PasteListDialog
                text={pasteText}
                setText={setPasteText}
                onList={selected}
                poolLimit={poolLimit}
                onAdd={(gs, text) => {
                    change([...listRef.current, ...gs], text);
                    setPasting(false);
                }}
                onLeave={() => setPasting(false)}
            />
        );
    }

    return (
        <>
        <Dialog
            open
            size="lg"
            onClose={close}
            title={phone ? (lists.aliases ? 'Add aliases' : 'Add gymnasts') : 'Your draft list'}
            actions={
                <>
                    <div className="dl-status" role="status">
                        {status}
                    </div>
                    {saveState === 'failed' ? <Button onClick={save}>Try again</Button> : <Button disabled={closing} onClick={close}>{closing ? 'Saving' : 'Done with draft list'}</Button>}
                </>
            }
        >
            {!list ? (
                <div className="dl-loading">{loadFailed ? <p>Your list didn't load. Close this and try again.</p> : <LoadingIndicator />}</div>
            ) : (
                <div className="dl">
                    {phone && averages}
                    {!phone && <div className="dl-list">
                        <div className="dl-head">
                            <strong>My list ({list.length})</strong>
                            {hasList && canAddGymcord && (
                                <button type="button" className="dl-link" disabled={adding} onClick={addGymcordList}>
                                    {adding ? 'Adding' : 'Add the Gymcord list'}
                                </button>
                            )}
                        </div>
                        {hasList && goal && <p className="dl-hint dl-hint--goal">{goal}</p>}
                        {averages}
                        <OutsidePool count={outside} poolLimit={poolLimit} />
                        <OneOfEach kinds={everyTeam} />
                        {list.length === 0 ? (
                            <>
                                <p className="dl-hint">{lists.aliases ? 'The draft takes the highest alias on your list that isn’t taken yet.' : "The draft takes the highest gymnast on your list who isn't taken yet."} {lists.aliases ? 'Add the ones you like.' : offerGymcordList ? 'Start with the Gymcord list, or add your own.' : 'Add gymnasts one by one, or paste a list.'}{goal && ` ${goal}`}</p>
                                {offerGymcordList && <div className="dl-gcl">
                                    <div>
                                        <strong>Gymcord list</strong>
                                        <span>Healthy gymnasts ranked by the Gymcord community</span>
                                    </div>
                                    <Button variant="secondary" disabled={adding} onClick={addGymcordList}>
                                        {adding ? 'Adding' : 'Use this list'}
                                    </Button>
                                </div>}
                            </>
                        ) : (
                            <>
                                {view.box}
                                {view.none}
                                <EventHeads gymnasts={view.rows.map((r) => r.g)} />
                                <ol className={`dl-rows${view.loadingScores ? ' dl-rows--wait' : ''}`} aria-busy={view.loadingScores} ref={rowsRef} style={rankRoom(list.length)}>
                                    {view.rows.map(({ g, index, stats }, at) => (
                                        <DraftRow key={g.id} g={g} index={index} at={at} stats={stats} canDrag actions={rowActions} />
                                    ))}
                                </ol>
                            </>
                        )}
                    </div>}
                    <div className="dl-find">
                        <div className={`dl-head${lists.aliases ? ' dl-head--bare' : ''}`}>
                            <strong>{lists.aliases ? 'Add aliases' : 'Add gymnasts'}</strong>
                            {!lists.aliases && <button type="button" className="dl-link" onClick={() => setPasting(true)}>
                                Paste a list
                            </button>}
                        </div>
                        <FreeAgentPicker
                            rostered={rostered}
                            pool={lists.aliases ?? undefined}
                            poolLimit={poolLimit}
                            selected={selected}
                            onToggle={toggle}
                            multi
                            addButtons
                            drafts
                            onOpen={setSheet}
                            listed={listedRows}
                        />
                    </div>
                    {guide && (
                        <SpotlightTour
                            steps={guideSteps(Boolean(statsHidden))}
                            canSkip
                            onDone={() => {
                                markTipSeen('draft-list-guide');
                                setGuide(false);
                            }}
                        />
                    )}
                </div>
            )}
        </Dialog>
        <GymnastSheet
            gymnast={sheet}
            season={season.season}
            onClose={() => setSheet(null)}
            actions={
                sheet && (
                    <Button variant={selected.has(sheet.id) ? 'secondary' : 'primary'} onClick={() => toggle(sheet)}>
                        {selected.has(sheet.id) ? 'Take off draft list' : 'Add to draft list'}
                    </Button>
                )
            }
        />
        </>
    );
}

const SHOW_STEP = 25;

/** The draft list on the league page before the draft runs: reorder and remove here, or open the pop-up to add. */
export function DraftListSummary({
    memberId,
    poolLimit,
    everyTeam,
    offerGymcordList: mayOfferGymcord,
    onEdit,
    live = false,
    autodraft,
    themed,
    elsewhere,
    foot
}: {
    memberId: number;
    /** The league's limit on who can be drafted, if it has one. */
    poolLimit: PoolLimit;
    /** What every team must have one of, if the league has that. */
    everyTeam?: string[] | null;
    /** Offer the community's ranking to start from. For leagues that draft on the site. */
    offerGymcordList: boolean;
    onEdit: () => void;
    /** A live draft, where you pick for yourself. */
    live?: boolean;
    /** For an autodraft: the size of the league. */
    autodraft?: DraftSize;
    /** With theme rounds: the league, so the card can say which rounds the list has someone for. */
    themed?: League | null;
    /** In a leftover league: the gymnasts they drafted somewhere else. */
    elsewhere?: ReactNode;
    /** Something more at the bottom of the card. */
    foot?: ReactNode;
}) {
    const toast = useToast();
    const season = useSeason();
    const [sheet, setSheet] = useState<Gymnast | null>(null);
    const lists = useSavedList(memberId);
    const who = lists.aliases ? 'alias' : 'gymnast';
    const whos = lists.aliases ? 'aliases' : 'gymnasts';
    const gymcordList = useGymcordList(poolLimit);
    // The community's ranking is a hint too.
    const statsHidden = useStatsHidden();
    const offerGymcordList = mayOfferGymcord && !statsHidden && gymcordList.length > 0;
    const [outside, setOutside] = useState(0);
    const [list, setList] = useState<Gymnast[] | null>(null);
    const [limit, setLimit] = useState(() => (window.matchMedia(MOBILE_QUERY).matches ? 10 : SHOW_STEP));
    const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
    const [loadFailed, setLoadFailed] = useState(false);
    const [note, setNote] = useState<{ text: string; undo: Gymnast[] } | null>(null);
    const olRef = useRef<HTMLOListElement>(null);
    const listRef = useRef<Gymnast[]>([]);
    const savedRef = useRef<Gymnast[]>([]);
    const storedRef = useRef<Set<number>>(new Set());
    const savingRef = useRef<Promise<void> | null>(null);
    const [adding, setAdding] = useState(false);
    const [clearing, setClearing] = useState(false);
    const otherLists = useOtherLists(memberId);
    const [openingCopy, setOpeningCopy] = useState(false);
    const [copyFrom, setCopyFrom] = useState<OtherList[] | null>(null);
    const [pasting, setPasting] = useState(false);
    const [pasteText, setPasteText] = useState('');
    /** The names last added, until they're saved. */
    const unsavedPasteRef = useRef('');
    const sectionRef = useRef<HTMLElement>(null);
    const focusRef = useRef<string | null>(null);

    useLoad(async (run) => {
        // Let a change that's still saving finish, or it would come back as it was before.
        await savingRef.current;
        const before = listRef.current;
        let rows: Gymnast[];
        try {
            const saved = await lists.load();
            // Changed while this loaded: the list on screen is the newer one.
            if (run.stale || listRef.current !== before) return;
            rows = saved.filter((g) => inPool(g, poolLimit));
            setOutside(saved.length - rows.length);
        } catch (e) {
            if (run.refresh) throw e;
            if (!run.stale) setLoadFailed(true);
            return;
        }
        listRef.current = rows;
        savedRef.current = rows;
        storedRef.current = new Set(rows.map((g) => g.id));
        setList(rows);
        setLoadFailed(false);
        if (run.refresh) setNote(null);
    }, [memberId, JSON.stringify(poolLimit)]);

    // One save at a time, always of the newest list, so quick changes can't land out of order.
    async function saveOrder() {
        setStatus('saving');
        while (savedRef.current !== listRef.current) {
            const next = listRef.current;
            try {
                await lists.save(next, storedRef.current);
            } catch {
                listRef.current = savedRef.current;
                setList(savedRef.current);
                setStatus('idle');
                setNote(null);
                toast("Your last change didn't save. Check your connection and try again.", 'warning');
                if (unsavedPasteRef.current) {
                    setPasteText(unsavedPasteRef.current);
                    setPasting(true);
                }
                return;
            }
            savedRef.current = next;
        }
        unsavedPasteRef.current = '';
        setStatus('saved');
    }

    function moveTo(from: number, to: number) {
        const cur = listRef.current;
        if (from === to || from < 0 || to < 0 || from >= cur.length || to >= cur.length) return;
        const next = [...cur];
        const [g] = next.splice(from, 1);
        next.splice(to, 0, g);
        apply(next, { text: `Moved ${fullName(g)} to ${to + 1}`, undo: cur });
    }

    function apply(next: Gymnast[], n: { text: string; undo: Gymnast[] } | null) {
        setNote(n);
        listRef.current = next;
        setList(next);
        savingRef.current ??= saveOrder().finally(() => {
            savingRef.current = null;
        });
    }

    const hasList = Boolean(list && list.length > 0);
    const goal = useListGoal(autodraft, poolLimit, list?.length ?? 0);
    const view = useListView(list);
    const rowActions = useRowActions({
        count: () => listRef.current.length,
        move: (from, to, focus) => {
            if (to < 0 || to >= listRef.current.length) return;
            focusRef.current = focus ?? null;
            moveTo(from, to);
        },
        step: (at, by, focus) => {
            const places = view.places(at, at + by);
            // An arrow key can't push a row past the ones on screen.
            if (!places || at + by >= shown.length) return;
            focusRef.current = focus;
            moveTo(...places);
        },
        open: setSheet,
        remove: (g) => {
            const cur = listRef.current;
            apply(cur.filter((x) => x.id !== g.id), { text: `Removed ${fullName(g)}`, undo: cur });
        }
    });
    useDragToReorder(olRef, hasList, (from, to) => {
        const places = view.places(from, to);
        if (places) moveTo(...places);
    });

    // Moving a row by keyboard drops focus; put it back.
    useLayoutEffect(() => {
        if (focusRef.current == null) return;
        olRef.current?.querySelector<HTMLElement>(focusRef.current)?.focus({ preventScroll: !focusRef.current.startsWith('[data-grip') });
        focusRef.current = null;
    }, [list]);

    async function addGymcordList() {
        setAdding(true);
        try {
            const added = await gymcordAdditions(listRef.current, poolLimit);
            const cur = listRef.current;
            if (added.length > 0) apply([...cur, ...added], { text: `Added ${added.length} from the Gymcord list`, undo: cur });
        } catch (e) {
            toast(tradeErrorMessage(e), 'warning');
        } finally {
            setAdding(false);
        }
    }

    async function openCopy() {
        setOpeningCopy(true);
        try {
            const lists = await otherLists.load();
            if (lists.length > 0) setCopyFrom(lists);
            else toast('None of your other teams has a draft list anymore.', 'warning');
        } catch {
            toast("Your other lists didn't load. Check your connection and try again.", 'warning');
        } finally {
            setOpeningCopy(false);
        }
    }

    async function download() {
        const saved = await saveSpreadsheet(['my draft list'], [['Rank', ...GYMNAST_HEADINGS], ...listRef.current.map((g, i) => [i + 1, ...gymnastCells(g)])]);
        if (saved) toast(saved, 'success');
    }

    async function edit() {
        // The editor loads the list from the database, so let a save in progress finish first.
        await savingRef.current;
        onEdit();
    }

    const canAddGymcord = useCanAddGymcord(offerGymcordList, list, gymcordList);
    const shown = view.rows.slice(0, limit);
    const bar = (
        <div className="dls__bar" role="status">
            {note && (
                <>
                    <span>{note.text}{status === 'saving' ? '. Saving' : ''}</span>
                    <button type="button" onClick={() => apply(note.undo, null)}>
                        Undo
                    </button>
                </>
            )}
        </div>
    );
    const left = view.rows.length - shown.length;
    return (
        <section className="dls" ref={sectionRef}>
            <div className="dls__head">
                <h3 className="dls__title">
                    Your draft list
                    {hasList && <span className="dls__count">{list!.length}</span>}
                </h3>
                {hasList && (
                    <>
                        <button type="button" className="dl-link dls__clear" onClick={() => setClearing(true)}>
                            Clear list
                        </button>
                        <Button variant="secondary" onClick={() => edit()}>
                            Add {whos}
                        </Button>
                    </>
                )}
            </div>
            {statsHidden && <p className="dls__sub">{HIDDEN_NOTE[statsHidden]}</p>}
            {themed ? list && <ListRounds league={themed} list={list} /> : hasList && goal && <p className="dls__sub dls__goal">{goal}</p>}
            <OutsidePool count={outside} poolLimit={poolLimit} />
            {hasList && <OneOfEach kinds={everyTeam} live={live} />}
            {elsewhere}
            {!list ? (
                loadFailed ? <p className="dls__sub">Your list didn't load. Refresh the page to try again.</p> : <LoadingIndicator />
            ) : list.length === 0 ? (
                <div className="dls__empty">
                    {bar}
                    <p className="dls__sub">{live ? "Rank the " + whos + " you want, so they’re easy to find when it's your turn." : "Rank the " + whos + " you want. The draft gives you the highest one " + (lists.aliases ? 'that ' : 'who ') + (themed ? `fits the ${themed.themesOwn ? 'theme' : 'round'} and ` : '') + "isn’t taken yet."}{!themed && goal && ` ${goal}`}</p>
                    <OneOfEach kinds={everyTeam} live={live} />
                    <div className="dls__starts">
                        <Button onClick={() => edit()}>
                            {lists.aliases ? 'Pick aliases' : 'Pick my own'}
                        </Button>
                        {!lists.aliases && <Button variant="secondary" onClick={() => setPasting(true)}>
                            Paste a list
                        </Button>}
                        {offerGymcordList && (
                            <Button variant="secondary" disabled={adding} onClick={addGymcordList}>
                                {adding ? 'Adding' : 'Gymcord list'}
                            </Button>
                        )}
                    </div>
                    {otherLists.any && !lists.aliases && (
                        <button type="button" className="dl-link dls__copy" disabled={openingCopy} onClick={openCopy}>
                            {openingCopy ? 'Loading your lists' : 'Copy a list from another team'}
                        </button>
                    )}
                    <p className="dls__sub">{live ? 'If the site picks for you and you have no list, you’ll get' : "If you have no list, or it runs out, each turn you’ll get"} {siteChoice(poolLimit, statsHidden)}.</p>
                </div>
            ) : (
                <>
                    {bar}
                    {view.box}
                    {view.none}
                    <EventHeads gymnasts={shown.map((r) => r.g)} />
                    <ol className={`dls__list${view.loadingScores ? ' dls__list--wait' : ''}`} aria-busy={view.loadingScores} data-reorder-tip={(list.length > 1 && !view.partial) || undefined} data-no-scores={statsHidden || undefined} ref={olRef} style={rankRoom(list.length)}>
                        {shown.map(({ g, index, stats }, at) => (
                            <DraftRow key={g.id} g={g} index={index} at={at} stats={stats} canDrag actions={rowActions} />
                        ))}
                    </ol>
                    <div className="dls__foot">
                        {left > 0 && (
                            <button type="button" className="dls__more" onClick={() => setLimit((n) => n + SHOW_STEP)}>
                                Show {Math.min(SHOW_STEP, left)} more
                            </button>
                        )}
                        {left > SHOW_STEP && (
                            <button type="button" className="dls__more" onClick={() => setLimit(Infinity)}>
                                Show all {view.rows.length}
                            </button>
                        )}
                        {canAddGymcord && !view.partial && (
                            <button type="button" className="dl-link" disabled={adding} onClick={addGymcordList}>
                                {adding ? 'Adding' : 'Add the Gymcord list'}
                            </button>
                        )}
                        {otherLists.any && !lists.aliases && !view.partial && (
                            <button type="button" className="dl-link" disabled={openingCopy} onClick={openCopy}>
                                {openingCopy ? 'Loading your lists' : 'Copy from another team'}
                            </button>
                        )}
                        {!view.partial && !lists.aliases && (
                            <button type="button" className="dl-link" onClick={download}>
                                Download as a spreadsheet
                            </button>
                        )}
                    </div>
                    {view.meaning && shown.length > 0 && (
                        <p className="dls__meaning">
                            <strong>{view.meaning.label}</strong>
                            {view.meaning.means}
                        </p>
                    )}
                </>
            )}
            {foot}
            {copyFrom && (
                <CopyListDialog
                    others={copyFrom}
                    list={list ?? []}
                    poolLimit={poolLimit}
                    onClose={() => setCopyFrom(null)}
                    onCopy={(next, text) => {
                        apply(next, { text, undo: listRef.current });
                        setCopyFrom(null);
                    }}
                />
            )}
            {pasting && (
                <PasteListDialog
                    text={pasteText}
                    setText={setPasteText}
                    onList={new Set((list ?? []).map((g) => g.id))}
                    poolLimit={poolLimit}
                    onAdd={(gs, text) => {
                        unsavedPasteRef.current = pasteText;
                        apply([...listRef.current, ...gs], { text, undo: listRef.current });
                        setPasting(false);
                        // On phones the list can be below the screen. Show that it worked.
                        requestAnimationFrame(() => sectionRef.current?.scrollIntoView({ block: 'start' }));
                    }}
                    onLeave={() => setPasting(false)}
                />
            )}
            <Dialog
                open={clearing}
                onClose={() => setClearing(false)}
                title="Clear your draft list?"
                actions={
                    <>
                        <Button variant="tertiary" onClick={() => setClearing(false)}>
                            Keep my list
                        </Button>
                        <Button
                            className="btn-danger"
                            onClick={() => {
                                setClearing(false);
                                apply([], { text: 'Cleared your list', undo: listRef.current });
                            }}
                        >
                            Clear list
                        </Button>
                    </>
                }
            >
                <Text>This takes {list?.length === 1 ? `the 1 ${who}` : `all ${list?.length ?? 0} ${whos}`} off your list. {live ? 'If the site picks for you and you have no list, you’ll get' : 'With an empty list, each turn you’ll get'} {siteChoice(poolLimit, statsHidden)}.</Text>
            </Dialog>
            <GymnastSheet gymnast={sheet} season={season.season} onClose={() => setSheet(null)} />
        </section>
    );
}
