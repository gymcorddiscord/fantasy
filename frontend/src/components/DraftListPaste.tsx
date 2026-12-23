import { useState } from 'react';
import { Button, TextField } from 'gymcord-design-system';
import { api, Gymnast } from '../lib/api';
import { inPool, ONE_PER_SCHOOL, PoolLimit, poolWords } from '../lib/draftPool';
import { matchPaste, PastedName } from '../lib/pasteList';

const label = (g: Gymnast) => `${g.firstName} ${g.lastName} · ${g.team.shortName}`;

const DRAFT_LIST_WORDS = { placeholder: 'Your top choice first', already: 'already on your list', add: (n: number) => `Add ${n} to my list` };

/** Paste names to add them all at once, in the order pasted. Only names that need a decision are listed. */
export function DraftListPaste({
    onList,
    poolLimit,
    taken,
    onAdd,
    words = DRAFT_LIST_WORDS
}: {
    onList: ReadonlySet<number>;
    /** The league's limit on who can be drafted, if it has one. */
    poolLimit: PoolLimit;
    /** Drafted by any team, once a live draft is under way. */
    taken?: { has: (id: number) => boolean };
    onAdd: (gymnasts: Gymnast[]) => void;
    words?: typeof DRAFT_LIST_WORDS;
}) {
    const [text, setText] = useState('');
    const [names, setNames] = useState<PastedName[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);

    async function find() {
        setBusy(true);
        setFailed(false);
        try {
            const { gymnasts } = await api.gymnasts({});
            setNames(matchPaste(text, gymnasts.filter((g) => inPool(g, poolLimit))));
        } catch {
            setFailed(true);
        } finally {
            setBusy(false);
        }
    }

    if (!names) {
        return (
            <div className="dl-paste">
                {poolLimit && poolLimit !== ONE_PER_SCHOOL && <p className="tr-muted">This league’s draft pool is {poolWords(poolLimit)}, so other names won’t match.</p>}
                <TextField label="Gymnast names, one per line" value={text} onChange={setText} multiline rows={8} placeholder={words.placeholder} />
                {failed && <p className="tr-error">The gymnasts didn't load. Try again.</p>}
                <Button variant="secondary" disabled={busy || !text.trim()} onClick={find}>
                    {busy ? 'Finding' : 'Find these gymnasts'}
                </Button>
            </div>
        );
    }

    const matched = [...new Map(names.flatMap((n) => (n.gymnast ? [[n.gymnast.id, n.gymnast] as const] : []))).values()];
    const free = matched.filter((g) => !taken?.has(g.id));
    const drafted = matched.length - free.length;
    const fresh = free.filter((g) => !onList.has(g.id));
    const already = free.length - fresh.length;
    const unsure = names.map((n, i) => ({ ...n, i })).filter((n) => n.guessed || !n.gymnast);
    const choose = (i: number, gymnast: Gymnast | null) =>
        setNames(names.map((n, j) => (j === i ? { ...n, gymnast, candidates: [], guessed: false } : n)));

    return (
        <div className="dl-paste">
            <p role="status">
                Found {matched.length} of {names.length}.{already > 0 && ` ${already} ${words.already}.`}
                {drafted > 0 && ` ${drafted} already drafted.`}
            </p>
            {unsure.length > 0 && (
                <ul className="dl-paste__check">
                    {unsure.map((n) => (
                        <li key={n.i}>
                            {n.gymnast ? (
                                <>
                                    <span>
                                        "{n.pasted}" matched {label(n.gymnast)}
                                    </span>
                                    <button type="button" className="dl-link" onClick={() => choose(n.i, null)}>
                                        Leave out
                                    </button>
                                </>
                            ) : n.candidates.length > 0 ? (
                                <>
                                    <span>Which "{n.pasted}"?</span>
                                    <span className="dl-paste__choices">
                                        {n.candidates.map((g) => (
                                            <button key={g.id} type="button" onClick={() => choose(n.i, g)}>
                                                {label(g)}
                                            </button>
                                        ))}
                                    </span>
                                </>
                            ) : (
                                <span>No match for "{n.pasted}"</span>
                            )}
                        </li>
                    ))}
                </ul>
            )}
            <div className="dl-paste__foot">
                <Button variant="secondary" disabled={fresh.length === 0} onClick={() => onAdd(fresh)}>
                    {words.add(fresh.length)}
                </Button>
                <button type="button" className="dl-link" onClick={() => setNames(null)}>
                    Change the names
                </button>
            </div>
        </div>
    );
}
