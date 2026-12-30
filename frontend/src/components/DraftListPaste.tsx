import { ReactNode, useEffect, useRef, useState } from 'react';
import { Button, TextField } from 'gymcord-design-system';
import { Dialog } from './Dialog';
import { api, Gymnast } from '../lib/api';
import { inPool, leavesOut, PoolLimit, poolWho } from '../lib/draftPool';
import { matchPaste, PastedName } from '../lib/pasteList';

const label = (g: Gymnast) => `${g.firstName} ${g.lastName} · ${g.team.shortName}`;

export interface PasteWords {
    placeholder: string;
    /** The main button, before the names are looked up. */
    go: string;
    /** The same while it works. "Adding" if left out. */
    going?: string;
    /** The main button when some names need a look first. */
    add: (n: number) => string;
    /** Where someone already is: "on your list". */
    already: string;
    /** Asked when someone leaves with names still in the box. */
    leaveTitle: string;
    leaveBody: string;
    leave: string;
    /** Said above the names that need a look, for long lists. */
    look?: (found: number, unsure: number) => string;
}

const DRAFT_LIST_WORDS: PasteWords = {
    placeholder: 'Your top choice first',
    go: 'Add to my list',
    add: (n) => `Add ${n} to my list`,
    already: 'on your list',
    leaveTitle: 'Leave without adding these gymnasts?',
    leaveBody: 'The names you pasted aren’t on your draft list yet.',
    leave: 'Leave'
};

/** Asks before pasted names are thrown away. Shown in place of the pop-up they were pasted in, so Escape goes back to it. */
export function LeavePaste({ words, onBack, onLeave, onAdd }: { words: Pick<PasteWords, 'leaveTitle' | 'leaveBody' | 'leave' | 'go'>; onBack: () => void; onLeave: () => void; onAdd: () => void }) {
    return (
        <Dialog
            open
            onClose={onBack}
            title={words.leaveTitle}
            actions={
                <>
                    <Button variant="tertiary" onClick={onLeave}>
                        {words.leave}
                    </Button>
                    <Button onClick={onAdd}>{words.go}</Button>
                </>
            }
        >
            <p className="dl-paste__ask">{words.leaveBody}</p>
        </Dialog>
    );
}

/** The box to paste in, with the cursor already there. */
export function PasteBox({ text, onChange, placeholder, rows = 8 }: { text: string; onChange: (text: string) => void; placeholder: string; rows?: number }) {
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => ref.current?.querySelector('textarea')?.focus(), []);
    return (
        <div ref={ref} className="dl-paste__box">
            <TextField label="Gymnast names, one per line" value={text} onChange={onChange} multiline rows={rows} placeholder={placeholder} />
        </div>
    );
}

interface PasteOptions {
    /** What's in the box. Whoever holds it decides how long it's kept. */
    text: string;
    setText: (text: string) => void;
    onList: ReadonlySet<number>;
    /** The league's limit on who can be drafted, if it has one. */
    poolLimit: PoolLimit;
    /** Drafted by any team, once a live draft is under way. */
    taken?: { has: (id: number) => boolean };
    /** `text` says what was added and who was left out. */
    onAdd: (gymnasts: Gymnast[], text: string) => void;
    onLeave: () => void;
    /** Asks in its own way before the names are thrown away, then runs what it was given. */
    askLeave?: (go: () => void) => void;
    words?: PasteWords;
    /** A lower box, where a list below it matters more. */
    rows?: number;
}

/** Paste names to add them all at once, in the order pasted. One tap adds them, unless a name needs a decision. */
export function usePasteList(options: PasteOptions) {
    const { text, setText, poolLimit, onLeave, words = DRAFT_LIST_WORDS } = options;
    const [names, setNames] = useState<PastedName[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const [asking, setAsking] = useState(false);
    // The list, and who's drafted, can change while the gymnasts load.
    const latest = useRef(options);
    latest.current = options;
    const open = useRef(true);
    useEffect(() => {
        open.current = true;
        return () => {
            open.current = false;
        };
    }, []);

    function sortOut(found: PastedName[]) {
        const { onList, taken } = latest.current;
        const matched = [...new Map(found.flatMap((n) => (n.gymnast ? [[n.gymnast.id, n.gymnast] as const] : []))).values()];
        const free = matched.filter((g) => !taken?.has(g.id));
        const fresh = free.filter((g) => !onList.has(g.id));
        return { matched, fresh, already: free.length - fresh.length, drafted: matched.length - free.length };
    }

    function add(found: PastedName[]) {
        const { fresh, already, drafted } = sortOut(found);
        const left = [already > 0 && `${already} ${already === 1 ? 'was' : 'were'} already ${words.already}`, drafted > 0 && `${drafted} ${drafted === 1 ? 'was' : 'were'} already drafted`].filter(Boolean);
        setText('');
        setNames(null);
        latest.current.onAdd(fresh, [`Added ${fresh.length} from your pasted list`, ...left].join(', '));
    }

    async function go() {
        setAsking(false);
        setBusy(true);
        setFailed(false);
        try {
            const { gymnasts } = await api.gymnasts({});
            // Closed in the meantime.
            if (!open.current) return;
            const found = matchPaste(text, gymnasts.filter((g) => inPool(g, poolLimit)));
            if (found.every((n) => n.gymnast && !n.guessed) && sortOut(found).fresh.length > 0) add(found);
            else setNames(found);
        } catch {
            setFailed(true);
        } finally {
            setBusy(false);
        }
    }

    function throwAway() {
        setAsking(false);
        setNames(null);
        setText('');
        onLeave();
    }
    const leave = () => {
        if (!text.trim()) onLeave();
        else if (options.askLeave) options.askLeave(throwAway);
        else setAsking(true);
    };
    const ask = asking && (
        <LeavePaste
            words={words}
            onBack={() => setAsking(false)}
            onLeave={throwAway}
            onAdd={() => (names && sortOut(names).fresh.length > 0 ? (setAsking(false), add(names)) : go())}
        />
    );

    let body: ReactNode;
    let main: ReactNode;
    let back: ReactNode = null;
    if (!names) {
        body = (
            <>
                {leavesOut(poolLimit) && <p>This league’s draft pool is {poolWho(poolLimit)}, so other names won’t match.</p>}
                <PasteBox text={text} onChange={setText} placeholder={words.placeholder} rows={options.rows} />
                {failed && <p className="tr-error" role="alert">The gymnasts didn’t load. Try again.</p>}
            </>
        );
        main = (
            <Button disabled={busy || !text.trim()} onClick={go}>
                {busy ? words.going ?? 'Adding' : words.go}
            </Button>
        );
    } else {
        const { matched, fresh, already, drafted } = sortOut(names);
        const unsure = names.map((n, i) => ({ ...n, i })).filter((n) => n.guessed || !n.gymnast).sort((a, b) => Number(!a.gymnast && a.candidates.length === 0) - Number(!b.gymnast && b.candidates.length === 0));
        const are = (n: number) => `${n} ${n === 1 ? 'is' : 'are'} already`;
        const summary =
            [already > 0 && `${are(already)} ${words.already}.`, drafted > 0 && `${are(drafted)} drafted.`].filter(Boolean).join(' ') ||
            (names.length === 0 ? 'There are no names in what you pasted.' : unsure.length > 0 ? words.look?.(matched.length, unsure.length) ?? 'Some names need a look.' : `${matched.length} ${matched.length === 1 ? 'gymnast' : 'gymnasts'} found.`);
        const choose = (i: number, gymnast: Gymnast | null) =>
            setNames(names.map((n, j) => (j === i ? { ...n, gymnast, candidates: [], guessed: false } : n)));
        body = (
            <>
                <p role="status">
                    {summary}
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
            </>
        );
        main = (
            <Button disabled={fresh.length === 0} onClick={() => add(names)}>
                {fresh.length === 0 ? 'Nothing to add' : words.add(fresh.length)}
            </Button>
        );
        back = (
            <Button variant="tertiary" onClick={() => setNames(null)}>
                Change the names
            </Button>
        );
    }
    return { body: <div className="dl-paste">{body}</div>, main, back, leave, ask };
}

/** A pop-up that only takes a pasted draft list. */
export function PasteListDialog(options: Omit<PasteOptions, 'words'>) {
    const paste = usePasteList(options);
    if (paste.ask) return paste.ask;
    return (
        <Dialog
            open
            title="Paste a list"
            onClose={paste.leave}
            actions={
                <>
                    {paste.back}
                    {paste.main}
                </>
            }
        >
            {paste.body}
        </Dialog>
    );
}

/** The same, as part of a page. */
export function DraftListPaste(options: PasteOptions & Required<Pick<PasteOptions, 'askLeave'>>) {
    const paste = usePasteList(options);
    return (
        <div className="dl-paste">
            {paste.body}
            <div className="dl-paste__foot">
                {paste.main}
                {paste.back}
                <Button variant="tertiary" onClick={paste.leave}>
                    Cancel
                </Button>
            </div>
        </div>
    );
}
