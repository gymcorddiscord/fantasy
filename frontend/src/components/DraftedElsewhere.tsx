import { useState } from 'react';
import { api, type Gymnast, type LeagueMembership } from '../lib/api';
import { fetchElsewhere, saveElsewhere } from '../lib/otherTeams';
import { useLoad } from '../lib/refresh';
import { type PasteWords, usePasteList } from './DraftListPaste';
import { Dialog } from './Dialog';
import { useToast } from './Toast';

const many = (n: number) => `${n} ${n === 1 ? 'gymnast' : 'gymnasts'}`;

const WORDS: PasteWords = {
    placeholder: 'You can paste straight from a spreadsheet',
    go: 'Hide these gymnasts',
    going: 'Hiding',
    add: (n) => `Hide ${many(n)}`,
    look: (found, unsure) => `${many(found)} matched. ${unsure === 1 ? 'Check this name' : `Check these ${unsure} names`}.`,
    already: 'hidden',
    leaveTitle: 'Leave without hiding these gymnasts?',
    leaveBody: 'The names you pasted aren’t hidden yet.',
    leave: 'Leave'
};

/** In a leftover league, before the draft: paste who you drafted on another site or in a spreadsheet, and they leave your own draft pool. */
export function DraftedElsewhere({ membership, onChanged }: { membership: LeagueMembership; onChanged: () => void }) {
    const toast = useToast();
    const [ids, setIds] = useState<number[] | null>(null);
    const [open, setOpen] = useState(false);
    const [text, setText] = useState('');

    useLoad(async (run) => {
        const saved = await fetchElsewhere(membership.leagueId, membership.userId).catch((e) => {
            if (run.refresh) throw e;
            return null;
        });
        // Without it, nothing shows: a list that isn't on screen can't be saved over.
        if (!run.stale) setIds(saved);
    }, [membership.id]);

    async function save(next: number[], done: string) {
        try {
            await saveElsewhere(membership.id, next);
        } catch (e) {
            toast((e as Error).message, 'warning');
            return false;
        }
        setIds(next);
        onChanged();
        toast(done, 'success');
        return true;
    }

    if (!ids) return null;
    return (
        <>
            <p className="dls__sub dls__elsewhere">
                {ids.length > 0 && `${ids.length} drafted elsewhere ${ids.length === 1 ? 'is' : 'are'} hidden. `}
                <button type="button" className="dl-link" onClick={() => setOpen(true)}>
                    {ids.length > 0 ? 'Edit' : 'Hide gymnasts I drafted elsewhere'}
                </button>
            </p>
            {open && <ElsewhereDialog ids={ids} text={text} setText={setText} onSave={save} onClose={() => setOpen(false)} />}
        </>
    );
}

function ElsewhereDialog({ ids, text, setText, onSave, onClose }: { ids: number[]; text: string; setText: (text: string) => void; onSave: (ids: number[], done: string) => Promise<boolean>; onClose: () => void }) {
    const [everyone, setEveryone] = useState<Gymnast[]>([]);
    const [busy, setBusy] = useState(false);
    useLoad(async (run) => {
        // Without the names, the count and "Put everyone back" still work.
        const { gymnasts } = await api.gymnasts({}).catch(() => ({ gymnasts: [] as Gymnast[] }));
        if (!run.stale) setEveryone(gymnasts);
    }, []);
    const hidden = new Set(ids);
    const listed = everyone.filter((g) => hidden.has(g.id)).sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName));

    async function change(next: number[], done: string, undoText?: string) {
        setBusy(true);
        const saved = await onSave(next, done);
        setBusy(false);
        // The names stay in the box if they couldn't be saved.
        if (!saved && undoText) setText(undoText);
        return saved;
    }
    const paste = usePasteList({
        text,
        setText,
        onList: hidden,
        // Someone's other league can have gymnasts this one can't draft. Those match too, so they don't look like mistakes.
        poolLimit: null,
        rows: ids.length > 0 ? 3 : undefined,
        onAdd: (found) => change([...ids, ...found.map((g) => g.id)], `${many(found.length)} hidden from your draft pool`, text).then((saved) => saved && onClose()),
        onLeave: onClose,
        words: WORDS
    });
    if (paste.ask) return paste.ask;
    return (
        <Dialog open onClose={paste.leave} title="Drafted elsewhere?">
            <div className="tg">
                {!paste.back && <p className="tg__intro">Paste the gymnasts you drafted on another site or in a spreadsheet to hide them from your draft pool here. Other players can’t see this list. You can change it until the draft starts.</p>}
                {paste.body}
                <div className="dl-paste__foot">
                    {paste.main}
                    {paste.back}
                </div>
                {ids.length > 0 && !paste.back && (
                    <section className="tg__hidden">
                        <div className="tg__head">
                            <h3>Hidden now ({ids.length})</h3>
                            <button type="button" className="dl-link" disabled={busy} onClick={() => change([], 'Everyone is back in your draft pool')}>
                                Put everyone back
                            </button>
                        </div>
                        <ul>
                            {listed.map((g) => (
                                <li key={g.id}>
                                    <span>
                                        {g.firstName} {g.lastName} · {g.team.shortName}
                                    </span>
                                    <button type="button" className="dl-link" disabled={busy} aria-label={`Put back ${g.firstName} ${g.lastName}`} onClick={() => change(ids.filter((id) => id !== g.id), `${g.firstName} ${g.lastName} is back in your draft pool`)}>
                                        Put back
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
            </div>
        </Dialog>
    );
}
