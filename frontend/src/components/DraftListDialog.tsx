import { useEffect, useState } from 'react';
import { Button, Dialog, LoadingIndicator } from 'gymcord-design-system';
import { api, Gymnast, GYMNAST_SELECT, toGymnast } from '../lib/api';
import { supabase } from '../lib/supabase';
import { FreeAgentPicker, GymnastLine } from '../pages/Trades';
import { tradeErrorMessage } from '../lib/trades';

/**
 * A team's ranked wish list for autodraft. At draft time each team, in turn,
 * gets the highest gymnast on its list who's still free; if the list runs dry,
 * the best available by season average is picked for them.
 */
export function DraftListDialog({ memberId, leagueId, onClose }: { memberId: number; leagueId: number; onClose: () => void }) {
    const [list, setList] = useState<Gymnast[] | null>(null);
    const [rostered, setRostered] = useState<Map<number, number>>(new Map());
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [mobileTab, setMobileTab] = useState<'list' | 'find'>('list');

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
            return cur.some((x) => x.id === g.id) ? cur.filter((x) => x.id !== g.id) : [...cur, g];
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
                        {list.length === 0 ? (
                            <p className="tr-muted">Nobody yet. Add gymnasts in the order you want them. Anyone you don't list is picked by season average.</p>
                        ) : (
                            <ol className="ls-order">
                                {list.map((g, i) => (
                                    <li key={g.id}>
                                        <span className="ls-order__n">{i + 1}</span>
                                        <GymnastLine g={g} />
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
