import { ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, CloseIcon, Dialog, DotsSixIcon, LoadingIndicator } from 'gymcord-design-system';
import { api, Gymnast, GYMNAST_SELECT, toGymnast } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { loadDraftList, MAX_LIST, saveDraftList } from '../lib/draftList';
import { draftListGuidePending, finishDraftListGuide } from '../lib/firstRun';
import { supabase } from '../lib/supabase';
import { FreeAgentPicker, GymnastLine } from '../pages/Trades';
import { tradeErrorMessage } from '../lib/trades';
import { GYMCORD_LIST } from '../lib/gymcordList';
import { useDragToReorder } from '../lib/useDragToReorder';
import { useSeason } from '../lib/SeasonContext';
import { MOBILE_QUERY } from '../lib/useMediaQuery';
import { DraftListPaste } from './DraftListPaste';
import { GymnastSheet } from './GymnastSheet';
import { SpotlightTour, TourStep } from './SpotlightTour';
import { useToast } from './Toast';

/** How many to suggest listing: other teams want some of the same gymnasts, so go well past the roster size. */
export function suggestedListLength(rosterSize: number) {
    return Math.min(MAX_LIST, Math.max(200, rosterSize));
}

const GUIDE: TourStep[] = [
    {
        targets: ['.dl-find .tr-pick'],
        title: 'Add gymnasts',
        body: 'Tap Add to put a gymnast at the end of your list. Already have a list? Tap Paste a list.'
    },
    {
        targets: ['.dl-find .tr-fa__filters'],
        title: 'Find who you want',
        body: 'Search by name or school, or pick an event. Tap the three dots to filter by class, division or conference.'
    },
    {
        // With an empty list there's no row to point at yet.
        targets: ['.dl-rows li', '.dl-head strong', '.dl-tabs button'],
        title: 'Put them in order',
        body: 'Your top choice goes first. Drag the dots to move a gymnast, or tap their number and type a new spot.'
    }
];
const GUIDE_REORDER_STEP = 2;

const fullName = (g: Gymnast) => `${g.firstName} ${g.lastName}`;

/** A gymnast's place in the list. Tap it to type a new one. */
function RankNumber({ rank, count, name, onMove }: { rank: number; count: number; name: string; onMove: (to: number, byKeyboard: boolean) => void }) {
    const [draft, setDraft] = useState<string | null>(null);
    // After the keyboard closes the box without a move, focus goes back to the number.
    const refocusRef = useRef(false);

    function commit(byKeyboard: boolean) {
        const typed = parseInt(draft ?? '', 10);
        const to = Number.isNaN(typed) ? rank : Math.min(count, Math.max(1, typed));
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
            maxLength={3}
            autoFocus
            aria-label={`New spot for ${name}, 1 to ${count}`}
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

/**
 * A team's ranked wish list for autodraft. At draft time each team, in turn,
 * gets the highest gymnast on its list who's still free; if the list runs dry,
 * the best available by season average is picked for them.
 * Every change saves by itself.
 */
export function DraftListDialog({
    memberId,
    leagueId,
    offerGymcordList,
    onClose
}: {
    memberId: number;
    leagueId: number;
    /** Offer the community's ranking to start from. Only for autodraft leagues. */
    offerGymcordList: boolean;
    onClose: () => void;
}) {
    const { user } = useAuth();
    const [list, setList] = useState<Gymnast[] | null>(null);
    const [rostered, setRostered] = useState<Map<number, number>>(new Map());
    const [loadFailed, setLoadFailed] = useState(false);
    const [mobileTab, setMobileTab] = useState<'list' | 'find'>('list');
    const [pasting, setPasting] = useState(false);
    const [adding, setAdding] = useState(false);
    const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
    const [closing, setClosing] = useState(false);
    /** The last thing that happened, and the list to go back to if it can be undone. */
    const [note, setNote] = useState<{ text: string; undo?: Gymnast[] } | null>(null);
    const [guide, setGuide] = useState(() => Boolean(user && draftListGuidePending(user.id)));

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
                const [rows, lr] = await Promise.all([loadDraftList(memberId), api.rosterForLeague(leagueId)]);
                listRef.current = rows;
                savedRef.current = rows;
                storedRef.current = new Set(rows.map((g) => g.id));
                setRostered(new Map(lr.map((r) => [r.gymnastId, r.leagueMemberId])));
                setList(rows);
            } catch {
                setLoadFailed(true);
            }
        })();
    }, [memberId, leagueId]);

    // One save at a time, always of the newest list, so quick changes can't land out of order.
    async function saveAll(): Promise<boolean> {
        setSaveState('saving');
        while (savedRef.current !== listRef.current) {
            const next = listRef.current;
            try {
                await saveDraftList(memberId, next, storedRef.current);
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
        else if (cur.length >= MAX_LIST) setNote({ text: `Your list is full at ${MAX_LIST}` });
        else change([...cur, g], `Added ${fullName(g)} at ${cur.length + 1}`);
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
    useDragToReorder(rowsRef, hasList, (from, to) => {
        droppedAtRef.current = Date.now();
        moveTo(from, to);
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
        const { data, error } = await supabase.from('gymnasts').select(GYMNAST_SELECT).in('id', GYMCORD_LIST).eq('active', true);
        setAdding(false);
        if (error) {
            setNote({ text: tradeErrorMessage(error) });
            return;
        }
        const cur = listRef.current;
        const byId = new Map((data ?? []).map((r: any) => [r.id, toGymnast(r)]));
        const have = new Set(cur.map((g) => g.id));
        const added = GYMCORD_LIST.filter((id) => byId.has(id) && !have.has(id))
            .map((id) => byId.get(id)!)
            .slice(0, MAX_LIST - cur.length);
        if (added.length === 0) setNote({ text: 'Everyone on the Gymcord list is already on yours' });
        else change([...cur, ...added], `Added ${added.length} from the Gymcord list`);
    }

    async function close() {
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
                <span>{note.text}</span>
                {note.undo && (
                    <button type="button" onClick={() => change(note.undo!)}>
                        Undo
                    </button>
                )}
            </>
        );
    else if (list) status = <span>{saveState === 'saving' ? 'Saving' : saveState === 'saved' ? 'All changes saved' : 'Changes save automatically'}</span>;

    const selected = useMemo(() => new Set((list ?? []).map((g) => g.id)), [list]);
    const canAddGymcord = Boolean(offerGymcordList && list && list.length < MAX_LIST && GYMCORD_LIST.some((id) => !selected.has(id)));

    return (
        <Dialog
            open
            size="lg"
            onClose={close}
            title="Your draft list"
            actions={
                <>
                    <div className="dl-status" role="status">
                        {status}
                    </div>
                    {saveState === 'failed' ? <Button onClick={save}>Try again</Button> : <Button disabled={closing} onClick={close}>{closing ? 'Saving' : 'Done'}</Button>}
                </>
            }
        >
            {!list ? (
                <div className="dl-loading">{loadFailed ? <p>Your list didn't load. Close this and try again.</p> : <LoadingIndicator />}</div>
            ) : (
                <div className={`dl dl--${mobileTab}`}>
                    <div className="dl-tabs">
                        <button type="button" className={mobileTab === 'list' ? 'on' : ''} onClick={() => setMobileTab('list')}>
                            My list ({list.length})
                        </button>
                        <button type="button" className={mobileTab === 'find' ? 'on' : ''} onClick={() => setMobileTab('find')}>
                            Add gymnasts
                        </button>
                    </div>
                    <div className="dl-list">
                        <div className="dl-head">
                            <strong>My list ({list.length})</strong>
                            {hasList && canAddGymcord && (
                                <button type="button" className="dl-link" disabled={adding} onClick={addGymcordList}>
                                    {adding ? 'Adding' : 'Add the Gymcord list'}
                                </button>
                            )}
                        </div>
                        {list.length === 0 ? (
                            <>
                                <p className="dl-hint">The draft takes the highest gymnast on your list who isn't taken yet. {offerGymcordList ? 'Start with the Gymcord list, or add your own.' : 'Add gymnasts one by one, or paste a list.'}</p>
                                {offerGymcordList && <div className="dl-gcl">
                                    <div>
                                        <strong>Gymcord list</strong>
                                        <span>{GYMCORD_LIST.length} gymnasts ranked by the Gymcord community</span>
                                    </div>
                                    <Button variant="secondary" disabled={adding} onClick={addGymcordList}>
                                        {adding ? 'Adding' : 'Use this list'}
                                    </Button>
                                </div>}
                            </>
                        ) : (
                            <ol className="dl-rows" ref={rowsRef}>
                                {list.map((g, i) => (
                                    <li key={g.id}>
                                        <button
                                            type="button"
                                            className="dls__grip"
                                            data-grip={g.id}
                                            aria-label={`Move ${fullName(g)}, number ${i + 1}. Use the up and down arrow keys.`}
                                            onKeyDown={(e) => {
                                                if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                                                e.preventDefault();
                                                const to = i + (e.key === 'ArrowUp' ? -1 : 1);
                                                if (to < 0 || to >= list.length) return;
                                                focusRef.current = `[data-grip="${g.id}"]`;
                                                moveTo(i, to);
                                            }}
                                        >
                                            <DotsSixIcon size={20} />
                                        </button>
                                        <RankNumber
                                            rank={i + 1}
                                            count={list.length}
                                            name={fullName(g)}
                                            onMove={(to, byKeyboard) => {
                                                // Stay at this spot in the list, ready for the next one.
                                                if (byKeyboard) focusRef.current = `li:nth-child(${i + 1}) .dl-rank`;
                                                moveTo(i, to - 1);
                                            }}
                                        />
                                        <GymnastLine g={g} />
                                        <button type="button" className="dl-remove" aria-label={`Remove ${fullName(g)}`} onClick={() => toggle(g)}>
                                            <CloseIcon size={14} />
                                        </button>
                                    </li>
                                ))}
                            </ol>
                        )}
                    </div>
                    <div className="dl-find">
                        <div className="dl-head">
                            <strong>{pasting ? 'Paste a list' : 'Add gymnasts'}</strong>
                            <button type="button" className="dl-link" onClick={() => setPasting(!pasting)}>
                                {pasting ? 'Back to search' : 'Paste a list'}
                            </button>
                        </div>
                        {pasting ? (
                            <DraftListPaste
                                onList={selected}
                                room={MAX_LIST - list.length}
                                onAdd={(gs) => {
                                    change([...listRef.current, ...gs], `Added ${gs.length} from your pasted list`);
                                    setPasting(false);
                                    setMobileTab('list');
                                }}
                            />
                        ) : (
                            <FreeAgentPicker rostered={rostered} selected={selected} onToggle={toggle} multi addButtons />
                        )}
                    </div>
                    {guide && user && (
                        <SpotlightTour
                            steps={GUIDE}
                            canSkip
                            onStep={(i) => setMobileTab(i === GUIDE_REORDER_STEP ? 'list' : 'find')}
                            onDone={() => {
                                finishDraftListGuide(user.id);
                                setGuide(false);
                                setMobileTab('list');
                            }}
                        />
                    )}
                </div>
            )}
        </Dialog>
    );
}

const SHOW_STEP = 25;

/** The draft list on the league page before the draft runs: drag to reorder here, or open the full editor to add and remove. */
export function DraftListSummary({ memberId, rosterSize, onEdit }: { memberId: number; rosterSize: number; onEdit: () => void }) {
    const toast = useToast();
    const season = useSeason();
    const [sheet, setSheet] = useState<Gymnast | null>(null);
    const [list, setList] = useState<Gymnast[] | null>(null);
    const [limit, setLimit] = useState(() => (window.matchMedia(MOBILE_QUERY).matches ? 10 : SHOW_STEP));
    const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
    const [loadFailed, setLoadFailed] = useState(false);
    const [note, setNote] = useState<{ text: string; undo: Gymnast[] } | null>(null);
    const olRef = useRef<HTMLOListElement>(null);
    const listRef = useRef<Gymnast[]>([]);
    const savedRef = useRef<Gymnast[]>([]);
    const savingRef = useRef<Promise<void> | null>(null);
    const focusRef = useRef<string | null>(null);

    useEffect(() => {
        (async () => {
            const { data, error } = await supabase.from('draft_list_entries').select(`rank, gymnasts ( ${GYMNAST_SELECT} )`).eq('league_member_id', memberId).order('rank');
            if (error) {
                setLoadFailed(true);
                return;
            }
            const rows = (data ?? []).map((r: any) => toGymnast(r.gymnasts));
            listRef.current = rows;
            savedRef.current = rows;
            setList(rows);
        })();
    }, [memberId]);

    // One save at a time, always of the newest order, so quick moves can't land out of order.
    async function saveOrder() {
        setStatus('saving');
        while (savedRef.current !== listRef.current) {
            const next = listRef.current;
            // Updates ranks in place: the list is never empty in the database, even if the draft starts mid-save.
            const { error } = await supabase
                .from('draft_list_entries')
                .upsert(next.map((g, i) => ({ league_member_id: memberId, gymnast_id: g.id, rank: i + 1 })));
            if (error) {
                listRef.current = savedRef.current;
                setList(savedRef.current);
                setStatus('idle');
                setNote(null);
                toast("Your new order didn't save. Check your connection and try again.", 'warning');
                return;
            }
            savedRef.current = next;
        }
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
    useDragToReorder(olRef, hasList, moveTo);

    // Moving a row by keyboard drops focus; put it back.
    useLayoutEffect(() => {
        if (focusRef.current == null) return;
        olRef.current?.querySelector<HTMLElement>(focusRef.current)?.focus({ preventScroll: !focusRef.current.startsWith('[data-grip') });
        focusRef.current = null;
    }, [list]);

    async function edit() {
        // The editor loads the list from the database, so let a save in progress finish first.
        await savingRef.current;
        onEdit();
    }

    const target = suggestedListLength(rosterSize);
    const shown = (list ?? []).slice(0, limit);
    const left = (list?.length ?? 0) - shown.length;
    return (
        <section className="dls">
            <div className="dls__head">
                <h3 className="dls__title">
                    Your draft list
                    {hasList && <span className="dls__count">{list!.length}</span>}
                </h3>
                {hasList && (
                    <Button variant="secondary" onClick={edit}>
                        Add or remove
                    </Button>
                )}
            </div>
            {!list ? (
                loadFailed ? <p className="dls__sub">Your list didn't load. Refresh the page to try again.</p> : <LoadingIndicator />
            ) : list.length === 0 ? (
                <div className="dls__empty">
                    <p className="dls__sub">Rank the gymnasts you want. The draft gives you the highest one who isn't taken yet.</p>
                    <Button onClick={onEdit}>Build my draft list</Button>
                    <p className="dls__sub">No list? You'll get the best healthy gymnast left.</p>
                </div>
            ) : (
                <>
                    <div className="dls__bar" role="status">
                        {note ? (
                            <>
                                <span>{note.text}{status === 'saving' ? ". Saving" : ""}</span>
                                <button type="button" onClick={() => apply(note.undo, null)}>
                                    Undo
                                </button>
                            </>
                        ) : (
                            <span>{list.length < target ? `Top choice first. Aim for ${target} or more, since other teams want the same gymnasts.` : 'Top choice first. Drag the dots, or tap a number to type a new spot.'}</span>
                        )}
                    </div>
                    <ol className="dls__list" ref={olRef}>
                        {shown.map((g, i) => (
                            <li key={g.id}>
                                <button
                                    type="button"
                                    className="dls__grip"
                                    data-grip={g.id}
                                    aria-label={`Move ${g.firstName} ${g.lastName}, number ${i + 1}. Use the up and down arrow keys.`}
                                    onKeyDown={(e) => {
                                        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                                        e.preventDefault();
                                        const to = i + (e.key === 'ArrowUp' ? -1 : 1);
                                        if (to < 0 || to >= shown.length) return;
                                        focusRef.current = `[data-grip="${g.id}"]`;
                                        moveTo(i, to);
                                    }}
                                >
                                    <DotsSixIcon size={20} />
                                </button>
                                <RankNumber rank={i + 1} count={list.length} name={fullName(g)} onMove={(to, byKeyboard) => {
                                    // Stay at this spot in the list, ready for the next one.
                                    if (byKeyboard) focusRef.current = `li:nth-child(${i + 1}) .dl-rank`;
                                    moveTo(i, to - 1);
                                }} />
                                <GymnastLine g={g} onOpen={setSheet} />
                            </li>
                        ))}
                    </ol>
                    <div className="dls__foot">
                        {left > 0 && (
                            <button type="button" className="dls__more" onClick={() => setLimit((n) => n + SHOW_STEP)}>
                                Show {Math.min(SHOW_STEP, left)} more
                            </button>
                        )}
                    </div>
                </>
            )}
            <GymnastSheet gymnast={sheet} season={season.season} onClose={() => setSheet(null)} />
        </section>
    );
}
