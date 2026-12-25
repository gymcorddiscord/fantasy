import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, TextField } from 'gymcord-design-system';
import type { Gymnast } from '../lib/api';
import { partsOf, PoolLimit, schoolName, tooManyToName, useDraftPool } from '../lib/draftPool';
import { normalize } from '../lib/search';
import { MOBILE_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import { Dialog } from './Dialog';
import { PasteWords, usePasteList } from './DraftListPaste';
import { FullScreen, PickPage, useCloseMenu } from './PickPage';

const WORDS: PasteWords = {
    placeholder: 'Or paste from a spreadsheet',
    go: 'Use these gymnasts',
    add: (n) => `Use ${n} ${n === 1 ? 'gymnast' : 'gymnasts'}`,
    already: 'on the list',
    leaveTitle: 'Leave without using these gymnasts?',
    leaveBody: 'The names you pasted aren’t on the list yet.',
    leave: 'Leave',
    look: (found, unsure) => `${found} ${found === 1 ? 'gymnast' : 'gymnasts'} matched. ${unsure === 1 ? 'Check this name' : `Check these ${unsure} names`}.`
};

/** What fits in the database's 5,000 characters. */
const LONGEST = 900;

const byName = (a: Gymnast, b: Gymnast) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName);
const many = (n: number) => `${n} ${n === 1 ? 'gymnast' : 'gymnasts'}`;

/** The host's own list of who can be drafted: paste names, then look through it, add more or take someone off. */
export function PoolList({ ids, everyone, says, onChange, onPending }: { ids: Set<number>; everyone: Gymnast[] | null; /** How many teams it's enough for. */ says: ReactNode; onChange: (ids: Set<number>) => void; /** Names in the box that aren't on the list yet, so saving would lose them. */ onPending: (pending: boolean) => void }) {
    const [text, setText] = useState('');
    const [adding, setAdding] = useState(ids.size === 0);
    const [looking, setLooking] = useState(false);
    const [tooMany, setTooMany] = useState(false);
    const pending = text.trim() !== '';
    useEffect(() => {
        onPending(pending);
        return () => onPending(false);
    }, [pending]);
    const paste = usePasteList({
        text,
        setText,
        onList: ids,
        poolLimit: null,
        words: WORDS,
        onAdd: (found) => {
            const next = new Set([...ids, ...found.map((g) => g.id)]);
            setTooMany(next.size > LONGEST);
            if (next.size > LONGEST) return;
            onChange(next);
            setAdding(false);
        },
        onLeave: () => setAdding(false),
        askLeave: (go) => go()
    });
    if (adding || (ids.size === 0 && !looking))
        return (
            <div className="pl__list">
                {paste.body}
                {tooMany && !pending && <p className="tr-error" role="alert">A list can have up to {LONGEST} gymnasts, so these weren’t added.</p>}
                <div className="dl-paste__foot">
                    {paste.main}
                    {paste.back}
                    {ids.size > 0 && (
                        <Button variant="tertiary" onClick={paste.leave}>
                            Cancel
                        </Button>
                    )}
                </div>
            </div>
        );
    return (
        <div className="pl__list">
            {says}
            <div className="pl__links">
                <LookThrough ids={ids} everyone={everyone} open={looking} setOpen={setLooking} onChange={onChange} />
                {!looking && (
                    <button type="button" className="dl-link" onClick={() => setAdding(true)}>
                        Paste more names
                    </button>
                )}
            </div>
        </div>
    );
}

/** Everyone on the list, ticked. Untick someone to take her off; she stays in sight until it's closed. */
function LookThrough({ ids, everyone, open, setOpen, onChange }: { ids: Set<number>; everyone: Gymnast[] | null; open: boolean; setOpen: (open: boolean) => void; onChange: (ids: Set<number>) => void }) {
    const full = useMediaQuery(MOBILE_QUERY);
    const box = useRef<HTMLDivElement>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    const [start, setStart] = useState(ids);
    function close() {
        setOpen(false);
        trigger.current?.focus();
    }
    useCloseMenu(open, box, close, { outside: !full });
    useEffect(() => {
        if (open && !full) box.current?.scrollIntoView({ block: 'nearest' });
    }, [open, full]);
    const options = (everyone ?? []).filter((g) => start.has(g.id)).sort(byName).map((g) => ({ value: String(g.id), name: `${g.firstName} ${g.lastName}`, note: g.team.shortName }));
    const page = (
        <PickPage
            title="Who can be drafted"
            groups={[{ options }]}
            on={options.filter((o) => ids.has(Number(o.value)))}
            tags={false}
            hint="Search this list"
            none="To add someone, go back and paste her name."
            toggle={(v) => {
                const next = new Set(ids);
                if (!next.delete(Number(v))) next.add(Number(v));
                onChange(next);
            }}
            clear={() => onChange(new Set())}
            back={close}
            bare={!full}
            status={
                <p className="pp__status" role="status">
                    {many(ids.size)}. Untick anyone to take her off the list.
                </p>
            }
            done={{ label: 'Done', onClick: close }}
            focusSearch={!full}
        />
    );
    return (
        <div className={open && !full ? 'pl__menu' : undefined} ref={box}>
            <button
                type="button"
                ref={trigger}
                className="dl-link"
                aria-expanded={open}
                onClick={() => {
                    setStart(ids);
                    setOpen(!open);
                }}
            >
                See or change the list
            </button>
            {open && (full ? <FullScreen name="Who can be drafted">{page}</FullScreen> : <div className="pl__opts">{page}</div>)}
        </div>
    );
}

/** For players: opens who or which schools can be drafted, when that's too much for a sentence. */
export function SeePool({ limit }: { limit: PoolLimit }) {
    const p = partsOf(limit);
    if (p.only) return <SeePoolList limit={limit} />;
    return tooManyToName(p.schools) ? <SeeSchools schools={p.schools} /> : null;
}

function SeeSchools({ schools }: { schools: string[] }) {
    const [open, setOpen] = useState(false);
    const group = (title: string, on: string[]) =>
        on.length > 0 && (
            <dl>
                <dt>{title}</dt>
                {on.map((x) => (
                    <dd key={x}>{schoolName(x)}</dd>
                ))}
            </dl>
        );
    return (
        <>
            <button type="button" className="pl__see" onClick={() => setOpen(true)}>
                See which schools
            </button>
            {open && (
                <Dialog open title="Draft pool" onClose={() => setOpen(false)}>
                    <div className="pl__who">
                        {group('Every school in', schools.filter((x) => !x.startsWith('school:')))}
                        {group('Schools', schools.filter((x) => x.startsWith('school:')))}
                    </div>
                </Dialog>
            )}
        </>
    );
}

/** Opens who's on the league's list, by school. */
function SeePoolList({ limit }: { limit: PoolLimit }) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const pool = useDraftPool(limit, open);
    const wanted = normalize(query);
    const schools = new Map<string, Gymnast[]>();
    for (const g of (pool ?? []).filter((x) => normalize(`${x.firstName} ${x.lastName} ${x.team.shortName}`).includes(wanted)).sort((a, b) => a.team.shortName.localeCompare(b.team.shortName) || byName(a, b))) schools.set(g.team.shortName, [...(schools.get(g.team.shortName) ?? []), g]);
    return (
        <>
            <button type="button" className="pl__see" onClick={() => setOpen(true)}>
                See who’s on it
            </button>
            {open && (
                <Dialog open title="Draft pool" onClose={() => setOpen(false)}>
                    {!pool ? (
                        <p>Loading</p>
                    ) : (
                        <div className="pl__who">
                            <TextField label="Search by name or school" value={query} onChange={setQuery} />
                            {schools.size === 0 && <p>Nobody on the list matches “{query.trim()}”.</p>}
                            {[...schools].map(([school, who]) => (
                                <dl key={school}>
                                    <dt>{school}</dt>
                                    {who.map((g) => (
                                        <dd key={g.id}>
                                            {g.firstName} {g.lastName}
                                        </dd>
                                    ))}
                                </dl>
                            ))}
                        </div>
                    )}
                </Dialog>
            )}
        </>
    );
}
