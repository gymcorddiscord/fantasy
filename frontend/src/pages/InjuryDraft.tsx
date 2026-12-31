import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button, LoadingIndicator, TextField } from 'gymcord-design-system';
import { DateTimePicker } from '../components/DateTimePicker';
import { Dialog } from '../components/Dialog';
import { MoreOptions } from '../components/MoreOptions';
import { SchoolLogo } from '../components/SchoolLogo';
import { TeamBadge } from '../components/TeamBadge';
import { useToast } from '../components/Toast';
import { api, type Gymnast, type League, type LeagueMembership } from '../lib/api';
import { injuryParts } from '../lib/injury';
import { cancelInjuryDraft, canStillRun, fetchListed, firstRunAt, needBackup, saveInjuryDraft, tooSoon, type InjuryDraft, type InjuryDraftState } from '../lib/injuryDraft';
import { matchPaste } from '../lib/pasteList';
import { formatLock, zoneName } from '../lib/season';
import type { LeagueTeam } from '../lib/standings';
import { results } from '../lib/tradeList';
import { pendingCounts, tradeErrorMessage, type WaiverClaim } from '../lib/trades';
import { ClaimResults, WaiverPanel } from './Trades';
import '../styles/league.css';
import '../styles/injury-draft.css';

const fullName = (g: Gymnast) => `${g.firstName} ${g.lastName}`;
const isHurt = (g: Gymnast) => Boolean(g.injuryStatus && g.injuryStatus !== 'healthy');
const listed = (names: string[]) => new Intl.ListFormat('en-US').format(names);
const gymnastCount = (n: number) => `${n} gymnast${n === 1 ? '' : 's'}`;

/** "Out long term · Knee" */
function injuryLine(g: Gymnast): string {
    if (!isHurt(g)) return 'Not marked injured';
    const { label, what } = injuryParts(g.injuryStatus, g.injuryNote);
    return [label, what].filter(Boolean).join(' · ');
}

function Who({ g, note = injuryLine(g) }: { g: Gymnast; note?: string }) {
    return (
        <span className="tr-g">
            <SchoolLogo team={g.team} size={26} />
            <span className="ij-who">
                {fullName(g)}
                <small>{note}</small>
            </span>
        </span>
    );
}

function TeamName({ team, you }: { team?: LeagueTeam; you?: boolean }) {
    return (
        <span className="ij-team">
            <TeamBadge color1={team?.color1 ?? null} color2={team?.color2 ?? null} size="sm" />
            <span>{team?.teamName ?? 'A team that left'}</span>
            {you && <span className="tr-you">You</span>}
        </span>
    );
}

/** Teams with someone on the list, in the league's order. */
const byTeam = <T,>(teams: LeagueTeam[], rows: T[], teamOf: (r: T) => number) => teams.flatMap((team) => {
    const theirs = rows.filter((r) => teamOf(r) === team.memberId);
    return theirs.length ? [{ team, rows: theirs }] : [];
});

// ---- Players: the tab on Trades ---------------------------------------------

export function InjuryDraftTab({
    rostered,
    membership,
    draft,
    claims,
    myRoster,
    teamById,
    now,
    onNew,
    onChanged,
    onOpen
}: {
    rostered: Map<number, number>;
    membership: LeagueMembership;
    draft: InjuryDraft;
    claims: { pending: WaiverClaim[]; recent: WaiverClaim[] };
    myRoster: Gymnast[];
    teamById: Map<number, LeagueTeam>;
    now: Date;
    /** Opens the trade list pop-up, with this gymnast already chosen to go. */
    onNew: (drop?: Gymnast) => void;
    onChanged: () => void;
    onOpen: (g: Gymnast) => void;
}) {
    const mine = useMemo(() => new Set(draft.gymnasts.flatMap((g) => (g.onList && g.memberId === membership.id ? g.id : []))), [draft, membership.id]);
    const list = <InjuryList draft={draft} teams={[...teamById.values()]} myId={membership.id} />;

    if (draft.status === 'done') {
        const recent = results(claims.recent).filter((r) => new Date(r.updatedAt).getTime() >= draft.runAt.getTime());
        const won = recent.filter((r) => r.status === 'won').length;
        return (
            <div className="tr-grid tr-grid--commish">
                <section className="tr-card">
                    <div className="tr-card__head">
                        <h2>The injury draft is done</h2>
                        <Link to={`/leagues/${membership.id}/lineups`} className={`gds-button gds-button--${won > 0 ? 'primary' : 'secondary'}`}>
                            Go to your lineup
                        </Link>
                    </div>
                    <p className="tr-muted">{won > 0 ? `${gymnastCount(won)} joined your team.` : 'Your roster stayed the same.'} Every team’s trades are in History.</p>
                </section>
                <ClaimResults title="Your trades" recent={recent} />
                {list}
            </div>
        );
    }

    const { alone, shared } = needBackup(claims.pending);
    return (
        <>
            {(alone.length > 0 || shared) && now < draft.runAt && (
                <div className="tr-rule-note ij-nudge">
                    {shared
                        ? `You have ${shared.picks} picks for ${shared.drops} injured gymnasts. If another team gets one, you keep an injured gymnast.`
                        : alone.length === 1
                          ? `You only have one pick for ${fullName(alone[0].drop)}. If another team gets ${fullName(alone[0].add)}, you keep ${alone[0].drop.firstName}.`
                          : `You only have one pick each for ${listed(alone.map((a) => fullName(a.drop)))}. If another team gets your pick, you keep your injured gymnast.`}
                    <button type="button" className="tr-linkish" onClick={() => onNew(alone.length === 1 ? alone[0].drop : undefined)}>
                        {alone.length === 1 ? 'Add a backup' : 'Add backups'}
                    </button>
                </div>
            )}
            <WaiverPanel
                rostered={rostered}
                membership={membership}
                injuryList={mine}
                claims={{ pending: claims.pending, recent: [] }}
                order={draft.order}
                teamById={teamById}
                nextRun={draft.runAt}
                now={now}
                onNew={() => onNew()}
                onChanged={onChanged}
                onOpen={onOpen}
                myRoster={myRoster}
            />
            <div className="tr-grid tr-grid--commish ij-below">{list}</div>
        </>
    );
}

/** Everyone who can be dropped, and what the league host changed about that. The whole league sees it. */
function InjuryList({ draft, teams, myId }: { draft: InjuryDraft; teams: LeagueTeam[]; myId: number }) {
    const [people, setPeople] = useState<Map<number, Gymnast>>(new Map());
    const ids = draft.gymnasts.map((g) => g.id).join();
    useEffect(() => {
        let gone = false;
        fetchListed(ids.split(',').map(Number)).then((found) => !gone && setPeople(found), () => {});
        return () => {
            gone = true;
        };
    }, [ids]);
    const count = draft.gymnasts.filter((g) => g.onList).length;
    const mine = draft.gymnasts.filter((g) => g.onList && g.memberId === myId).length;
    return (
        <details className="tr-card tr-clock">
            <summary>
                <span className="tr-clock__label">Injury list</span>
                <span className="tr-clock__when">{gymnastCount(count)}</span>
                {mine > 0 && <span className="tr-clock__meta">{mine} on your team</span>}
            </summary>
            <div className="ij-body ij-list">
                <p className="tr-fine">Teams can only drop these gymnasts. Your league host decides who’s on the list.</p>
                {byTeam(teams, draft.gymnasts.filter((g) => people.has(g.id)), (g) => g.memberId).map(({ team, rows }) => (
                    <div key={team.memberId} className="ij-group">
                        <TeamName team={team} you={team.memberId === myId} />
                        <ul>
                            {rows.map((r) => (
                                <li key={r.id} className={r.onList ? undefined : 'ij-out'}>
                                    <Who
                                        g={people.get(r.id)!}
                                        note={r.swapped ? 'Replaced' : !r.onList ? 'Marked injured, but left off by the league host' : !r.marked ? 'Added by the league host' : undefined}
                                    />
                                </li>
                            ))}
                        </ul>
                    </div>
                ))}
            </div>
        </details>
    );
}

// ---- The league host ---------------------------------------------------------

export function InjuryDraftCard({ league, teams, state, now, onChanged }: { league: League; teams: LeagueTeam[]; state: InjuryDraftState; now: Date; onChanged: () => void }) {
    const toast = useToast();
    const [setup, setSetup] = useState(false);
    const [asking, setAsking] = useState(false);
    const [busy, setBusy] = useState(false);
    const [waiting, setWaiting] = useState<number | null>(null);
    const draft = state.draft?.status === 'cancelled' ? null : state.draft;
    const open = draft?.status === 'open';
    useEffect(() => {
        if (open) pendingCounts(league.id).then((c) => setWaiting(Object.values(c).reduce((a, b) => a + b, 0)), () => {});
        // A refresh brings a new `state`.
    }, [league.id, open, state]);

    if (!state.on || (!draft && !canStillRun(state.latest, now))) return null;

    async function cancel() {
        setBusy(true);
        try {
            await cancelInjuryDraft(league.id);
            toast('Injury draft canceled', 'success');
            setAsking(false);
            onChanged();
        } catch (e) {
            toast(tradeErrorMessage(e), 'warning');
        } finally {
            setBusy(false);
        }
    }

    const running = open && now >= draft.runAt;
    return (
        <section className="tr-card">
            <div className="tr-card__head">
                <h2>Preseason injury draft</h2>
                {!draft ? (
                    <Button onClick={() => setSetup(true)}>Set up</Button>
                ) : (
                    open &&
                    !running && (
                        <div className="ij-actions">
                            <Button variant="tertiary" onClick={() => setAsking(true)}>
                                Cancel it
                            </Button>
                            <Button variant="secondary" onClick={() => setSetup(true)}>
                                Edit
                            </Button>
                        </div>
                    )
                )}
            </div>
            <p className="tr-muted">
                {!draft ? (
                    <>Let teams replace injured gymnasts from the draft pool before Week&nbsp;1 locks.</>
                ) : running ? (
                    'It’s running now. This takes a few minutes.'
                ) : open ? (
                    <>
                        It runs <span className="pre-nowrap">{formatLock(draft.runAt)}.</span> {gymnastCount(draft.gymnasts.filter((g) => g.onList).length)} can be dropped
                        {waiting === null ? '.' : waiting === 0 ? '. No trades yet.' : `, and ${waiting === 1 ? '1 trade is' : `${waiting} trades are`} waiting.`}
                    </>
                ) : (
                    `It’s done. ${gymnastCount(draft.gymnasts.filter((g) => g.swapped).length)} ${draft.gymnasts.filter((g) => g.swapped).length === 1 ? 'was' : 'were'} replaced. Every trade is in History.`
                )}
            </p>

            {setup && (
                <SetupDialog
                    league={league}
                    teams={teams}
                    latest={state.latest}
                    draft={draft}
                    now={now}
                    onClose={() => setSetup(false)}
                    onSaved={() => {
                        setSetup(false);
                        toast(draft ? 'Injury draft changed' : 'The injury draft is open', 'success');
                        onChanged();
                    }}
                />
            )}
            <Dialog
                open={asking}
                onClose={() => !busy && setAsking(false)}
                title="Cancel the injury draft?"
                actions={
                    <>
                        <Button variant="tertiary" disabled={busy} onClick={() => setAsking(false)}>
                            Keep it
                        </Button>
                        <Button disabled={busy} onClick={cancel}>
                            {busy ? 'Canceling' : 'Cancel injury draft'}
                        </Button>
                    </>
                }
            >
                <p>{waiting ? `The ${waiting === 1 ? '1 trade' : `${waiting} trades`} teams have lined up will be thrown out, and nobody is replaced.` : 'Nobody is replaced.'} You can set it up again until Week 1 locks.</p>
            </Dialog>
        </section>
    );
}

/** Who can be dropped, in any mix. Injuries with no known length are saved as short term. */
type Kind = 'short_term' | 'long_term' | 'names';

function SetupDialog({ league, teams, latest, draft, now, onClose, onSaved }: { league: League; teams: LeagueTeam[]; latest: Date; /** The one that's open, to change it. */ draft: InjuryDraft | null; now: Date; onClose: () => void; onSaved: () => void }) {
    const [step, setStep] = useState<1 | 2>(1);
    const [rosters, setRosters] = useState<Map<number, Gymnast[]> | null>(null);
    /** What the host changed. Until then, it follows the list that's open. */
    const [kinds, setKinds] = useState<Partial<Record<Kind, boolean>>>({});
    const [text, setText] = useState<string | null>(null);
    const [changed, setChanged] = useState<ReadonlyMap<number, boolean>>(new Map());
    const [runAt, setRunAt] = useState(() => draft?.runAt ?? firstRunAt(latest, now));
    const [order, setOrder] = useState<number[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let gone = false;
        api.rostersInLeague(league.id).then(
            (r) => !gone && setRosters(r),
            () => !gone && setError("Rosters didn't load. Check your connection and try again.")
        );
        return () => {
            gone = true;
        };
    }, [league.id]);
    useEffect(() => {
        document.querySelector('.gds-dialog__body')?.scrollTo(0, 0);
    }, [step]);

    const everyone = useMemo(() => [...(rosters ?? [])].flatMap(([memberId, gs]) => gs.map((g) => ({ g, memberId }))), [rosters]);
    const before = useMemo(() => new Map(draft?.gymnasts.map((g) => [g.id, g.onList])), [draft]);
    const hurt = (kind: Kind) => everyone.filter((x) => x.g.injuryStatus === kind);
    // On the open list without a mark now: the host added her, or she's healthy again.
    const added = everyone.filter((x) => before.get(x.g.id) && !isHurt(x.g)).map((x) => fullName(x.g));
    const names = text ?? added.join('\n');
    const typed = useDeferredValue(names);
    const pasted = useMemo(() => matchPaste(typed, everyone.map((x) => x.g)), [typed, everyone]);
    const uses = (kind: Kind) => {
        if (kind === 'names') return kinds.names ?? added.length > 0;
        const then = hurt(kind).filter((x) => before.has(x.g.id));
        return kinds[kind] ?? (then.length === 0 || then.some((x) => before.get(x.g.id)));
    };

    /** Who's shown, and whether she starts out checked. */
    const shown = new Map<number, boolean>();
    for (const kind of ['short_term', 'long_term'] as const) {
        if (!uses(kind)) continue;
        // A kind that was left off whole starts with everyone checked.
        const wasOn = hurt(kind).some((x) => before.get(x.g.id));
        for (const { g } of hurt(kind)) shown.set(g.id, wasOn ? (before.get(g.id) ?? true) : true);
    }
    const lines = uses('names') ? pasted : [];
    for (const p of lines) {
        if (p.gymnast) shown.set(p.gymnast.id, true);
        else for (const c of p.candidates) if (!shown.has(c.id)) shown.set(c.id, before.get(c.id) ?? false);
    }
    const rows = everyone.filter((x) => shown.has(x.g.id));
    const isOn = (id: number) => changed.get(id) ?? shown.get(id)!;
    const chosen = rows.filter((x) => isOn(x.g.id));
    const missing = lines.filter((p) => !p.gymnast && p.candidates.length === 0).map((p) => p.pasted);
    const unsure = lines.filter((p) => !p.gymnast && p.candidates.length > 0 && !p.candidates.some((c) => isOn(c.id))).map((p) => p.pasted);

    const drafted = teams.some((t) => t.draftPosition !== null);
    const reversed = [...teams].sort((a, b) => (b.draftPosition ?? 100000) - (a.draftPosition ?? 100000) || b.memberId - a.memberId).map((t) => t.memberId);
    const firstOrder = draft
        ? [...draft.order.filter((id) => teams.some((t) => t.memberId === id)), ...teams.map((t) => t.memberId).filter((id) => !draft.order.includes(id))]
        : drafted
          ? reversed
          : null;
    const teamOrder = order ?? firstOrder;
    const isReverse = drafted && teamOrder?.join() === reversed.join();
    const team = (id: number) => teams.find((t) => t.memberId === id);
    function move(i: number, by: number) {
        const next = [...teamOrder!];
        next.splice(i + by, 0, ...next.splice(i, 1));
        setOrder(next);
    }

    const timeProblem = tooSoon(runAt, now) ? 'Pick a time at least an hour from now, so everyone can make their trade list.' : runAt > latest ? `Pick a time before ${formatLock(latest)}, so teams can still set their Week 1 lineups.` : null;

    async function save() {
        setBusy(true);
        setError(null);
        try {
            await saveInjuryDraft(league.id, runAt, chosen.map((x) => x.g.id), order);
            onSaved();
        } catch (e) {
            setError(tradeErrorMessage(e));
            setBusy(false);
        }
    }

    const steps: [1 | 2, string][] = [
        [1, `1 Injury list${rosters ? ` (${chosen.length})` : ''}`],
        [2, '2 How it runs']
    ];
    let body: ReactNode;
    if (!rosters) body = error ? null : <LoadingIndicator />;
    else if (step === 1)
        body = (
            <>
                <div className="ij-kinds" role="group" aria-labelledby="ij-ask">
                    <h3 id="ij-ask" className="ij-ask">
                        Who can teams drop?
                    </h3>
                    {(
                        [
                            ['short_term', `Short term or unknown injuries (${hurt('short_term').length})`],
                            ['long_term', `Long term injuries (${hurt('long_term').length})`],
                            ['names', 'Gymnasts you add by name']
                        ] as [Kind, string][]
                    ).map(([kind, label]) => (
                        <label key={kind} className="ls-check">
                            <input type="checkbox" checked={uses(kind)} onChange={(e) => setKinds({ ...kinds, [kind]: e.target.checked })} />
                            <span>{label}</span>
                        </label>
                    ))}
                </div>
                {uses('names') && <TextField label="Gymnast names, one per line" value={names} onChange={setText} multiline rows={4} />}
                {missing.length > 0 && (
                    <p className="ij-warn" role="status">
                        Nobody in this league has {listed(missing)}. Check the spelling or remove {missing.length === 1 ? 'the name' : 'those names'}.
                    </p>
                )}
                {unsure.length > 0 && (
                    <p className="ij-warn" role="status">
                        {listed(unsure)} could be more than one gymnast. Check who you mean below.
                    </p>
                )}
                {rows.length === 0 ? (
                    missing.length === 0 && <p className="tr-muted">{uses('names') ? 'Type or paste the gymnasts teams can drop.' : hurt('short_term').length + hurt('long_term').length === 0 ? 'Nobody in this league is marked injured on the site. You can add gymnasts by name.' : 'Check at least one kind of injury, or add gymnasts by name.'}</p>
                ) : (
                    <p className="tr-fine">
                        Teams can only drop the gymnasts checked below. The whole league sees this list and any changes you make.
                        {draft && ' If you uncheck someone, trades that drop her come off her team’s list.'}
                    </p>
                )}
                {byTeam(teams, rows, (x) => x.memberId).map(({ team: t, rows: theirs }) => (
                    <div key={t.memberId} className="ij-group">
                        <TeamName team={t} />
                        <ul className="tr-pick-list">
                            {theirs.map(({ g }) => (
                                <li key={g.id} className={`tr-pick tr-pick--split${isOn(g.id) ? ' tr-pick--on' : ''}`}>
                                    <button
                                        type="button"
                                        className="tr-pick__hit"
                                        aria-pressed={isOn(g.id)}
                                        aria-label={`${fullName(g)} can be dropped`}
                                        onClick={() => setChanged(new Map(changed).set(g.id, !isOn(g.id)))}
                                    />
                                    <span className="tr-pick__mark tr-pick__mark--box" aria-hidden="true" />
                                    <Who g={g} />
                                </li>
                            ))}
                        </ul>
                    </div>
                ))}
            </>
        );
    else
        body = (
            <>
                <p className="tr-muted">Teams see it on Lineups and Trades. Everyone makes a private trade list, and the site runs them all at once. No one has to replace anyone.</p>
                <p className="tr-muted">
                    {isReverse
                        ? 'Teams pick in reverse draft order: whoever picked last in round 1 goes first. The order flips every round.'
                        : teamOrder
                          ? `${team(teamOrder[0])?.teamName} picks first. The order flips every round.`
                          : 'Your league didn’t draft on the site, so the site draws a random pick order when you open it. The order flips every round.'}
                </p>
                <DateTimePicker label={`It runs (your time, ${zoneName(runAt)})`} value={runAt} onChange={setRunAt} latest={latest} />
                {timeProblem && (
                    <p className="ij-warn" role="status">
                        {timeProblem}
                    </p>
                )}
                <MoreOptions title="Pick order" current={isReverse ? 'Reverse draft order' : order || (draft && drafted) ? 'Your own order' : draft ? 'Set' : 'Random'}>
                    <p className="tr-fine">{teamOrder ? 'The team at the top goes first.' : 'You can change the order after you open it.'}</p>
                    {teamOrder && (
                        <ol className="ls-order">
                            {teamOrder.map((id, i) => (
                                <li key={id}>
                                    <span className="ls-order__n">{i + 1}</span>
                                    <TeamBadge color1={team(id)?.color1 ?? null} color2={team(id)?.color2 ?? null} size="sm" />
                                    <span className="ls-order__name">{team(id)?.teamName}</span>
                                    <button type="button" aria-label={`Move ${team(id)?.teamName} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                                        ↑
                                    </button>
                                    <button type="button" aria-label={`Move ${team(id)?.teamName} down`} disabled={i === teamOrder.length - 1} onClick={() => move(i, 1)}>
                                        ↓
                                    </button>
                                </li>
                            ))}
                        </ol>
                    )}
                </MoreOptions>
                <p className="tr-fine">Nobody can add or drop gymnasts any other way until this is done.</p>
            </>
        );

    return (
        <Dialog
            open
            size="lg"
            onClose={() => !busy && onClose()}
            title="Preseason injury draft"
            actions={
                <>
                    <Button variant="tertiary" disabled={busy} onClick={step === 1 ? onClose : () => setStep(1)}>
                        {step === 1 ? 'Close' : 'Back'}
                    </Button>
                    {step === 1 ? (
                        <Button disabled={chosen.length === 0} onClick={() => setStep(2)}>
                            Next
                        </Button>
                    ) : (
                        <Button disabled={busy || timeProblem !== null} onClick={save}>
                            {busy ? 'Saving' : draft ? 'Save changes' : 'Open to the league'}
                        </Button>
                    )}
                </>
            }
        >
            <div className="tr-steps" role="group" aria-label="Steps">
                {steps.map(([n, label]) => (
                    <button key={n} type="button" className={step === n ? 'on' : undefined} aria-current={step === n ? 'step' : undefined} disabled={busy || (n === 2 && chosen.length === 0)} onClick={() => setStep(n)}>
                        <span>{label}</span>
                    </button>
                ))}
            </div>
            <div className="ij-body">
                {body}
                {error && (
                    <p className="tr-error" role="alert">
                        {error}
                    </p>
                )}
            </div>
        </Dialog>
    );
}
