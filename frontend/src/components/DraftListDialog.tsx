import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Sortable from 'sortablejs';
import { Button, Dialog, DotsSixIcon, LoadingIndicator } from 'gymcord-design-system';
import { api, Gymnast, GYMNAST_SELECT, toGymnast } from '../lib/api';
import { supabase } from '../lib/supabase';
import { FreeAgentPicker, GymnastLine } from '../pages/Trades';
import { tradeErrorMessage } from '../lib/trades';
import { GYMCORD_LIST } from '../lib/gymcordList';
import { MOBILE_QUERY } from '../lib/useMediaQuery';
import { useToast } from './Toast';

/**
 * A team's ranked wish list for autodraft. At draft time each team, in turn,
 * gets the highest gymnast on its list who's still free; if the list runs dry,
 * the best available by season average is picked for them.
 */
/** How many to suggest listing: other teams want some of the same gymnasts, so go well past the roster size. */
export function suggestedListLength(rosterSize: number) {
    return Math.min(MAX_LIST, Math.max(200, rosterSize));
}
const MAX_LIST = 300;

export function DraftListDialog({
    memberId,
    leagueId,
    rosterSize,
    onClose
}: {
    memberId: number;
    leagueId: number;
    rosterSize: number;
    onClose: () => void;
}) {
    const [list, setList] = useState<Gymnast[] | null>(null);
    const [rostered, setRostered] = useState<Map<number, number>>(new Map());
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [mobileTab, setMobileTab] = useState<'list' | 'find'>('list');
    const [adding, setAdding] = useState(false);
    const [note, setNote] = useState<string | null>(null);

    async function addGymcordList() {
        if (!list) return;
        setAdding(true);
        setError(null);
        const { data, error: err } = await supabase.from('gymnasts').select(GYMNAST_SELECT).in('id', GYMCORD_LIST).eq('active', true);
        setAdding(false);
        if (err) {
            setError(tradeErrorMessage(err));
            return;
        }
        const byId = new Map((data ?? []).map((r: any) => [r.id, toGymnast(r)]));
        const have = new Set(list.map((g) => g.id));
        const toAdd = GYMCORD_LIST.filter((id) => byId.has(id) && !have.has(id)).map((id) => byId.get(id)!);
        const room = MAX_LIST - list.length;
        const added = toAdd.slice(0, Math.max(0, room));
        setList([...list, ...added]);
        setMobileTab('list');
        setNote(
            added.length === 0
                ? 'Everyone on the Gymcord list is already on yours.'
                : `Added ${added.length} from the Gymcord list${list.length > 0 ? ' after your picks' : ''}${added.length < toAdd.length ? `. Your list is full at ${MAX_LIST}` : ''}. Tap Save list to keep them.`
        );
    }

    useEffect(() => {
        (async () => {
            const [{ data }, lr] = await Promise.all([
                supabase.from('draft_list_entries').select(`rank, gymnasts ( ${GYMNAST_SELECT} )`).eq('league_member_id', memberId).order('rank'),
                api.rosterForLeague(leagueId)
            ]);
            setList((data ?? []).map((r: any) => toGymnast(r.gymnasts)));
            setRostered(new Map(lr.map((r) => [r.gymnastId, r.leagueMemberId])));
        })();
    }, [memberId, leagueId]);

    function toggle(g: Gymnast) {
        setList((cur) => {
            if (!cur) return cur;
            if (cur.some((x) => x.id === g.id)) return cur.filter((x) => x.id !== g.id);
            return cur.length >= MAX_LIST ? cur : [...cur, g];
        });
    }
    function move(i: number, dir: -1 | 1) {
        setList((cur) => {
            if (!cur) return cur;
            const j = i + dir;
            if (j < 0 || j >= cur.length) return cur;
            const n = [...cur];
            [n[i], n[j]] = [n[j], n[i]];
            return n;
        });
    }

    function toTop(i: number) {
        setList((cur) => {
            if (!cur || i <= 0) return cur;
            const n = [...cur];
            const [g] = n.splice(i, 1);
            return [g, ...n];
        });
    }

    async function save() {
        if (!list) return;
        setBusy(true);
        setError(null);
        try {
            const del = await supabase.from('draft_list_entries').delete().eq('league_member_id', memberId);
            if (del.error) throw del.error;
            if (list.length > 0) {
                const ins = await supabase
                    .from('draft_list_entries')
                    .insert(list.map((g, i) => ({ league_member_id: memberId, gymnast_id: g.id, rank: i + 1 })));
                if (ins.error) throw ins.error;
            }
            onClose();
        } catch (e) {
            setError(tradeErrorMessage(e));
            setBusy(false);
        }
    }

    const selected = new Set((list ?? []).map((g) => g.id));

    return (
        <Dialog
            open
            size="lg"
            onClose={onClose}
            title="Your draft list"
            actions={
                <>
                    <Button variant="tertiary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button disabled={busy || !list} onClick={save}>
                        {busy ? 'Saving' : 'Save list'}
                    </Button>
                </>
            }
        >
            {!list ? (
                <div className="tr-fa__loading">
                    <LoadingIndicator />
                </div>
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
                        <p className="dl-hint">The draft takes the highest gymnast on your list who isn't taken yet. List 200+ so you don't run out.</p>
                        <div className="dl-gcl">
                            <div>
                                <strong>Gymcord list</strong>
                                <span>{GYMCORD_LIST.length} gymnasts ranked by the Gymcord community</span>
                            </div>
                            <Button variant="secondary" disabled={adding || list.length >= MAX_LIST} onClick={addGymcordList}>
                                {adding ? 'Adding' : list.length === 0 ? 'Use this list' : 'Add to mine'}
                            </Button>
                        </div>
                        {note && <p className="dl-note" role="status">{note}</p>}
                        <p className={`dl-count${list.length >= suggestedListLength(rosterSize) ? ' dl-count--ok' : ''}`}>
                            {list.length === 0 ? '' : list.length < suggestedListLength(rosterSize) ? `${list.length} on your list. Add ${suggestedListLength(rosterSize) - list.length} more to reach ${suggestedListLength(rosterSize)}.` : `${list.length} on your list`}
                        </p>
                        {list.length === 0 ? (
                            <p className="tr-muted">Your list is empty. Start with the Gymcord list, or add gymnasts one by one.</p>
                        ) : (
                            <ol className="ls-order">
                                {list.map((g, i) => (
                                    <li key={g.id}>
                                        <span className="ls-order__n">{i + 1}</span>
                                        <GymnastLine g={g} />
                                        <button type="button" aria-label="Move to top" title="Move to top" disabled={i === 0} onClick={() => toTop(i)}>
                                            ⤒
                                        </button>
                                        <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                                            ↑
                                        </button>
                                        <button type="button" aria-label="Move down" disabled={i === list.length - 1} onClick={() => move(i, 1)}>
                                            ↓
                                        </button>
                                        <button type="button" aria-label="Remove" onClick={() => toggle(g)}>
                                            ×
                                        </button>
                                    </li>
                                ))}
                            </ol>
                        )}
                    </div>
                    <div className="dl-find">
                        <FreeAgentPicker rostered={rostered} selected={selected} onToggle={toggle} multi />
                    </div>
                    {error && <p className="tr-error">{error}</p>}
                </div>
            )}
        </Dialog>
    );
}

const SHOW_STEP = 25;

/** The draft list on the league page before the draft runs: drag to reorder here, or open the full editor to add and remove. */
export function DraftListSummary({ memberId, rosterSize, onEdit }: { memberId: number; rosterSize: number; onEdit: () => void }) {
    const toast = useToast();
    const [list, setList] = useState<Gymnast[] | null>(null);
    const [limit, setLimit] = useState(() => (window.matchMedia(MOBILE_QUERY).matches ? 10 : SHOW_STEP));
    const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
    const olRef = useRef<HTMLOListElement>(null);
    const listRef = useRef<Gymnast[]>([]);
    const savedRef = useRef<Gymnast[]>([]);
    const savingRef = useRef<Promise<void> | null>(null);
    const focusRef = useRef<number | null>(null);

    useEffect(() => {
        (async () => {
            const { data } = await supabase.from('draft_list_entries').select(`rank, gymnasts ( ${GYMNAST_SELECT} )`).eq('league_member_id', memberId).order('rank');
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
        listRef.current = next;
        setList(next);
        savingRef.current ??= saveOrder().finally(() => {
            savingRef.current = null;
        });
    }
    const moveToRef = useRef(moveTo);
    moveToRef.current = moveTo;

    const hasList = Boolean(list && list.length > 0);
    useEffect(() => {
        const ol = olRef.current;
        if (!ol) return;
        const sortable = Sortable.create(ol, {
            handle: '.dls__grip',
            draggable: 'li',
            animation: 150,
            forceFallback: true,
            ghostClass: 'dls__row--ghost',
            fallbackClass: 'dls__row--drag',
            // On touch, a short hold picks a row up. A swipe that starts on the grabber still scrolls the page.
            delay: 150,
            delayOnTouchOnly: true,
            touchStartThreshold: 5,
            // Start scrolling a little before the finger reaches the header or the bottom of the screen.
            scrollSensitivity: 80,
            scrollSpeed: 14,
            onEnd: ({ item, from, oldIndex, newIndex }) => {
                if (oldIndex == null || newIndex == null || oldIndex === newIndex) return;
                // Put the row back where React left it, then let React move it.
                item.remove();
                from.insertBefore(item, from.children[oldIndex] ?? null);
                moveToRef.current(oldIndex, newIndex);
            }
        });
        return () => sortable.destroy();
    }, [hasList]);

    // Moving a row with the arrow keys can drop focus; put it back on the same gymnast.
    useLayoutEffect(() => {
        if (focusRef.current == null) return;
        olRef.current?.querySelector<HTMLElement>(`[data-grip="${focusRef.current}"]`)?.focus();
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
                <div>
                    <h3 className="dls__title">Your draft list</h3>
                    <p className="dls__sub">The draft takes the highest gymnast on your list who isn't taken yet. We recommend listing 200+.</p>
                </div>
                <span className={`dl-count${list && list.length >= target ? ' dl-count--ok' : ''}`}>
                    {list && list.length > 0 ? `${list.length} listed` : ''}
                </span>
            </div>
            {!list ? (
                <LoadingIndicator />
            ) : list.length === 0 ? (
                <div className="dls__empty">
                    <p className="tr-muted">Your list is empty. Without one, you'll get the best healthy gymnast left each time it's your pick.</p>
                    <Button onClick={onEdit}>Build my draft list</Button>
                </div>
            ) : (
                <>
                    <div className="dls__bar">
                        <span>Drag the dots to reorder.</span>
                        <span role="status">{status === 'saving' ? 'Saving' : status === 'saved' ? 'Order saved' : ''}</span>
                    </div>
                    <ol className="dls__list" ref={olRef}>
                        {shown.map((g, i) => (
                            <li key={g.id}>
                                <span className="dls__n">{i + 1}</span>
                                <GymnastLine g={g} />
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
                                        focusRef.current = g.id;
                                        moveTo(i, to);
                                    }}
                                >
                                    <DotsSixIcon size={20} />
                                </button>
                            </li>
                        ))}
                    </ol>
                    <div className="dls__foot">
                        {left > 0 && (
                            <button type="button" className="dls__more" onClick={() => setLimit((n) => n + SHOW_STEP)}>
                                Show {Math.min(SHOW_STEP, left)} more
                            </button>
                        )}
                        <button type="button" className="dls__more" onClick={edit}>
                            Add or remove gymnasts
                        </button>
                    </div>
                </>
            )}
        </section>
    );
}
