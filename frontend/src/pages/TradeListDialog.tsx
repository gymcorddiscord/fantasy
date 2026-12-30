import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, CloseIcon, InjuryIcon } from 'gymcord-design-system';
import { Dialog } from '../components/Dialog';
import { useDialogFeedback } from '../components/DialogFeedback';
import { RankNumber, rankRoom } from '../components/DraftListDialog';
import { useGymnastSheet } from '../components/GymnastSheet';
import { DragIcon } from '../components/RowIcons';
import { isAlias } from '../lib/aliases';
import { SchoolLogo } from '../components/SchoolLogo';
import type { Gymnast, LeagueMembership } from '../lib/api';
import { shortAfter, useEveryTeam } from '../lib/everyTeam';
import { schoolmate } from '../lib/draftPool';
import { injuryLabel } from '../lib/injury';
import { usePoolFor } from '../lib/otherTeams';
import { ROUNDS_TRADES, useTradeFit } from '../lib/roundThemes';
import { inOrder, LIST_LIMIT, pairKey, pairings, type Pairing } from '../lib/tradeList';
import { fileClaims, tradeErrorMessage, type WaiverClaim } from '../lib/trades';
import type { TradeSpin } from '../lib/tradeSpin';
import { useDragToReorder } from '../lib/useDragToReorder';
import { FreeAgentPicker, PickRow } from './Trades';

type Step = 1 | 2 | 3;

/** What each step says, together so the words are easy to change. */
const TITLES: Record<Step, string> = {
    1: 'Who do you want?',
    2: 'Who would you drop?',
    3: 'Prioritize your trades'
};
const HOW_IT_WORKS =
    'When waiver wire trades go through, the site prioritizes your picks from the top. More than one trade can go through, but each gymnast can only be added or dropped once. Drag the dots or change a number to reorder.';
/** The injury draft runs once, so it says more about backups. */
const HOW_INJURY_WORKS =
    'When the injury draft runs, the site starts at the top of your list, so put your favorites first and backups below. Each gymnast can only be added or dropped once. Drag the dots or change a number to reorder.';
const SPIN_HOW_IT_WORKS = 'When waivers run, the site goes through your list from the top. The first trade that works goes through, and the rest are removed. Drag the dots or change a number to reorder.';

const fullName = (g: Gymnast) => `${g.firstName} ${g.lastName}`;
const toggled = <T,>(list: T[], x: T, same: (a: T, b: T) => boolean) => (list.some((y) => same(x, y)) ? list.filter((y) => !same(x, y)) : [...list, x]);
const sameOne = (a: Gymnast | null, b: Gymnast | null) => a?.id === b?.id;

/** Pick several gymnasts to add and several to drop. The site lists every trade between them, and the player puts those in order. */
export function TradeListDialog({
    membership,
    myRoster,
    rostered,
    saved,
    injuryList,
    startWith,
    spin,
    onClose,
    onSubmitted
}: {
    membership: LeagueMembership;
    /** In drop order: fewest points for this team first. */
    myRoster: Gymnast[];
    rostered: Map<number, number>;
    /** The trades already on the list. New ones go after them. */
    saved: WaiverClaim[];
    /** For an injury draft: the only gymnasts on this team who can go. */
    injuryList?: ReadonlySet<number>;
    /** Starts out chosen to go. */
    startWith?: Gymnast | null;
    /** Where the wheel landed: only that school, or only that gymnast. */
    spin?: TradeSpin | null;
    onClose: () => void;
    onSubmitted: () => void;
}) {
    const { poolLimit, rosterSize, placeholders } = membership.league;
    const [step, setStep] = useState<Step>(spin?.gymnast ? 2 : 1);
    const [adds, setAdds] = useState<Gymnast[]>(spin?.gymnast ? [spin.gymnast] : []);
    /** The wheel chose who, so the first step is who to drop. */
    const first: Step = spin?.gymnast ? 2 : 1;
    /** Null is an open roster spot. */
    const [drops, setDrops] = useState<(Gymnast | null)[]>(startWith ? [startWith] : []);
    const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
    const [order, setOrder] = useState<string[]>([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const stats = useGymnastSheet();
    const feedback = useDialogFeedback('trade list');
    const myPool = usePoolFor(poolLimit, membership.leagueId, membership.userId);

    useEffect(() => {
        document.querySelector('.gds-dialog__body')?.scrollTo(0, 0);
    }, [step]);

    /** With one gymnast per school, who each of these has to replace. */
    const allMates = adds.flatMap((add) => {
        const mate = schoolmate(poolLimit, add, myRoster);
        return mate ? [{ add, mate }] : [];
    });
    const canGo = injuryList ? myRoster.filter((g) => injuryList.has(g.id)) : myRoster;
    const mates = allMates.filter((m) => canGo.includes(m.mate));
    /** Her teammate isn't on the injury list, so there's no way to add her. */
    const stuck = allMates.filter((m) => !canGo.includes(m.mate));
    // In theme rounds, who could take each gymnast's spot. Null is anyone.
    const fit = useTradeFit(membership.league, rostered, myPool);
    const takers = useMemo(() => {
        const drops: (Gymnast | null)[] = injuryList ? myRoster.filter((g) => injuryList.has(g.id)) : [...myRoster, ...(myRoster.length < rosterSize ? [null] : [])];
        return fit && new Map(drops.map((d) => [d?.id ?? 0, fit.takers(myRoster, d ? [d] : [])]));
    }, [fit, myRoster, rosterSize, injuryList]);
    const themeAllows = (add: Gymnast, drop: Gymnast | null) => takers?.get(drop?.id ?? 0)?.has(add.id) ?? true;
    /** Anyone who could take at least one spot. */
    const welcome = useMemo(() => (takers && [...takers.values()].every(Boolean) ? new Set([...takers.values()].flatMap((who) => [...who!])) : null), [takers]);
    // Someone nobody can replace isn't here to drop. Neither is anyone else when everyone wanted has to replace a certain teammate.
    const works = (drop: Gymnast | null) => adds.some((add) => themeAllows(add, drop) && (allMates.find((m) => m.add.id === add.id)?.mate.id ?? drop?.id) === drop?.id);
    const canDrop = canGo.filter(works);
    const hasRoom = !injuryList && myRoster.length < rosterSize && works(null);

    const openSpot = placeholders ? 'A placeholder' : 'Nobody (open spot)';

    const chosen = drops.filter((d) => (d ? canDrop.some((g) => g.id === d.id) : hasRoom));
    const { pairs, known } = pairings(adds, chosen, poolLimit, myRoster, new Set(saved.map((c) => pairKey(c.add.id, c.drop?.id ?? null))), themeAllows);
    /** Wanted, but in no trade with anyone picked to go. */
    const leftOut = takers && chosen.length > 0 ? adds.filter((add) => !chosen.some((d) => themeAllows(add, d))) : [];
    const all = inOrder(pairs, order);
    const list = all.filter((p) => !removed.has(p.key));
    const left = all.filter((p) => removed.has(p.key));
    const everyTeam = useEveryTeam(membership.league);
    /** Trades that would leave the team without one of each. An earlier trade can still fix that, so they stay on the list. */
    const short = list.flatMap((p) => {
        const gone = shortAfter(everyTeam, myRoster, [...myRoster.filter((g) => g.id !== p.drop?.id), p.add], rosterSize);
        return gone ? [{ p, gone }] : [];
    });
    const tooMany = saved.length + list.length - LIST_LIMIT;

    function toStep(next: Step) {
        // The teammate from her school is the only one she can replace, so she starts out chosen.
        if (step === 1) setDrops((cur) => [...cur, ...mates.map((m) => m.mate).filter((m, i, them) => them.findIndex((x) => x.id === m.id) === i && !cur.some((d) => sameOne(d, m)))]);
        setError(null);
        setStep(next);
    }

    async function submit() {
        setBusy(true);
        setError(null);
        try {
            const firstRank = Math.max(0, ...saved.map((c) => c.rank)) + 1;
            await fileClaims(membership.leagueId, membership.id, list.map((p) => ({ addId: p.add.id, dropId: p.drop?.id ?? null })), firstRank);
            onSubmitted();
        } catch (e) {
            setError(tradeErrorMessage(e));
            setBusy(false);
        }
    }

    const steps: [Step, string, boolean][] = [
        [1, `Add${adds.length ? ` (${adds.length})` : ''}`, true],
        [2, `Drop${chosen.length ? ` (${chosen.length})` : ''}`, adds.length > 0],
        [3, 'Prioritize', adds.length > 0 && chosen.length > 0]
    ];

    return (
        <>
            <Dialog
                open
                size="lg"
                onClose={feedback.under(stats.under(onClose))}
                title={step === 2 && spin?.gymnast ? `Who would you drop for ${fullName(spin.gymnast)}?` : step === 1 && spin ? `Who do you want from ${spin.school.shortName}?` : TITLES[step]}
                actions={
                    <>
                        {feedback.button}
                        <Button variant="tertiary" disabled={busy} onClick={step === first ? onClose : () => toStep((step - 1) as Step)}>
                            {step === first ? 'Cancel' : 'Back'}
                        </Button>
                        {step < 3 ? (
                            <Button disabled={!steps[step][2]} onClick={() => toStep((step + 1) as Step)}>
                                Next
                            </Button>
                        ) : (
                            <Button disabled={busy || list.length === 0 || tooMany > 0} onClick={submit}>
                                {busy ? 'Submitting' : 'Submit list'}
                            </Button>
                        )}
                    </>
                }
            >
                <div className="tr-steps" role="group" aria-label="Steps">
                    {steps.slice(first - 1).map(([n, label, ready], i) => (
                        <button key={n} type="button" className={step === n ? 'on' : undefined} aria-current={step === n ? 'step' : undefined} disabled={!ready || busy} onClick={() => toStep(n)}>
                            <span>{i + 1} {label}</span>
                        </button>
                    ))}
                </div>

                {/* Kept in place so a search or filter is still there when you come back. */}
                <div hidden={step !== 1}>
                    {fit && <p className="tr-fine rt-note">{ROUNDS_TRADES}</p>}
                    {injuryList && (
                        <p className="tr-rule-note">
                            {startWith
                                ? `Pick a backup or two for ${fullName(startWith)}.`
                                : saved.length > 0
                                  ? 'Pick a few backups, in case another team gets your first choice.'
                                  : `You have ${canGo.length === 1 ? '1 injured gymnast' : `${canGo.length} injured gymnasts`} to replace. Try to pick ${canGo.length * 2} or more, so you have backups if another team gets your first choice.`}
                        </p>
                    )}
                    <FreeAgentPicker multi only={welcome} school={spin?.schoolId} rostered={rostered} poolLimit={myPool} selected={new Set(adds.map((g) => g.id))} onToggle={(g) => setAdds((cur) => toggled(cur, g, sameOne))} onOpen={stats.open} />
                </div>

                {step === 2 && (
                    <>
                        {injuryList && (
                            <p className="tr-rule-note">
                                You can only drop gymnasts on the injury list. You keep her unless a trade goes through. After that, she can’t come back to your team this season.
                            </p>
                        )}
                        {stuck.length > 0 && (
                            <p className="tr-rule-note">
                                Each team can have one gymnast per school. {stuck.map((m) => `You can’t add ${fullName(m.add)}, because you have ${fullName(m.mate)} and she isn’t on the injury list.`).join(' ')}
                            </p>
                        )}
                        {mates.length > 0 && (
                            <p className="tr-rule-note">
                                Each team can have one gymnast per school. {mates.map((m) => `${fullName(m.add)} can only replace ${fullName(m.mate)}.`).join(' ')}
                            </p>
                        )}
                        {fit && (
                            <p className="tr-fine" role="status">
                                {leftOut.length > 0
                                    ? `${leftOut.map(fullName).join(', ')} ${leftOut.length === 1 ? 'doesn’t fit the round' : 'don’t fit the rounds'} of anyone you picked to drop. Pick someone else to drop too, or ${leftOut.length === 1 ? 'she' : 'they'} won’t be on your trade list.`
                                    : canDrop.length < canGo.length && 'Only showing gymnasts your picks can replace.'}
                            </p>
                        )}
                        <ul className="tr-pick-list" role="group" aria-label="Gymnasts to drop">
                            {hasRoom && (
                                <li>
                                    <button type="button" className={`tr-pick${drops.includes(null) ? ' tr-pick--on' : ''}`} aria-pressed={drops.includes(null)} onClick={() => setDrops((cur) => toggled(cur, null, sameOne))}>
                                        <span className="tr-pick__mark tr-pick__mark--box" aria-hidden="true" />
                                        <span className="tr-g__name">{placeholders ? 'A placeholder' : 'Nobody. I have an open spot'}</span>
                                    </button>
                                </li>
                            )}
                            {canDrop.map((g) => (
                                <PickRow key={g.id} g={g} on={drops.some((d) => d?.id === g.id)} mark="box" verb="Drop" drop showPts={!injuryList} spot={fit?.spot(g)} onToggle={() => setDrops((cur) => toggled(cur, g, sameOne))} onOpen={stats.open} />
                            ))}
                        </ul>
                    </>
                )}

                {step === 3 && (
                    <>
                        <p className="tr-fine tl-how">{injuryList ? HOW_INJURY_WORKS : spin ? SPIN_HOW_IT_WORKS : HOW_IT_WORKS}</p>
                        {/* In a new tab, so the list isn't lost. */}
                        <p className="tl-faq">
                            <a href={injuryList ? '#/faq?open=injury-draft' : '#/faq?open=waivers'} target="_blank" rel="noreferrer">
                                {injuryList ? 'How the injury draft works' : 'How waiver wire trades work'}
                            </a>
                        </p>
                        {saved.length > 0 && (
                            <p className="tl-note">
                                {list.length > 0 && `These go after the ${saved.length === 1 ? 'trade' : `${saved.length} trades`} already on your list. `}
                                {known > 0 && `${known === 1 ? 'One of these trades was' : `${known} of these trades were`} already on your list, so ${known === 1 ? 'it isn’t' : 'they aren’t'} shown again.`}
                            </p>
                        )}
                        {tooMany > 0 && (
                            <p className="tr-error tl-over" role="status">
                                That’s {tooMany} too many. Your list can hold up to {LIST_LIMIT} trades{saved.length > 0 && `, counting the ${saved.length} you already have`}. Remove some here, or go back and pick fewer gymnasts.
                            </p>
                        )}
                        {short.length > 0 && (
                            <p className="tr-rule-note">
                                Every team needs one of each. {short.length === 1 ? `Adding ${fullName(short[0].p.add)}${short[0].p.drop ? ` for ${fullName(short[0].p.drop)}` : ''} would leave you without ${short[0].gone}, so it’s` : `${short.length} of these trades would leave you without one, so they’re`} skipped unless an earlier trade fixes that.
                            </p>
                        )}
                        <Priorities before={saved.length} openSpot={openSpot} list={list} rest={left} onOrder={setOrder} onRemove={(key) => setRemoved((cur) => new Set(cur).add(key))} />
                        {list.length === 0 && left.length > 0 && <p className="tr-muted">You’ve removed every trade.</p>}
                        {left.length > 0 && (
                            <section className="tl-removed">
                                <h3>Trades you removed</h3>
                                <ul>
                                    {left.map((p) => (
                                        <li key={p.key}>
                                            <Swap pair={p} openSpot={openSpot} />
                                            <button
                                                type="button"
                                                className="tr-text-btn"
                                                aria-label={`Add back ${swapName(p)}`}
                                                onClick={() => {
                                                    // Back at the end of the list, not where she was.
                                                    setOrder([...list, p, ...left.filter((x) => x.key !== p.key)].map((x) => x.key));
                                                    setRemoved((cur) => new Set([...cur].filter((k) => k !== p.key)));
                                                }}
                                            >
                                                Add back
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        )}
                        {error && <p className="tr-error" role="alert">{error}</p>}
                    </>
                )}
            </Dialog>
            {stats.sheet}
            {feedback.form}
        </>
    );
}

/** "Ada Archer for Opal Archer", for screen readers. */
export const swapName = (p: Pick<Pairing, 'add' | 'drop'>) => (p.drop ? `${fullName(p.add)} for ${fullName(p.drop)}` : `${fullName(p.add)} for an open spot`);

/** The numbered list. Drag the dots, use the arrow keys on them, or type a new number. */
function Priorities({ before, openSpot, list, rest, onOrder, onRemove }: { /** Trades already on the saved list. The numbers carry on from there. */ before: number; openSpot: string; list: Pairing[]; /** Removed ones, which keep their place after these. */ rest: Pairing[]; onOrder: (keys: string[]) => void; onRemove: (key: string) => void }) {
    const listRef = useRef<HTMLOListElement>(null);
    const focusRef = useRef<string | null>(null);
    const [spoken, setSpoken] = useState('');

    function move(from: number, to: number, focus?: string) {
        if (to < 0 || to >= list.length || to === from) return;
        const next = [...list];
        const [p] = next.splice(from, 1);
        next.splice(to, 0, p);
        focusRef.current = focus ?? null;
        onOrder([...next, ...rest].map((x) => x.key));
        setSpoken(`${swapName(p)} is now number ${before + to + 1} of ${before + next.length}.`);
    }
    useDragToReorder(listRef, true, move);
    useEffect(() => {
        if (focusRef.current) listRef.current?.querySelector<HTMLElement>(focusRef.current)?.focus();
        focusRef.current = null;
    }, [list]);

    return (
        <>
            <ol className="dl-rows tl-rows" ref={listRef} style={rankRoom(before + list.length)}>
                {list.map((p, i) => (
                    <li key={p.key}>
                        <button
                            type="button"
                            className="dls__grip"
                            data-grip={p.key}
                            aria-label={`Move ${swapName(p)}, number ${before + i + 1} of ${before + list.length}. Use the up and down arrow keys.`}
                            onKeyDown={(e) => {
                                if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                                e.preventDefault();
                                move(i, i + (e.key === 'ArrowUp' ? -1 : 1), `[data-grip="${p.key}"]`);
                            }}
                        >
                            <DragIcon />
                        </button>
                        <RankNumber rank={before + i + 1} first={before + 1} count={() => before + list.length} name={swapName(p)} onMove={(to) => move(i, to - 1 - before)} />
                        <Swap pair={p} openSpot={openSpot} />
                        <button type="button" className="dl-remove" aria-label={`Remove ${swapName(p)}`} title="Remove" onClick={() => onRemove(p.key)}>
                            <CloseIcon />
                        </button>
                    </li>
                ))}
            </ol>
            <p className="sr-only" aria-live="polite">
                {spoken}
            </p>
        </>
    );
}

/** One trade: who comes in, and who goes. */
function Swap({ pair, openSpot }: { pair: Pairing; /** What to call it when nobody has to go. */ openSpot: string }) {
    return (
        <span className="tl-swap">
            {(['Add', 'Drop'] as const).map((verb) => {
                const g = verb === 'Add' ? pair.add : pair.drop;
                return (
                    <span key={verb} className="tl-line">
                        <span className="tl-verb">{verb}</span>
                        {g && isAlias(g) ? <span className="tr-g__q tr-g__q--sm" aria-hidden="true">?</span> : g ? <SchoolLogo team={g.team} size={22} /> : <span className="tl-nologo" />}
                        <span className="tl-who">
                            {g ? fullName(g) : openSpot}
                            {g?.injuryStatus && g.injuryStatus !== 'healthy' && (
                                <span className="tr-g__marks">
                                    <span className="tr-g__mark tr-g__mark--injured" title={injuryLabel(g.injuryStatus, g.injuryNote)}>
                                        <InjuryIcon size={15} />
                                    </span>
                                    <span className="sr-only">Injured</span>
                                </span>
                            )}
                        </span>
                    </span>
                );
            })}
        </span>
    );
}
