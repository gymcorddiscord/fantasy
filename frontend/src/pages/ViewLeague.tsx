import { AnnounceReminder } from '../components/AnnounceReminder';
import { syncDiscord } from '../lib/discord';
import { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import Sortable, { MultiDrag } from 'sortablejs';
import {
    Button,
    Card,
    CloseIcon,
    Dialog,
    DotsSixIcon,
    Heading,
    LoadingIndicator,
    Text,
} from 'gymcord-design-system';
import { api, Gymnast, JoinLeagueError, LeagueMembership } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { useModals } from '../lib/ModalsContext';
import { TeamIdentityStep } from '../components/TeamIdentityStep';
import { LeagueSettingsDialog } from '../components/LeagueSettingsDialog';
import { DraftListDialog, DraftListSummary } from '../components/DraftListDialog';
import { GroupCard, UnevenNote } from '../components/GroupSetup';
import { LiveDraftCard } from '../components/LiveDraftCard';
import { isPreDraft } from '../lib/predraft';
import { HostOnlyNotice } from '../components/HostOnlyNotice';
import { announceLeaguesChanged } from '../lib/firstRun';
import { useSeason } from '../lib/SeasonContext';
import { formatCountdown, formatLock } from '../lib/season';
import { fetchLeagueTeams, LeagueTeam } from '../lib/standings';
import { useToast } from '../components/Toast';
import { supabase } from '../lib/supabase';
import { noTradesLocked, placeholderCount, tradeErrorMessage } from '../lib/trades';
import { Link } from 'react-router-dom';
import '../styles/league.css';
import { withHostOverride } from '../lib/hostOverride';

// Multi-item drag (select several rows, then drag any of them together) is
// an opt-in plugin, not part of Sortable's core — must be mounted once.
Sortable.mount(new MultiDrag());

interface RosterRow {
    gymnastId: number;
    gymnast: Gymnast;
}


export function ViewLeague() {
    const { membershipId } = useParams<{ membershipId: string }>();
    const navigate = useNavigate();
    const { user, loading: authLoading } = useAuth();
    const { rosterMembershipId, openRoster } = useModals();

    const [membership, setMembership] = useState<LeagueMembership | null>(null);
    const [loading, setLoading] = useState(true);
    const [, setMemberCount] = useState(0);
    const [rosterRows, setRosterRows] = useState<RosterRow[]>([]);
    const rosterRowsRef = useRef<RosterRow[]>([]);
    const tbodyRef = useRef<HTMLTableSectionElement>(null);
    rosterRowsRef.current = rosterRows;

    const [settingsOpen, setSettingsOpen] = useState(false);
    const [editTeamName, setEditTeamName] = useState('');
    const [editColors, setEditColors] = useState<string[]>([]);
    const [editError, setEditError] = useState<string | null>(null);
    const [savingTeam, setSavingTeam] = useState(false);
    const [justSaved, setJustSaved] = useState(false);

    const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
    const [leaving, setLeaving] = useState(false);

    const season = useSeason();
    const toast = useToast();
    const [teams, setTeams] = useState<LeagueTeam[]>([]);
    const [rosterCounts, setRosterCounts] = useState<Map<number, number>>(new Map());
    const [leagueSettingsOpen, setLeagueSettingsOpen] = useState(false);
    const [draftListOpen, setDraftListOpen] = useState<false | 'pick' | 'paste'>(false);
    const [draftListVersion, setDraftListVersion] = useState(0);
    const [draftConfirm, setDraftConfirm] = useState(false);
    const [drafting, setDrafting] = useState(false);

    async function loadLeagueSide(m: LeagueMembership) {
        const [t, lr] = await Promise.all([fetchLeagueTeams(m.leagueId), api.rosterForLeague(m.leagueId)]);
        setTeams(t);
        const counts = new Map<number, number>();
        for (const r of lr) counts.set(r.leagueMemberId, (counts.get(r.leagueMemberId) ?? 0) + 1);
        setRosterCounts(counts);
    }

    async function reloadMembership() {
        if (!membership) return;
        const m = await api.getMembershipById(membership.id);
        if (m) {
            setMembership(m);
            api.rosterForMember(m.id).then(setRosterRows);
            await loadLeagueSide(m).catch(() => {});
        }
    }

    /** The draft has run: the list is final, so move on to the new team. */
    async function showDrafted() {
        setDraftListOpen(false);
        announceLeaguesChanged();
        if (membership?.isPlaying) navigate(`/leagues/${membership.id}/lineups`);
        else await reloadMembership();
    }

    // A page left open while the autodraft runs finds out by itself. Checks often once the draft is due,
    // now and then before that (a host can run it early), and when someone comes back to the tab.
    const waitingId = membership && membership.league.draftStyle === 'autodraft' && isPreDraft(membership.league) ? membership.id : null;
    const draftAt = membership?.league.autodraftStartAt ?? null;
    const showDraftedRef = useRef(showDrafted);
    showDraftedRef.current = showDrafted;
    const seasonNowRef = useRef(season.now);
    seasonNowRef.current = season.now;
    useEffect(() => {
        if (waitingId === null) return;
        const opened = Date.now();
        let stopped = false;
        let ticks = 0;
        async function check() {
            const m = await api.getMembershipById(waitingId!).catch(() => null);
            if (stopped || !m || isPreDraft(m.league)) return;
            stopped = true;
            showDraftedRef.current();
        }
        const timer = window.setInterval(() => {
            ticks += 1;
            const due = draftAt !== null && new Date(draftAt).getTime() <= seasonNowRef.current.getTime() + (Date.now() - opened);
            if (document.visibilityState === 'visible' && (due || ticks % 6 === 0)) check();
        }, 10_000);
        const onVisible = () => {
            if (document.visibilityState === 'visible') check();
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            stopped = true;
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [waitingId, draftAt]);

    // Partners ask and answer on their own screens, so coming back to this one shows what happened meanwhile.
    const groupedId = membership && membership.league.format !== 'solo' && season.phase === 'preseason' ? membership.leagueId : null;
    useEffect(() => {
        if (groupedId === null) return;
        const onVisible = () => {
            if (document.visibilityState === 'visible') fetchLeagueTeams(groupedId).then(setTeams, () => {});
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => document.removeEventListener('visibilitychange', onVisible);
    }, [groupedId]);

    async function runDraftNow() {
        if (!membership) return;
        setDrafting(true);
        try {
            const { data, error } = await supabase.rpc('run_autodraft_now', { p_league: membership.leagueId });
            if (error) throw error;
            toast(`Draft done: ${data} picks made`, 'success');
            setDraftConfirm(false);
            await showDrafted();
        } catch (e) {
            toast(tradeErrorMessage(e), 'warning');
        } finally {
            setDrafting(false);
        }
    }

    useEffect(() => {
        // Wait for auth to resolve — user starts out null while the session
        // loads, and checking ownership against a not-yet-loaded user would
        // bounce the page home even for its rightful owner.
        if (!membershipId || authLoading) return;
        let cancelled = false;
        (async () => {
            const m = await api.getMembershipById(Number(membershipId));
            if (cancelled) return;
            if (!m || m.userId !== user?.id) {
                navigate('/home');
                return;
            }
            setMembership(m);
            setEditTeamName(m.teamName);
            setEditColors([m.teamColor1, m.teamColor2].filter((c): c is string => Boolean(c)));
            const [count, roster] = await Promise.all([api.leagueMemberCount(m.leagueId), api.rosterForMember(m.id)]);
            if (cancelled) return;
            setMemberCount(count);
            setRosterRows(roster);
            setLoading(false);
            loadLeagueSide(m).catch(() => {});
        })();
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [membershipId, authLoading, user?.id]);

    // Build Your Roster is a modal now (see ModalsContext), not a page this
    // page unmounts for — so adding gymnasts there doesn't automatically
    // refresh what's shown here. Re-fetch the roster once that modal closes
    // (transitions away from being open for this exact team).
    const rosterModalWasOpenRef = useRef(false);
    useEffect(() => {
        const isOpenForThisTeam = membership !== null && rosterMembershipId === membership.id;
        if (rosterModalWasOpenRef.current && !isOpenForThisTeam && membership) {
            api.rosterForMember(membership.id).then(setRosterRows);
        }
        rosterModalWasOpenRef.current = isOpenForThisTeam;
    }, [rosterMembershipId, membership]);


    async function handleSaveTeam() {
        if (!membership) return;
        const trimmedName = editTeamName.trim();
        if (!trimmedName || editColors.length !== 2) return;
        setSavingTeam(true);
        setEditError(null);
        try {
            const updated = await api.updateTeam(membership.id, {
                teamName: trimmedName,
                teamColor1: editColors[0],
                teamColor2: editColors[1]
            });
            setMembership(updated);
            setJustSaved(true);
            setTimeout(() => setJustSaved(false), 2000);
        } catch (err) {
            setEditError(err instanceof JoinLeagueError ? err.message : 'Something went wrong saving your team. Please try again.');
        } finally {
            setSavingTeam(false);
        }
    }

    async function handleLeaveLeague() {
        if (!membership) return;
        setLeaving(true);
        try {
            await api.leaveLeague(membership.id);
            syncDiscord(membership.leagueId);
            navigate('/home');
        } catch {
            setLeaving(false);
        }
    }


    async function handleRemove(gymnastId: number) {
        if (!membership) return;
        const prev = rosterRows;
        setRosterRows(prev.filter((r) => r.gymnastId !== gymnastId));
        try {
            await api.removeFromRoster(membership.id, gymnastId);
        } catch (e) {
            setRosterRows(prev);
            toast(tradeErrorMessage(e), 'warning');
        }
    }

    // Sortable.js drags the actual DOM nodes directly (not through React), so
    // after any drag the DOM's row order is the source of truth — read it
    // back into React state (a no-op for the DOM, since it already matches)
    // and persist it. This one Sortable instance is created once the table
    // first has rows and left alone; it isn't torn down on every reorder.
    useEffect(() => {
        if (loading || !tbodyRef.current || !membership) return;
        const tbody = tbodyRef.current;
        const sortable = Sortable.create(tbody, {
            handle: '.roster-table__handle',
            multiDrag: true,
            selectedClass: 'roster-table__row--selected',
            ghostClass: 'roster-table__row--ghost',
            chosenClass: 'roster-table__row--chosen',
            animation: 150,
            onEnd: () => {
                const orderedIds = Array.from(tbody.children)
                    .map((el) => Number((el as HTMLElement).dataset.gymnastId))
                    .filter((id) => !Number.isNaN(id));
                if (orderedIds.length === 0) return;
                const byId = new Map(rosterRowsRef.current.map((r) => [r.gymnastId, r]));
                const reordered = orderedIds.map((id) => byId.get(id)).filter((r): r is RosterRow => Boolean(r));
                setRosterRows(reordered);
                api.reorderRoster(membership.leagueId, membership.id, orderedIds).catch(() => {
                    // Best-effort — a page refresh re-fetches the last-saved order if this failed.
                });
            }
        });
        return () => sortable.destroy();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loading, membership?.id]);

    if (loading || !membership) {
        return (
            <div className="full-page-loader">
                <LoadingIndicator />
            </div>
        );
    }

    const league = membership.league;
    const rostersLocked = season.phase !== 'preseason';
    const isCommish = withHostOverride(membership.id, Boolean(user && (league.commissionerId === user.id || user.role === 'admin')));
    const noTrades = noTradesLocked(league, rostersLocked);
    const canAdd = !league.placeholders && ((!rostersLocked && !noTrades) || (league.tradeMode === 'no_trades' && league.lateRosterAdds));
    const canRemove = !rostersLocked && !noTrades && !league.placeholders;
    const placeholders = placeholderCount(league, rosterRows.length);
    const draftPending = isPreDraft(league);
    const liveDraft = league.draftStyle === 'live';

    return (
        <main className="page">
            {league.format !== 'solo' && (
                <>
                    <UnevenNote league={league} teams={teams} isHost={isCommish} />
                    <GroupCard league={league} teams={teams} memberId={membership.id} onChanged={reloadMembership} />
                </>
            )}
            <div className={`roster-page${draftPending && membership.isPlaying ? ' draft-page' : ''}`}>
                {!membership.isPlaying && (
                    <>
                        {draftPending && league.autodraftStartAt && (
                            <div className="league-summary league-summary--bare">
                                <DraftCountdown at={new Date(league.autodraftStartAt)} live={liveDraft} />
                            </div>
                        )}
                        <HostOnlyNotice membership={membership} invite={season.phase === 'preseason'} />
                    </>
                )}
                {membership.isPlaying && !draftPending && (
                <div className="league-summary league-summary--bare">
                    {canAdd ? (
                        rosterRows.length < league.rosterSize && (
                            <button type="button" className="gds-button gds-button--primary" onClick={() => openRoster(membership.id)}>
                                Add gymnasts
                            </button>
                        )
                    ) : league.tradeMode === 'none' ? null : (
                        <Link to={`/leagues/${membership.id}/trades`} className="gds-button gds-button--secondary">
                            {league.tradeMode === 'waiver' ? 'Go to waivers' : 'Go to trades'}
                        </Link>
                    )}
                </div>
                )}

                <AnnounceReminder membership={membership} />
                {draftPending && membership.isPlaying && (
                    <aside className="draft-side" aria-label="Draft time">
                        <p className="draft-side__kind">{liveDraft ? 'Live draft' : 'Autodraft'}{league.autodraftStartAt && new Date(league.autodraftStartAt) > season.now ? ' in' : ''}</p>
                        {league.autodraftStartAt ? <DraftCountdown at={new Date(league.autodraftStartAt)} live={liveDraft} /> : <p className="dls__sub">No draft time yet.</p>}
                        {liveDraft ? (
                            <LiveDraftCard membership={membership} onDone={reloadMembership} />
                        ) : (
                            <div className="draft-side__actions">
                                {isCommish && (
                                    <Button variant="secondary" onClick={() => setDraftConfirm(true)}>
                                        Run draft now
                                    </Button>
                                )}
                            </div>
                        )}
                    </aside>
                )}
                {liveDraft && draftPending && !membership.isPlaying && <LiveDraftCard membership={membership} onDone={reloadMembership} />}
                {!membership.isPlaying ? null : draftPending ? (
                    <DraftListSummary
                        key={draftListVersion}
                        memberId={membership.id}
                        poolLimit={league.poolLimit}
                        offerGymcordList={league.draftStyle === 'autodraft'}
                        onEdit={(paste) => setDraftListOpen(paste ? 'paste' : 'pick')}
                    />
                ) : (
                <Card elevation="raised">
                    <div className="wizard-panel">
                        <Heading level={3}>
                            Your roster ({rosterRows.length + placeholders}/{league.rosterSize})
                        </Heading>
                        {league.placeholders && (
                            <Text tone="secondary">
                                Rosters are locked.{placeholders > 0 && ` You have ${placeholders} placeholder${placeholders === 1 ? '' : 's'} for picks who aren’t on a college roster. They can’t go in lineups.`}
                            </Text>
                        )}
                        {rosterRows.length === 0 ? (
                            <Text tone="tertiary">No gymnasts yet.</Text>
                        ) : (
                            <div className="roster-table-wrap">
                                <table className="roster-table">
                                    <thead>
                                        <tr>
                                            <th aria-hidden="true" />
                                            <th>Name</th>
                                            <th className="roster-table__wide">School</th>
                                            <th className="roster-table__wide">Year</th>
                                            {canRemove && <th aria-hidden="true" />}
                                        </tr>
                                    </thead>
                                    <tbody ref={tbodyRef}>
                                        {rosterRows.map((row) => (
                                            <tr key={row.gymnastId} data-gymnast-id={row.gymnastId}>
                                                <td className="roster-table__handle-cell">
                                                    {/* Mouse and touch only, so screen readers skip it. */}
                                                    <span className="roster-table__handle" aria-hidden="true">
                                                        <DotsSixIcon size={16} />
                                                    </span>
                                                </td>
                                                <td>
                                                    {row.gymnast.firstName} {row.gymnast.lastName}
                                                    <span className="roster-table__meta">
                                                        {row.gymnast.team.shortName}
                                                        {row.gymnast.classYear ? ` · ${row.gymnast.classYear}` : ''}
                                                    </span>
                                                </td>
                                                <td className="roster-table__wide">{row.gymnast.team.shortName}</td>
                                                <td className="roster-table__wide">{row.gymnast.classYear ?? 'N/A'}</td>
                                                {canRemove && (
                                                <td className="roster-table__remove-cell">
                                                    <button
                                                        type="button"
                                                        className="roster-table__remove"
                                                        aria-label={`Remove ${row.gymnast.firstName} ${row.gymnast.lastName}`}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleRemove(row.gymnastId);
                                                        }}
                                                    >
                                                        <CloseIcon size={14} />
                                                    </button>
                                                </td>
                                                )}
                                            </tr>
                                        ))}
                                    </tbody>
                                    {/* Its own section, so placeholders can't be dragged. */}
                                    {placeholders > 0 && (
                                        <tbody className="roster-table__placeholders">
                                            {Array.from({ length: placeholders }, (_, i) => (
                                                <tr key={i}>
                                                    <td />
                                                    <td>Placeholder</td>
                                                    <td className="roster-table__wide" />
                                                    <td className="roster-table__wide" />
                                                </tr>
                                            ))}
                                        </tbody>
                                    )}
                                </table>
                            </div>
                        )}
                    </div>
                </Card>
                )}

                {!draftPending && canRemove && rosterRows.length >= league.rosterSize && (
                    <p className="roster-next">
                        Your roster is full. <Link to={`/leagues/${membership.id}/lineups`}>Set your Week 1 lineup</Link>
                    </p>
                )}

                {draftPending && !membership.isPlaying && !liveDraft && (isCommish || !league.autodraftStartAt) && (
                    <section className="lg-panel" aria-label="Draft">
                        <div className="lg-draft">
                            <div>
                                <span className="lg-kicker">Autodraft</span>
                                <p>{!league.autodraftStartAt ? "The league host hasn't set a draft time yet." : 'Everyone here already? You can run the draft early.'}</p>
                            </div>
                            {isCommish && (
                                <div className="lg-draft__actions">
                                    <Button variant="secondary" onClick={() => setDraftConfirm(true)}>
                                        Run draft now
                                    </Button>
                                </div>
                            )}
                        </div>
                    </section>
                )}
            </div>

            <Dialog
                open={settingsOpen}
                onClose={() => setSettingsOpen(false)}
                ariaLabel="Team Settings"
                actions={
                    <Button onClick={handleSaveTeam} disabled={!editTeamName.trim() || editColors.length !== 2 || savingTeam}>
                        {savingTeam ? 'Saving' : justSaved ? 'Saved!' : 'Save Changes'}
                    </Button>
                }
            >
                <div className="wizard-panel">
                    <TeamIdentityStep
                        teamName={editTeamName}
                        onTeamNameChange={(v) => {
                            setEditTeamName(v);
                            setEditError(null);
                        }}
                        colors={editColors}
                        onColorsChange={setEditColors}
                        leagueName={membership.league.name}
                        leagueIcon={membership.league.leagueIcon}
                        teamNameError={editError}
                        disabled={savingTeam}
                        hideHeading
                    />
                    <div className="danger-zone-inline">
                        <Heading level={3}>Danger Zone</Heading>
                        <Text tone="secondary">
                            Leaving frees every gymnast on your roster back to the pool for other teams in{' '}
                            {membership.league.name} to draft.
                        </Text>
                        <Button className="btn-danger" onClick={() => setLeaveConfirmOpen(true)}>
                            Leave League
                        </Button>
                    </div>
                </div>
            </Dialog>

            <Dialog
                open={leaveConfirmOpen}
                onClose={() => setLeaveConfirmOpen(false)}
                title="Leave League?"
                actions={
                    <>
                        <Button variant="tertiary" onClick={() => setLeaveConfirmOpen(false)} disabled={leaving}>
                            Cancel
                        </Button>
                        <Button className="btn-danger" onClick={handleLeaveLeague} disabled={leaving}>
                            {leaving ? 'Leaving' : 'Leave League'}
                        </Button>
                    </>
                }
            >
                <Text>
                    Leaving removes your team "{membership.teamName}" from {membership.league.name} and frees every
                    gymnast on your roster back to the pool for other teams to draft. This can't be undone.
                </Text>
            </Dialog>
            {leagueSettingsOpen && (
                <LeagueSettingsDialog
                    league={league}
                    teams={teams}
                    rosterCounts={rosterCounts}
                    onDelete={() => navigate(`/leagues/${membership.id}/info?settings=delete`)}
                    onClose={() => setLeagueSettingsOpen(false)}
                    onSaved={() => {
                        setLeagueSettingsOpen(false);
                        toast('League settings saved', 'success');
                        reloadMembership();
                    }}
                />
            )}
            {draftListOpen && (
                <DraftListDialog
                    memberId={membership.id}
                    leagueId={membership.leagueId}
                    rosterSize={league.rosterSize}
                    poolLimit={league.poolLimit}
                    offerGymcordList={league.draftStyle === 'autodraft'}
                    startPasting={draftListOpen === 'paste'}
                    onClose={() => {
                        setDraftListOpen(false);
                        setDraftListVersion((v) => v + 1);
                    }}
                />
            )}
            <Dialog
                open={draftConfirm}
                onClose={() => !drafting && setDraftConfirm(false)}
                title="Run the draft now?"
                actions={
                    <>
                        <Button variant="tertiary" disabled={drafting} onClick={() => setDraftConfirm(false)}>
                            Not yet
                        </Button>
                        <Button disabled={drafting} onClick={runDraftNow}>
                            {drafting ? 'Drafting' : 'Run draft'}
                        </Button>
                    </>
                }
            >
                <Text>This fills every team's roster right now from their draft lists. It runs once and you can't undo it, so check that every team has joined.</Text>
            </Dialog>
        </main>
    );
}

/** Countdown to the league's draft, shown at the top of the league page until it happens. */
function DraftCountdown({ at, live }: { at: Date; live: boolean }) {
    const season = useSeason();
    const [, tick] = useState(0);
    const mounted = useRef(Date.now());
    useEffect(() => {
        const id = window.setInterval(() => tick((n) => n + 1), 30_000);
        return () => window.clearInterval(id);
    }, []);
    const ms = at.getTime() - (season.now.getTime() + (Date.now() - mounted.current));
    return (
        <div className="ad-countdown" role="status">
            {ms > 0 ? (
                <>
                    {live ? 'Live draft' : 'Autodraft'} in <strong>{formatCountdown(ms)}</strong>
                    <span className="ad-countdown__when"><span className="ad-countdown__dot"> · </span>{formatLock(at)}</span>
                </>
            ) : (
                <strong>{live ? "It's draft time" : 'Autodraft running now'}</strong>
            )}
        </div>
    );
}
