import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, ChevronDownIcon, LoadingIndicator, SearchBar, TextField } from 'gymcord-design-system';
import { useKept } from '../lib/kept';
import { ALIAS_MAX, SPARE_GYMNASTS, aliasProblem, fetchHostAliases, readAliasNames, readAliasPairs, saveAliases, type AliasPatch, type HostAliases, type PastedAlias } from '../lib/aliases';
import { api, type Gymnast, type LeagueMembership } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { gymcordList } from '../lib/gymcordList';
import { useLoad } from '../lib/refresh';
import { normalize, rankBySearch } from '../lib/search';
import { tradeErrorMessage } from '../lib/trades';
import { Dialog } from '../components/Dialog';
import { LeavePaste, usePasteList, type PasteWords } from '../components/DraftListPaste';
import { PoolList } from '../components/PoolList';
import { SchoolLogo } from '../components/SchoolLogo';
import { useToast } from '../components/Toast';
import '../styles/league.css';
import '../styles/trades.css';
import '../styles/aliases.css';

type Row = HostAliases['aliases'][number] & { name: string };
interface Data {
    membership: LeagueMembership;
    host: HostAliases;
    everyone: Gymnast[];
}
const fullName = (g: Gymnast) => `${g.firstName} ${g.lastName}`;
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const aliasesOf = (n: number) => many(n, 'alias', 'aliases');

/** Where a league host adds aliases and says who each one is. In a league where the host plays too, the site does the matching, so it's names and a list of gymnasts. */
export function Aliases() {
    const { membershipId } = useParams<{ membershipId: string }>();
    const { user, loading: authLoading } = useAuth();
    const navigate = useNavigate();
    const toast = useToast();
    const [data, setData] = useState<Data | null>(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [q, setQ] = useKept('search', '');
    const [open, setOpen] = useState<Row | 'new' | 'paste' | 'gymnasts' | null>(null);

    useLoad(async (run) => {
        if (authLoading) return;
        if (!run.refresh) {
            setData(null);
            setFailed(false);
        }
        try {
            const [membership, { gymnasts: everyone }] = await Promise.all([api.getMembershipById(Number(membershipId)), api.gymnasts({})]);
            if (run.stale) return;
            if (!membership || membership.userId !== user?.id) return navigate('/home', { replace: true });
            if (!membership.league.aliasMode || membership.league.commissionerId !== user.id) return navigate(`/leagues/${membership.id}`, { replace: true });
            const host = await fetchHostAliases(membership.leagueId);
            if (!run.stale) setData({ membership, host, everyone });
        } catch (e) {
            if (run.refresh) throw e;
            if (!run.stale) setFailed(true);
        }
    }, [membershipId, authLoading, user?.id, attempt]);

    const byId = useMemo(() => new Map((data?.everyone ?? []).map((g) => [g.id, g])), [data?.everyone]);

    if (failed)
        return (
            <main className="page al" data-load-failed>
                <h1 className="tr-title">Aliases</h1>
                <p className="tr-error">The aliases didn’t load. Check your connection and try again.</p>
                <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
                    Try again
                </Button>
            </main>
        );
    if (!data)
        return (
            <div className="full-page-loader">
                <LoadingIndicator />
            </div>
        );

    const { membership, host, everyone } = data;
    const byHost = host.mode === 'host';
    const rows = host.aliases.filter((a): a is Row => a.name !== null);
    const free = rows.filter((a) => !a.known);
    const unmatched = byHost ? free.filter((a) => a.gymnast_id === null).length : 0;
    const used = new Map(host.aliases.flatMap((a) => (a.gymnast_id ? [[a.gymnast_id, a.name] as const] : [])));
    /** Listed gymnasts nobody has met yet, for the site to draw from. */
    const toDraw = host.gymnasts.filter((id) => !used.has(id) && byId.has(id));

    /** False if it wasn't saved. The reason shows as a message. */
    async function save(patch: AliasPatch, done?: string, undo?: AliasPatch): Promise<boolean> {
        try {
            const next = await saveAliases(membership.leagueId, patch);
            setData((cur) => cur && { ...cur, host: next });
            if (done) toast(done, 'success', undo && { label: 'Undo', onClick: () => void save(undo) });
            return true;
        } catch (e) {
            toast(tradeErrorMessage(e), 'warning');
            return false;
        }
    }

    const wanted = normalize(q);
    const says = (a: Row) => {
        const g = a.gymnast_id ? byId.get(a.gymnast_id) : undefined;
        return normalize(`${a.name} ${g ? `${fullName(g)} ${g.team.shortName}` : ''}`);
    };
    /** Nothing left for the host to do. */
    const settled = (a: Row) => a.gymnast_id !== null && byId.get(a.gymnast_id)?.injuryStatus !== 'long_term';
    const shown = rows
        .filter((a) => says(a).includes(wanted))
        .sort((a, b) => Number(a.known) - Number(b.known) || (byHost ? Number(settled(a)) - Number(settled(b)) : 0));

    return (
        <main className="page al">
            <header className="al-head">
                <h1 className="tr-title">Aliases</h1>
                <p className="tr-meta">
                    {byHost
                        ? `Only you can see this page. Players find out who an alias is when ${host.finished ? 'a trade for it goes through' : 'the draft ends'}.`
                        : `Only you can see this page. The site matches the aliases to your gymnasts at random, so you’ll find out when everyone else does.`}
                </p>
            </header>
            <CountCard host={host} aliases={host.finished ? free.length : rows.length} trades={membership.league.tradeMode !== 'none'} unmatched={unmatched}>
                {host.locked ? (
                    <p className="al-card-text">The draft is on, so aliases can’t change until it ends.</p>
                ) : (
                    <div className="al-acts">
                        <Button variant={rows.length === 0 ? 'primary' : 'secondary'} onClick={() => setOpen('paste')}>
                            Paste a list
                        </Button>
                        <Button variant="secondary" onClick={() => setOpen('new')}>
                            Add an alias
                        </Button>
                    </div>
                )}
            </CountCard>
            {!byHost && <GymnastsCard host={host} everyone={everyone} toDraw={toDraw} aliases={free.length} onSave={save} onPaste={() => setOpen('gymnasts')} />}
            {rows.length > 0 && (
                <>
                    {rows.length > 8 && <SearchBar value={q} onChange={setQ} placeholder={byHost || host.finished ? 'Search aliases or gymnasts' : 'Search aliases'} />}
                    {shown.length === 0 ? (
                        <p className="tr-muted">No alias matches.</p>
                    ) : (
                        <ul className="al-list" aria-label="Aliases">
                            {shown.map((a) => (
                                <li key={a.id}>
                                    <AliasRow a={a} g={a.gymnast_id ? byId.get(a.gymnast_id) : undefined} byHost={byHost} fixed={host.locked || a.known} onOpen={() => setOpen(a)} />
                                </li>
                            ))}
                        </ul>
                    )}
                </>
            )}
            {open === 'paste' && <PasteAliases host={host} everyone={everyone} used={used} onClose={() => setOpen(null)} onSave={save} />}
            {open === 'gymnasts' && <PasteGymnasts listed={new Set(host.gymnasts)} onClose={() => setOpen(null)} onSave={save} />}
            {(open === 'new' || (open && typeof open === 'object')) && (
                <AliasDialog key={open === 'new' ? 'new' : open.id} alias={open === 'new' ? null : open} byHost={byHost} canRemove={byHost || !host.finished} mustPick={byHost && host.finished} everyone={everyone} used={used} onClose={() => setOpen(null)} onSave={save} />
            )}
        </main>
    );
}

/** How many there are and how many the league needs. */
function CountCard({ host, aliases, trades, unmatched, children }: { host: HostAliases; aliases: number; trades: boolean; unmatched: number; children: React.ReactNode }) {
    // Without a limit of the host's own it's 50, which says nothing about this league.
    const teams = host.finished || host.max_teams >= 50 ? Math.max(2, host.teams) : host.max_teams;
    const need = teams * host.roster_size;
    const more = Math.ceil(need / 3);
    const todo = unmatched > 0 && `${aliasesOf(unmatched)} ${unmatched === 1 ? 'needs' : 'need'} a gymnast.`;
    if (host.finished)
        return (
            <section className="tr-card">
                <div className="al-count">
                    <h2>{aliasesOf(aliases)} left for trades</h2>
                </div>
                <p className="al-card-text">
                    Teams can only trade for an alias, or for a gymnast who’s already been on a team here.{aliases < more && ` About ${more} is plenty for ${many(teams, 'team')}.`} {todo}
                </p>
                {children}
            </section>
        );
    return (
        <section className="tr-card">
            <div className="al-count">
                <h2>{aliases < need ? `${aliases} of ${need} aliases` : aliasesOf(aliases)}</h2>
                <span>
                    {many(teams, 'team')}, {host.roster_size} each
                </span>
            </div>
            <div className="al-bar" aria-hidden="true">
                <i style={{ width: `${Math.min(100, (aliases / need) * 100)}%` }} />
            </div>
            {(todo || (trades && aliases < need + more)) && (
                <p className="al-card-text">
                    {todo} {trades && aliases < need + more && `Add about ${more} extra for trades. Undrafted aliases stay a secret.`}
                </p>
            )}
            {children}
        </section>
    );
}

function AliasRow({ a, g, byHost, fixed, onOpen }: { a: Row; g?: Gymnast; byHost: boolean; fixed: boolean; onOpen: () => void }) {
    const who = byHost || g;
    // Players can't see this, because injuries are public and it would tell them who it is. The host can pick someone else.
    const out = !a.known && g?.injuryStatus === 'long_term';
    const inside = (
        <>
            <span className="al-name">{a.name}</span>
            {who &&
                (g ? (
                    <span className="al-who">
                        <SchoolLogo team={g.team} size={22} />
                        <span>
                            {fullName(g)}
                            {out && <small>Out long term</small>}
                        </span>
                    </span>
                ) : (
                    <span className="al-who al-who--none">Pick a gymnast</span>
                ))}
            {fixed ? <span /> : <ChevronDownIcon size={16} style={{ transform: 'rotate(-90deg)' }} />}
        </>
    );
    const look = `al-row${who ? '' : ' al-row--only'}`;
    return fixed ? (
        <div className={look}>{inside}</div>
    ) : (
        <button type="button" className={look} onClick={onOpen}>
            {inside}
        </button>
    );
}

/** Add one, or change or remove one. Adding keeps the pop-up open for the next. */
function AliasDialog({ alias, byHost, canRemove, mustPick, everyone, used, onClose, onSave }: { alias: Row | null; byHost: boolean; canRemove: boolean; /** The draft is over, so an alias without a gymnast is no use. */ mustPick: boolean; everyone: Gymnast[]; used: ReadonlyMap<number, string | null>; onClose: () => void; onSave: (patch: AliasPatch, done?: string, undo?: AliasPatch) => Promise<boolean> }) {
    const [name, setName] = useState(alias?.name ?? '');
    const [who, setWho] = useState<Gymnast | null>(() => everyone.find((g) => g.id === alias?.gymnast_id) ?? null);
    const [q, setQ] = useState('');
    const [busy, setBusy] = useState(false);
    const form = useRef<HTMLDivElement>(null);
    const focusName = () => form.current?.querySelector('input')?.focus();
    useEffect(focusName, []);
    const found = useMemo(() => (q.trim() ? rankBySearch(everyone, q).slice(0, 20) : []), [everyone, q]);
    const clean = name.replace(/\s+/g, ' ').trim();

    async function save() {
        setBusy(true);
        const gymnast_id = byHost ? who?.id ?? null : null;
        const ok = await onSave(alias ? { change: { id: alias.id, name: clean, gymnast_id } } : { add: [{ name: clean, gymnast_id }] }, alias ? 'Saved' : `Added ${clean}`);
        setBusy(false);
        if (!ok) return;
        if (alias) return onClose();
        setName('');
        setWho(null);
        setQ('');
        focusName();
    }
    async function remove() {
        setBusy(true);
        if (await onSave({ remove: [alias!.id] }, `Removed ${alias!.name}`, { add: [{ name: alias!.name, gymnast_id: alias!.gymnast_id }] })) onClose();
        else setBusy(false);
    }

    return (
        <Dialog
            open
            title={alias ? 'Change this alias' : 'Add an alias'}
            onClose={onClose}
            actions={
                <>
                    <Button variant="tertiary" disabled={busy} onClick={onClose}>
                        {alias ? 'Cancel' : 'Done'}
                    </Button>
                    <Button disabled={busy || !clean || (!who && (mustPick || (byHost && q.trim() !== '')))} onClick={save}>
                        {busy ? 'Saving' : alias ? 'Save' : 'Add alias'}
                    </Button>
                </>
            }
        >
            <div className="al-form" ref={form}>
                <TextField label="Alias" value={name} onChange={(v: string) => setName(v.slice(0, ALIAS_MAX))} placeholder="e.g. Pikachu" />
                {byHost &&
                    (who ? (
                        <div className="al-chosen">
                            <span className="al-who">
                                <SchoolLogo team={who.team} size={26} />
                                <span>
                                    {fullName(who)}, {who.team.shortName}
                                </span>
                            </span>
                            <button type="button" className="dl-link" onClick={() => setWho(null)}>
                                Pick someone else
                            </button>
                        </div>
                    ) : (
                        <>
                            <SearchBar value={q} onChange={setQ} placeholder="Search for the gymnast" />
                            {q.trim() && found.length === 0 && <p className="tr-muted">No gymnast matches.</p>}
                            {found.length > 0 && <p className="tr-muted">Tap the gymnast.</p>}
                            {found.length > 0 && (
                                <ul className="al-found">
                                    {found.map((g) => {
                                        const taken = used.has(g.id) && g.id !== alias?.gymnast_id;
                                        return (
                                            <li key={g.id}>
                                                <button type="button" disabled={taken} onClick={() => setWho(g)}>
                                                    <SchoolLogo team={g.team} size={26} />
                                                    <span>
                                                        {fullName(g)}
                                                        <small>
                                                            {taken ? (used.get(g.id) ? `Already ${used.get(g.id)}` : 'Has already been on a team here') : g.team.shortName}
                                                            {!taken && g.injuryStatus === 'long_term' && ', out long term'}
                                                            {!taken && g.injuryStatus === 'short_term' && ', injured'}
                                                        </small>
                                                    </span>
                                                </button>
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                        </>
                    ))}
                {alias && canRemove && (
                    <button type="button" className="dl-link al-remove" disabled={busy} onClick={remove}>
                        Remove this alias
                    </button>
                )}
            </div>
        </Dialog>
    );
}

/** Many at once: "Pikachu, Kailin Chio" on each line, or only the names when the site does the matching. */
function PasteAliases({ host, everyone, used, onClose, onSave }: { host: HostAliases; everyone: Gymnast[]; used: ReadonlyMap<number, string | null>; onClose: () => void; onSave: (patch: AliasPatch, done?: string) => Promise<boolean> }) {
    const byHost = host.mode === 'host';
    const [text, setText] = useState('');
    const [lines, setLines] = useState<PastedAlias[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [asking, setAsking] = useState(false);
    const box = useRef<HTMLDivElement>(null);
    useEffect(() => box.current?.querySelector('textarea')?.focus(), []);

    const problems = lines ? aliasProblem(lines, used) : [];
    // Before the draft an alias can wait for its gymnast. After it, nobody could trade for that one.
    const ready = (lines ?? []).filter((l, i) => !problems[i].skip && (!byHost || !host.finished || (l.gymnast && !problems[i].text)));
    async function add(all: PastedAlias[], wrong: { skip: boolean; text: string | null }[]) {
        setBusy(true);
        const list = all.filter((l, i) => !wrong[i].skip && (!byHost || !host.finished || (l.gymnast && !wrong[i].text)));
        const ok = await onSave({ add: list.map((l) => ({ name: l.name, gymnast_id: wrong[all.indexOf(l)].text ? null : l.gymnast?.id ?? null })) }, `Added ${aliasesOf(list.length)}`);
        setBusy(false);
        if (ok) onClose();
    }
    function go() {
        const read = byHost ? readAliasPairs(text, everyone) : readAliasNames(text);
        const wrong = aliasProblem(read, used);
        if (read.length > 0 && read.every((l, i) => !wrong[i].text && !l.guessed && (!byHost || l.gymnast))) void add(read, wrong);
        else setLines(read);
    }
    const leave = () => (text.trim() ? setAsking(true) : onClose());
    if (asking) return <LeavePaste words={{ leaveTitle: 'Leave without adding these aliases?', leaveBody: 'What you pasted isn’t saved yet.', leave: 'Leave', go: 'Keep going' }} onBack={() => setAsking(false)} onLeave={onClose} onAdd={() => setAsking(false)} />;
    const check = (lines ?? []).map((l, i) => ({ l, i, wrong: problems[i].text })).filter(({ l, wrong }) => wrong || l.guessed || (byHost && !l.gymnast));
    const choose = (i: number, gymnast: Gymnast | null) => setLines(lines!.map((l, j) => (j === i ? { ...l, gymnast, candidates: [], guessed: false } : l)));
    return (
        <Dialog
            open
            title="Paste a list"
            onClose={leave}
            actions={
                lines ? (
                    <>
                        <Button variant="tertiary" disabled={busy} onClick={() => setLines(null)}>
                            Change the list
                        </Button>
                        <Button disabled={busy || ready.length === 0} onClick={() => add(lines, problems)}>
                            {busy ? 'Adding' : ready.length === 0 ? 'Nothing to add' : `Add ${aliasesOf(ready.length)}`}
                        </Button>
                    </>
                ) : (
                    <Button disabled={busy || !text.trim()} onClick={go}>
                        {busy ? 'Adding' : 'Add aliases'}
                    </Button>
                )
            }
        >
            <div className="dl-paste" ref={box}>
                {lines ? (
                    <>
                        <p role="status">{lines.length === 0 ? 'There are no names in what you pasted.' : `${aliasesOf(lines.length)} found. ${check.length === 1 ? 'Check this one' : `Check these ${check.length}`}.`}</p>
                        <ul className="dl-paste__check">
                            {check.map(({ l, i, wrong }) => (
                                <li key={i}>
                                    {wrong ? (
                                        <span>
                                            <strong>{l.name}</strong>: {wrong}
                                            {!problems[i].skip && (host.finished ? ' It won’t be added.' : ' You can pick someone else after you add it.')}
                                        </span>
                                    ) : l.gymnast ? (
                                        <>
                                            <span>
                                                <strong>{l.name}</strong>: “{l.pasted}” matched {fullName(l.gymnast)}, {l.gymnast.team.shortName}
                                            </span>
                                            <button type="button" className="dl-link" onClick={() => choose(i, null)}>
                                                That’s wrong
                                            </button>
                                        </>
                                    ) : l.candidates.length > 0 ? (
                                        <>
                                            <span>
                                                <strong>{l.name}</strong>: which “{l.pasted}”?
                                            </span>
                                            <span className="dl-paste__choices">
                                                {l.candidates.map((g) => (
                                                    <button key={g.id} type="button" onClick={() => choose(i, g)}>
                                                        {fullName(g)}, {g.team.shortName}
                                                    </button>
                                                ))}
                                            </span>
                                        </>
                                    ) : (
                                        <span>
                                            <strong>{l.name}</strong>: {l.pasted ? `no gymnast called “${l.pasted}”. ` : 'no gymnast yet. '}
                                            {host.finished ? 'It won’t be added.' : 'You can pick one after you add it.'}
                                        </span>
                                    )}
                                </li>
                            ))}
                        </ul>
                    </>
                ) : (
                    <>
                        <p>{byHost ? 'One on each line: the alias, a comma, then the gymnast. Two columns from a spreadsheet work too.' : 'One name on each line, or a column from a spreadsheet.'}</p>
                        <div className="dl-paste__box">
                            <TextField label={byHost ? 'Aliases and gymnasts' : 'Aliases, one per line'} value={text} onChange={setText} multiline rows={8} placeholder={byHost ? 'Pikachu, Kailin Chio\nEevee, Skye Blakely' : 'Pikachu\nEevee'} />
                        </div>
                    </>
                )}
            </div>
        </Dialog>
    );
}

/** When the site does the matching: everyone it draws from. */
function GymnastsCard({ host, everyone, toDraw, aliases, onSave, onPaste }: { host: HostAliases; everyone: Gymnast[]; toDraw: number[]; aliases: number; onSave: (patch: AliasPatch, done?: string) => Promise<boolean>; onPaste: () => void }) {
    const listed = useMemo(() => new Set(host.gymnasts), [host.gymnasts]);
    const have = host.finished ? toDraw.length : listed.size;
    const short = aliases > 0 ? Math.max(0, aliases + SPARE_GYMNASTS - have) : 0;
    const known = new Set(host.aliases.flatMap((a) => a.gymnast_id ?? []));
    /** The best of the Gymcord list who isn't on it yet. */
    async function fill() {
        const fine = new Set(everyone.filter((g) => !listed.has(g.id) && !known.has(g.id) && (!g.injuryStatus || g.injuryStatus === 'healthy')).map((g) => g.id));
        await onSave({ gymnasts: [...listed, ...gymcordList((id) => fine.has(id)).slice(0, short)] }, `Added ${many(short, 'gymnast')}`);
    }
    return (
        <section className="tr-card">
            <div className="al-count">
                <h2>{many(have, 'gymnast')} to match</h2>
                {short > 0 && <span>{many(short, 'more', 'more')} needed</span>}
            </div>
            <p className="al-card-text">Each alias gets one of these gymnasts at random. The list needs {SPARE_GYMNASTS} more gymnasts than aliases, so nobody can work out who’s left.</p>
            {!host.locked && (
                <>
                    {short > 0 && (
                        <Button variant={have === 0 ? 'primary' : 'secondary'} onClick={fill}>
                            Add {short} from the Gymcord list
                        </Button>
                    )}
                    {host.finished ? (
                        <Button variant="secondary" onClick={onPaste}>
                            Paste gymnasts
                        </Button>
                    ) : (
                        <PoolList ids={listed} everyone={everyone} says={null} onChange={(ids) => void onSave({ gymnasts: [...ids] })} onPending={() => {}} />
                    )}
                </>
            )}
        </section>
    );
}

const GYMNAST_WORDS: PasteWords = {
    placeholder: 'Or paste from a spreadsheet',
    go: 'Add gymnasts',
    add: (n) => `Add ${many(n, 'gymnast')}`,
    already: 'on the list',
    leaveTitle: 'Leave without adding these gymnasts?',
    leaveBody: 'The names you pasted aren’t on the list yet.',
    leave: 'Leave'
};

function PasteGymnasts({ listed, onClose, onSave }: { listed: ReadonlySet<number>; onClose: () => void; onSave: (patch: AliasPatch, done?: string) => Promise<boolean> }) {
    const [text, setText] = useState('');
    const paste = usePasteList({
        text,
        setText,
        onList: listed,
        poolLimit: null,
        words: GYMNAST_WORDS,
        onAdd: async (found, says) => {
            if (await onSave({ gymnasts: found.map((g) => g.id) }, says)) onClose();
        },
        onLeave: onClose
    });
    if (paste.ask) return paste.ask;
    return (
        <Dialog open title="Paste gymnasts" onClose={paste.leave} actions={<>{paste.back}{paste.main}</>}>
            {paste.body}
        </Dialog>
    );
}
