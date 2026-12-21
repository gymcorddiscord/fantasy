import { useEffect, useRef, useState } from 'react';
import { Button, Dialog, LoadingIndicator } from 'gymcord-design-system';
import { api, Gymnast, GYMNAST_SELECT, toGymnast } from '../lib/api';
import { supabase } from '../lib/supabase';
import { FreeAgentPicker, GymnastLine } from '../pages/Trades';
import { tradeErrorMessage } from '../lib/trades';
import { DraftListMatch, matchDraftList, readDraftListFile } from '../lib/draftListImport';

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
    const [imported, setImported] = useState<ImportResult | null>(null);
    const [importing, setImporting] = useState(false);
    const fileInput = useRef<HTMLInputElement>(null);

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

    async function importFile(file: File) {
        setImporting(true);
        setImported(null);
        setError(null);
        try {
            const rows = await readDraftListFile(file);
            const match = matchDraftList(rows, (await api.gymnasts({})).gymnasts);
            const free = match.gymnasts.filter((g) => !rostered.has(g.id));
            const result = { ...match, gymnasts: free, fileName: file.name, total: rows.length, onTeams: match.gymnasts.length - free.length };
            // With nothing on the list yet there's nothing to choose between, so load it straight in.
            const applied = free.length > 0 && list?.length === 0;
            if (applied) setList(free.slice(0, MAX_LIST));
            setImported({ ...result, applied });
            setMobileTab('list');
        } catch (e) {
            setError(tradeErrorMessage(e));
        } finally {
            setImporting(false);
        }
    }

    function applyImport(mode: 'replace' | 'append') {
        if (!imported) return;
        setList((cur) => {
            const keep = mode === 'append' ? cur ?? [] : [];
            const have = new Set(keep.map((g) => g.id));
            return [...keep, ...imported.gymnasts.filter((g) => !have.has(g.id))].slice(0, MAX_LIST);
        });
        setImported({ ...imported, applied: true });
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
                        <div className="dl-import">
                            <input
                                ref={fileInput}
                                type="file"
                                accept=".xlsx,.csv"
                                hidden
                                aria-label="Gymcord draft list file"
                                onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    e.target.value = ''; // so picking the same file again still counts as a change
                                    if (file) importFile(file);
                                }}
                            />
                            <Button variant="secondary" disabled={importing} onClick={() => fileInput.current?.click()}>
                                {importing ? 'Importing' : 'Import a Gymcord draft list'}
                            </Button>
                        </div>
                        {imported && <ImportSummary result={imported} listLength={list.length} onApply={applyImport} />}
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

interface ImportResult extends DraftListMatch {
    fileName: string;
    total: number;
    /** Found, but already on a team in this league, so left out. */
    onTeams: number;
    applied: boolean;
}

/** What an import found, plus the replace-or-add choice when there's already a list. */
function ImportSummary({ result, listLength, onApply }: { result: ImportResult; listLength: number; onApply: (mode: 'replace' | 'append') => void }) {
    const { gymnasts, loose, unmatched, onTeams, total, fileName, applied } = result;
    return (
        <div className="dl-result" role="status">
            <p>
                <strong>
                    {gymnasts.length + onTeams} of {total} gymnasts found
                </strong>{' '}
                in {fileName}.{onTeams > 0 && ` ${onTeams} already on a team here, so left out.`}
                {applied && ' Check the order, then save your list to keep it.'}
            </p>
            {!applied && gymnasts.length > 0 && (
                <>
                    <p>You already have {listLength} listed.</p>
                    <div className="dl-result__actions">
                        <Button onClick={() => onApply('replace')}>
                            Replace my list
                        </Button>
                        <Button variant="secondary" onClick={() => onApply('append')}>
                            Add to the end
                        </Button>
                    </div>
                </>
            )}
            {unmatched.length > 0 && (
                <details>
                    <summary>{unmatched.length} not found</summary>
                    <ul>
                        {unmatched.map((r, i) => (
                            <li key={i}>
                                {r.name}
                                {r.school && `, ${r.school}`}
                            </li>
                        ))}
                    </ul>
                </details>
            )}
            {loose.length > 0 && (
                <details>
                    <summary>{loose.length} matched under a different name or school</summary>
                    <ul>
                        {loose.map(({ row, gymnast: g }) => (
                            <li key={g.id}>
                                {row.name}, {row.school} → {g.firstName} {g.lastName}, {g.team.shortName}
                            </li>
                        ))}
                    </ul>
                </details>
            )}
        </div>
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
                    <p className="tr-muted">Your list is empty. If you don't make one, you'll get the best available gymnasts by season average. You can add gymnasts yourself or import a Gymcord draft list.</p>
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
