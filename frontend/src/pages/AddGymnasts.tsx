import { useEffect, useMemo, useState } from 'react';
import {
    Button,
    Card,
    Heading,
    LoadingIndicator,
    Text,
    TextField,
    SegmentedToggle,
    Dropdown,
    type SegmentedToggleOption
} from 'gymcord-design-system';
import { Dialog } from '../components/Dialog';
import { api, Gymnast, LeagueMembership } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { matchGymnastName, NameMatchResult, normalizeName } from '../lib/nameMatch';
import { useGymnastSheet } from '../components/GymnastSheet';
import { LeavePaste, PasteBox } from '../components/DraftListPaste';
import { TeamBadge } from '../components/TeamBadge';
import { useModals } from '../lib/ModalsContext';
import { useToast } from '../components/Toast';
import { tradeErrorMessage } from '../lib/trades';
import { useTradeFit } from '../lib/roundThemes';
import { poolFor } from '../lib/otherTeams';
import { inPool, leavesOut, oneEach, poolRule, schoolmate } from '../lib/draftPool';
import { FreeAgentPicker } from './Trades';

type Method = 'search' | 'paste';

interface RosterEntry {
    leagueMemberId: number;
    teamName: string;
}

type PasteRowState =
    | { kind: 'matched'; pasted: string; gymnast: Gymnast; removed: boolean; /** Spelled differently, so it's worth a look. */ guessed?: boolean }
    | { kind: 'ambiguous'; pasted: string; candidates: Gymnast[] }
    | { kind: 'unmatched'; pasted: string; retryText: string }
    | { kind: 'rostered'; pasted: string; gymnast: Gymnast; teamName: string };

/** The picker shows everyone here and marks who's taken, instead of leaving them out. */
const NOBODY = new Map<number, number>();

const ROSTER_WORDS = {
    go: 'Add to my roster',
    leaveTitle: 'Leave without adding these gymnasts?',
    leaveBody: 'The names you pasted aren’t on your roster yet.',
    leave: 'Leave'
};

const sameName = (pasted: string, g: Gymnast) => normalizeName(pasted.replace(/^\s*#?\d+\s*[.):-]?\s+/, '')) === normalizeName(`${g.firstName} ${g.lastName}`);

const ADD_METHOD_OPTIONS: SegmentedToggleOption<Method>[] = [
    { value: 'paste', label: 'Paste a list' },
    { value: 'search', label: 'Draft pool' }
];

export function AddGymnasts() {
    const { rosterMembershipId: membershipIdNum, closeRoster } = useModals();
    const membershipId = membershipIdNum === null ? undefined : String(membershipIdNum);
    const { user, loading: authLoading } = useAuth();

    const [membership, setMembership] = useState<LeagueMembership | null>(null);
    const [loading, setLoading] = useState(true);
    const toast = useToast();
    const stats = useGymnastSheet();
    const [method, setMethod] = useState<Method>('paste');

    const [allGymnasts, setAllGymnasts] = useState<Gymnast[]>([]);
    const [roster, setRoster] = useState<Map<number, RosterEntry>>(new Map());

    // Method B: Paste from Clipboard
    const [pasteText, setPasteText] = useState('');
    const [pasteRows, setPasteRows] = useState<PasteRowState[] | null>(null);
    const [confirming, setConfirming] = useState(false);
    const [leaving, setLeaving] = useState(false);

    useEffect(() => {
        // Wait for auth to resolve — user starts out null while the session
        // loads, and checking ownership against a not-yet-loaded user would
        // bounce the page home even for its rightful owner.
        if (!membershipId || authLoading) return;
        let cancelled = false;
        (async () => {
            const [m, catalog] = await Promise.all([api.getMembershipById(Number(membershipId)), api.gymnasts()]);
            if (cancelled) return;
            if (!m || m.userId !== user?.id) {
                closeRoster();
                return;
            }
            setMembership(m);
            const [rows, pool] = await Promise.all([api.rosterForLeague(m.leagueId), poolFor(m.league.poolLimit, m.leagueId, m.userId).catch(() => m.league.poolLimit)]);
            if (cancelled) return;
            // Someone already on this team stays, whoever's on the others.
            const here = new Set(rows.flatMap((r) => (r.leagueMemberId === m.id ? r.gymnastId : [])));
            setAllGymnasts(catalog.gymnasts.filter((g) => here.has(g.id) || inPool(g, pool)));
            const map = new Map<number, RosterEntry>();
            for (const r of rows) map.set(r.gymnastId, { leagueMemberId: r.leagueMemberId, teamName: r.teamName });
            setRoster(map);
            setLoading(false);
        })();
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [membershipId, authLoading, user?.id]);

    const rosterSize = membership?.league.rosterSize ?? 0;
    const rosterCount = useMemo(() => {
        if (!membership) return 0;
        let n = 0;
        for (const entry of roster.values()) if (entry.leagueMemberId === membership.id) n++;
        return n;
    }, [roster, membership]);
    const remainingSlots = Math.max(0, rosterSize - rosterCount);
    const full = remainingSlots === 0;
    /** Names in the box that haven't been added. */
    const pasted = pasteText.trim() !== '';
    const mine = useMemo(() => new Set([...roster].filter(([, r]) => r.leagueMemberId === membership?.id).map(([id]) => id)), [roster, membership]);
    const takenBy = useMemo(() => new Map([...roster].filter(([, r]) => r.leagueMemberId !== membership?.id).map(([id, r]) => [id, r.teamName])), [roster, membership]);
    const myTeam = useMemo(() => allGymnasts.filter((g) => mine.has(g.id)), [allGymnasts, mine]);
    const fit = useTradeFit(membership?.league, roster, membership?.league.poolLimit ?? null);
    const welcome = useMemo(() => fit?.takers(myTeam, []) ?? null, [fit, myTeam]);
    async function handleAdd(gymnast: Gymnast) {
        if (!membership || full || roster.has(gymnast.id)) return;
        setRoster((prev) => new Map(prev).set(gymnast.id, { leagueMemberId: membership.id, teamName: membership.teamName }));
        try {
            await api.addToRoster(membership.leagueId, membership.id, gymnast.id);
        } catch (e) {
            toast(tradeErrorMessage(e), 'warning');
            // Roll back the optimistic add if the insert failed (e.g. raced by another team).
            setRoster((prev) => {
                const next = new Map(prev);
                next.delete(gymnast.id);
                return next;
            });
        }
    }

    function handleMatchNames() {
        const tokens = pasteText
            .split(/[\n,]/)
            .map((t) => t.trim())
            .filter(Boolean);

        const rows: PasteRowState[] = tokens.map((token) => {
            const result: NameMatchResult = matchGymnastName(token, allGymnasts);
            if (result.state === 'matched') {
                const rostered = roster.get(result.gymnast.id);
                if (rostered) {
                    return { kind: 'rostered', pasted: token, gymnast: result.gymnast, teamName: rostered.teamName };
                }
                return { kind: 'matched', pasted: token, gymnast: result.gymnast, removed: false, guessed: !sameName(token, result.gymnast) };
            }
            if (result.state === 'ambiguous') {
                return { kind: 'ambiguous', pasted: token, candidates: result.candidates };
            }
            return { kind: 'unmatched', pasted: token, retryText: token };
        });
        // Nothing to decide: every name is a match that fits on the team, so add them right away.
        const sure = rows.flatMap((r) => (r.kind === 'matched' && !r.guessed ? [r.gymnast] : []));
        const team = [...myTeam];
        const fits = sure.every((g) => !schoolmate(membership?.league.poolLimit ?? null, g, team) && team.push(g));
        if (rows.length > 0 && sure.length === rows.length && new Set(sure.map((g) => g.id)).size === sure.length && fits && sure.length <= remainingSlots) addPasted(sure);
        else setPasteRows(rows);
    }

    function updateRow(index: number, row: PasteRowState) {
        setPasteRows((prev) => (prev ? prev.map((r, i) => (i === index ? row : r)) : prev));
    }

    function resolveAmbiguous(index: number, row: Extract<PasteRowState, { kind: 'ambiguous' }>, gymnast: Gymnast) {
        const rostered = roster.get(gymnast.id);
        updateRow(
            index,
            rostered
                ? { kind: 'rostered', pasted: row.pasted, gymnast, teamName: rostered.teamName }
                : { kind: 'matched', pasted: row.pasted, gymnast, removed: false }
        );
    }

    function retryUnmatched(index: number, row: Extract<PasteRowState, { kind: 'unmatched' }>) {
        const result = matchGymnastName(row.retryText, allGymnasts);
        if (result.state === 'matched') {
            const rostered = roster.get(result.gymnast.id);
            updateRow(
                index,
                rostered
                    ? { kind: 'rostered', pasted: row.pasted, gymnast: result.gymnast, teamName: rostered.teamName }
                    : { kind: 'matched', pasted: row.pasted, gymnast: result.gymnast, removed: false }
            );
        } else if (result.state === 'ambiguous') {
            updateRow(index, { kind: 'ambiguous', pasted: row.pasted, candidates: result.candidates });
        } else {
            updateRow(index, { ...row });
        }
    }

    const matchedRows = useMemo(
        () => (pasteRows ?? []).filter((r): r is Extract<PasteRowState, { kind: 'matched' }> => r.kind === 'matched' && !r.removed),
        [pasteRows]
    );
    /** The first gymnast pasted from each school, when the league allows one. */
    const allowedRows = useMemo(() => {
        const team = [...myTeam];
        return matchedRows.filter((r) => !schoolmate(membership?.league.poolLimit ?? null, r.gymnast, team) && team.push(r.gymnast));
    }, [matchedRows, myTeam, membership]);
    const matchedToAdd = allowedRows.slice(0, remainingSlots);
    const matchedOverflow = matchedRows.length - matchedToAdd.length;
    const includedMatchedSet = useMemo(() => new Set(matchedToAdd), [matchedToAdd]);

    async function addPasted(gymnasts: Gymnast[]) {
        if (!membership || gymnasts.length === 0) return;
        setConfirming(true);
        try {
            const inserted = await api.addManyToRoster(
                membership.leagueId,
                membership.id,
                gymnasts.map((g) => g.id)
            );
            setRoster((prev) => {
                const next = new Map(prev);
                for (const g of gymnasts) {
                    if (inserted.includes(g.id)) next.set(g.id, { leagueMemberId: membership.id, teamName: membership.teamName });
                }
                return next;
            });
            setPasteText('');
            setPasteRows(null);
            const missed = gymnasts.length - inserted.length;
            if (missed > 0) toast(`${missed} couldn't be added. Another team may have taken them.`, 'warning');
            else toast(`Added ${inserted.length} gymnast${inserted.length === 1 ? '' : 's'}`, 'success');
        } catch (e) {
            toast(tradeErrorMessage(e), 'warning');
        } finally {
            setConfirming(false);
        }
    }

    if (membershipIdNum === null) return null;

    if (loading || !membership) {
        return (
            <Dialog open size="lg" ariaLabel="Add gymnasts" onClose={closeRoster}>
                <div className="full-page-loader">
                    <LoadingIndicator />
                </div>
            </Dialog>
        );
    }

    if (leaving) {
        return (
            <LeavePaste
                words={ROSTER_WORDS}
                onBack={() => setLeaving(false)}
                onLeave={closeRoster}
                onAdd={() => {
                    setLeaving(false);
                    setMethod('paste');
                    if (!pasteRows) handleMatchNames();
                    else addPasted(matchedToAdd.map((r) => r.gymnast));
                }}
            />
        );
    }

    return (
        <>
        <Dialog open size="lg" ariaLabel="Add gymnasts" onClose={stats.under(() => (pasted ? setLeaving(true) : closeRoster()))}>
            <div className="roster-page">
            <div className="roster-header">
                <div>
                    <Heading level={1}>Add gymnasts</Heading>
                    <div className="roster-header__team">
                        <TeamBadge color1={membership.teamColor1} color2={membership.teamColor2} teamName={membership.teamName} size="sm" />
                        <Text tone="secondary">in {membership.league.name}</Text>
                    </div>
                </div>
                <div className="roster-progress">
                    <Text tone={full ? 'primary' : 'secondary'}>
                        {rosterCount} of {rosterSize} on your roster
                    </Text>
                </div>
            </div>

            {full && (
                <div className="roster-banner">
                    Your roster is full. To add someone else, remove a gymnast on the Draft tab first.
                </div>
            )}

            <SegmentedToggle value={method} onChange={setMethod} options={ADD_METHOD_OPTIONS} />

            {method === 'search' ? (
                <div className="dl-find">
                    {fit && (fit.by === 'theme' || welcome) && <p className="tr-fine rt-note">{fit.by === 'school' ? 'An open spot has to go to someone from the same school as whoever left it.' : 'Whoever you add has to fit the theme of an open round.'}</p>}
                    <FreeAgentPicker only={welcome} rostered={NOBODY} poolLimit={membership.league.poolLimit} pool={allGymnasts} myTeam={myTeam} selected={mine} takenBy={takenBy} full={full} onToggle={handleAdd} addButtons onOpen={stats.open} />
                </div>
            ) : (
                <Card elevation="flat">
                    {!pasteRows ? (
                        <div className="wizard-panel">
                            {membership.league.poolLimit && (
                                <Text size="caption" tone="secondary">
                                    {poolRule(membership.league.poolLimit)}, so {[leavesOut(membership.league.poolLimit) && 'other names won’t match', oneEach(membership.league.poolLimit) && 'only the first from each school gets added'].filter(Boolean).join(' and ')}.
                                </Text>
                            )}
                            <PasteBox text={pasteText} onChange={setPasteText} placeholder="Paste or type names here" />
                            <Button onClick={handleMatchNames} disabled={confirming || !pasteText.trim()}>
                                {confirming ? 'Adding' : ROSTER_WORDS.go}
                            </Button>
                        </div>
                    ) : (
                        <div className="wizard-panel">
                            <Text size="caption" tone="tertiary">
                                Only rows with a check mark get added. Fix the others here, or leave them out.
                            </Text>
                            <div className="paste-result-list">
                                {pasteRows.map((row, i) => (
                                    <div className={`paste-result-row paste-result-row--${row.kind}`} key={i}>
                                        <span className={`paste-result-row__icon paste-result-row__icon--${row.kind}`}>
                                            {row.kind === 'matched' ? '✓' : row.kind === 'ambiguous' ? '!' : '✕'}
                                        </span>
                                        <div className="paste-result-row__body">
                                            {row.kind === 'matched' && !row.removed && (
                                                <Text>
                                                    {row.gymnast.firstName} {row.gymnast.lastName} · {row.gymnast.team.shortName}
                                                    {row.guessed && <span className="paste-result-row__wrote"> · you wrote “{row.pasted}”</span>}
                                                    {!includedMatchedSet.has(row) && (
                                                        <span className="paste-result-row__overflow"> · {allowedRows.includes(row) ? "won't fit, roster full" : 'left out, one gymnast per school'}</span>
                                                    )}
                                                </Text>
                                            )}
                                            {row.kind === 'matched' && row.removed && (
                                                <Text tone="tertiary">
                                                    {row.gymnast.firstName} {row.gymnast.lastName} · removed
                                                </Text>
                                            )}
                                            {row.kind === 'ambiguous' && (
                                                <>
                                                    <Text tone="secondary">Which "{row.pasted}"?</Text>
                                                    <Dropdown
                                                        placeholder="Pick a gymnast"
                                                        value=""
                                                        options={row.candidates.map((c) => ({
                                                            value: String(c.id),
                                                            label: `${c.firstName} ${c.lastName} · ${c.team.shortName}`
                                                        }))}
                                                        onChange={(v) => {
                                                            const chosen = row.candidates.find((c) => String(c.id) === v);
                                                            if (chosen) resolveAmbiguous(i, row, chosen);
                                                        }}
                                                    />
                                                </>
                                            )}
                                            {row.kind === 'unmatched' && (
                                                <div className="paste-result-row__retry">
                                                    <Text tone="secondary">No match for "{row.pasted}"</Text>
                                                    <TextField
                                                        label="Fix the name"
                                                        value={row.retryText}
                                                        onChange={(v) => updateRow(i, { ...row, retryText: v })}
                                                    />
                                                    <Button variant="secondary" onClick={() => retryUnmatched(i, row)}>
                                                        Try again
                                                    </Button>
                                                </div>
                                            )}
                                            {row.kind === 'rostered' && (
                                                <Text tone="secondary">
                                                    {row.gymnast.firstName} {row.gymnast.lastName} · already on {row.teamName}
                                                </Text>
                                            )}
                                        </div>
                                        {row.kind === 'matched' && (
                                            <button
                                                type="button"
                                                className="paste-result-row__remove"
                                                onClick={() => updateRow(i, { ...row, removed: !row.removed })}
                                            >
                                                {row.removed ? 'Restore' : 'Remove'}
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </div>
                            <div className="wizard-footer paste-footer">
                                <Button variant="tertiary" onClick={() => setPasteRows(null)} disabled={confirming}>
                                    Change the names
                                </Button>
                                <Button onClick={() => addPasted(matchedToAdd.map((r) => r.gymnast))} disabled={matchedToAdd.length === 0 || confirming}>
                                    {confirming
                                        ? 'Adding'
                                        : `Add ${matchedToAdd.length} gymnast${matchedToAdd.length === 1 ? '' : 's'}`}
                                    {matchedOverflow > 0 ? ` (${matchedOverflow} left out)` : ''}
                                </Button>
                            </div>
                        </div>
                    )}
                </Card>
            )}

            {/* Not beside pasted names: it would look like the button that adds them. */}
            {!pasted && (method === 'search' || rosterCount > 0) && (
                <div className="roster-done-row">
                    <Button variant="secondary" onClick={closeRoster}>
                        Done
                    </Button>
                </div>
            )}
            </div>
        </Dialog>
        {stats.sheet}
        </>
    );
}
