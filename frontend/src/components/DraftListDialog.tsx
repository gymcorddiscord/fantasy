import { useEffect, useState } from 'react';
import { Button, Dialog, LoadingIndicator } from 'gymcord-design-system';
import { api, Gymnast, GYMNAST_SELECT, toGymnast } from '../lib/api';
import { supabase } from '../lib/supabase';
import { GYMCORD_LIST } from '../lib/gymcordList';
import { FreeAgentPicker, GymnastLine } from '../pages/Trades';
import { tradeErrorMessage } from '../lib/trades';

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

    /** Adds the Gymcord list after whatever is already ranked, skipping repeats. Nothing is stored until Save. */
    async function addGymcordList() {
        if (!list) return;
        setAdding(true);
        setError(null);
        setNote(null);
        try {
            const { data, error: loadError } = await supabase.from('gymnasts').select(GYMNAST_SELECT).in('id', GYMCORD_LIST).eq('active', true);
            if (loadError) throw loadError;
            const byId = new Map((data ?? []).map((r: any) => [r.id as number, toGymnast(r)]));
            const have = new Set(list.map((g) => g.id));
            const toAdd = GYMCORD_LIST.flatMap((id) => {
                const g = byId.get(id);
                return g && !have.has(id) ? [g] : [];
            });
            const added = toAdd.slice(0, MAX_LIST - list.length);
            const n = added.length;
            setList([...list, ...added]);
            setMobileTab('list');
            setNote(
                n === 0
                    ? 'Everyone on the Gymcord list is already on yours.'
                    : `Added ${n} from the Gymcord list${list.length > 0 ? ' after your picks' : ''}${n < toAdd.length ? `. Your list is full at ${MAX_LIST}` : ''}. Save to keep them.`
            );
        } catch (e) {
            setError(tradeErrorMessage(e));
        } finally {
            setAdding(false);
        }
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
                        <p className="dl-hint">For an autodraft league we recommend 200+ gymnasts on your draft list.</p>
                        <div className="dl-gcl">
                            <div>
                                <strong>Gymcord list</strong>
                                <span>{GYMCORD_LIST.length} gymnasts ranked by the Gymcord community</span>
                            </div>
                            <Button variant="secondary" disabled={adding || list.length >= MAX_LIST} onClick={addGymcordList}>
                                {adding ? 'Adding' : list.length === 0 ? 'Use this list' : 'Add to mine'}
                            </Button>
                        </div>
                        {note && (
                            <p className="dl-note" role="status">
                                {note}
                            </p>
                        )}
                        <p className={`dl-count${list.length >= suggestedListLength(rosterSize) ? ' dl-count--ok' : ''}`}>
                            {list.length} listed{list.length < suggestedListLength(rosterSize) ? ` · ${suggestedListLength(rosterSize) - list.length} more suggested` : ''}
                        </p>
                        {list.length === 0 ? (
                            <p className="tr-muted">Nobody yet. Add gymnasts in the order you want them.</p>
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

/** The draft list on the league page before an autodraft runs: count, top names, and a way in to edit. */
export function DraftListSummary({ memberId, rosterSize, onEdit }: { memberId: number; rosterSize: number; onEdit: () => void }) {
    const [list, setList] = useState<Gymnast[] | null>(null);
    useEffect(() => {
        (async () => {
            const { data } = await supabase.from('draft_list_entries').select(`rank, gymnasts ( ${GYMNAST_SELECT} )`).eq('league_member_id', memberId).order('rank');
            setList((data ?? []).map((r: any) => toGymnast(r.gymnasts)));
        })();
    }, [memberId]);
    const target = suggestedListLength(rosterSize);
    const shown = (list ?? []).slice(0, 25);
    return (
        <section className="dls">
            <div className="dls__head">
                <div>
                    <h3 className="dls__title">Your draft list</h3>
                    <p className="dls__sub">For an autodraft league we recommend 200+ gymnasts on your draft list.</p>
                </div>
                <span className={`dl-count${list && list.length >= target ? ' dl-count--ok' : ''}`}>
                    {list ? `${list.length} / ${target} suggested` : ''}
                </span>
            </div>
            {!list ? (
                <LoadingIndicator />
            ) : list.length === 0 ? (
                <div className="dls__empty">
                    <p className="tr-muted">Your list is empty. If you don't make one, you'll get the best available gymnasts by season average.</p>
                    <Button onClick={onEdit}>Start my list</Button>
                </div>
            ) : (
                <>
                    <ol className="dls__list">
                        {shown.map((g, i) => (
                            <li key={g.id}>
                                <span className="dls__n">{i + 1}</span>
                                <GymnastLine g={g} />
                            </li>
                        ))}
                    </ol>
                    <button type="button" className="dls__more" onClick={onEdit}>
                        See all {list.length} and edit
                    </button>
                </>
            )}
        </section>
    );
}
