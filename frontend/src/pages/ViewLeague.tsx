import { spinsForTrades } from '../lib/tradeSpin';
import { AnnounceReminder } from '../components/AnnounceReminder';
import { syncDiscord } from '../lib/discord';
import { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useParams, useNavigate } from 'react-router-dom';
import {
    Button,
    Heading,
    LoadingIndicator,
    Text,
} from 'gymcord-design-system';
import { Dialog } from '../components/Dialog';
import { listless } from '../lib/roundThemes';
import { api, Gymnast, JoinLeagueError, LeagueMembership } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { useModals } from '../lib/ModalsContext';
import { TeamIdentityStep } from '../components/TeamIdentityStep';
import { LeagueSettingsDialog } from '../components/LeagueSettingsDialog';
import { DraftListDialog, DraftListSummary } from '../components/DraftListDialog';
import { GroupCard, UnevenNote } from '../components/GroupSetup';
import { RosterList } from '../components/RosterList';
import { forWheel, freshmenOnly, isLeftover } from '../lib/draftPool';
import { usePoolFor } from '../lib/otherTeams';
import { DraftedElsewhere } from '../components/DraftedElsewhere';
import { RosterPotential } from '../components/RosterPotential';
import { DraftWaiting } from '../components/DraftWaiting';
import { ShareDraftLink } from '../components/ShareDraftLink';
import { AliasesProvider, aliasGymnasts, fetchAliasPool, hasRevealAhead, type AliasPool } from '../lib/aliases';
import { hidesStats, StatsHiddenProvider } from '../lib/hardMode';
import { AliasCard } from '../components/AliasCard';
import { tipSeen } from '../lib/seenTips';
import { isPreDraft, justYou } from '../lib/predraft';
import { readyOnly } from '../lib/wheel';
import { HostOnlyNotice } from '../components/HostOnlyNotice';
import { announceLeaguesChanged } from '../lib/firstRun';
import { LoadRun, useLoad } from '../lib/refresh';
import { useSeason } from '../lib/SeasonContext';
import { formatCountdown, formatLock, now } from '../lib/season';
import { useNow } from '../lib/useNow';
import { draftIsOn } from '../lib/useSharedDraft';
import { fetchLeagueTeams, LeagueTeam } from '../lib/standings';
import { useToast } from '../components/Toast';
import { supabase } from '../lib/supabase';
import { fetchInjuryDraft, type InjuryDraft } from '../lib/injuryDraft';
import { InjuryDraftNotice } from '../components/InjuryDraftNotice';
import { noTradesLocked, placeholderCount, tradeErrorMessage } from '../lib/trades';
import { Link } from 'react-router-dom';
import '../styles/league.css';
import '../styles/trades.css';
import '../styles/live-draft.css';
import '../styles/roster.css';
import { withHostOverride } from '../lib/hostOverride';
import { hostsHere } from '../lib/roles';

interface RosterRow {
    gymnastId: number;
    gymnast: Gymnast;
}


export function ViewLeague() {
    const { membershipId } = useParams<{ membershipId: string }>();
    const navigate = useNavigate();
    const joined = Boolean((useLocation().state as { joined?: boolean } | null)?.joined);
    const { user, loading: authLoading } = useAuth();
    const { rosterMembershipId, openRoster } = useModals();

    const [membership, setMembership] = useState<LeagueMembership | null>(null);
    const [loading, setLoading] = useState(true);
    /** The league's injury draft, while it's open. */
    const [injuryDraft, setInjuryDraft] = useState<InjuryDraft | null>(null);
    const [, setMemberCount] = useState(0);
    const [rosterRows, setRosterRows] = useState<RosterRow[]>([]);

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
    const [teamsTried, setTeamsTried] = useState(false);
    const [rosterCounts, setRosterCounts] = useState<Map<number, number>>(new Map());
    const [leagueSettingsOpen, setLeagueSettingsOpen] = useState(false);
    const [draftListOpen, setDraftListOpen] = useState(false);
    const [draftListVersion, setDraftListVersion] = useState(0);
    /** In a league with aliases: all of them. */
    const [aliasPool, setAliasPool] = useState<AliasPool | null>(null);
    const aliases = useMemo(() => aliasPool && aliasGymnasts(aliasPool), [aliasPool]);
    const [draftConfirm, setDraftConfirm] = useState(false);
    const [drafting, setDrafting] = useState(false);

    async function loadLeagueSide(m: LeagueMembership, run?: LoadRun) {
        const [t, lr] = await Promise.all([fetchLeagueTeams(m.leagueId), api.rosterForLeague(m.leagueId)]);
        if (run?.stale) return;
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
        if (membership?.league.aliasMode) navigate(`/leagues/${membership.id}/reveal`);
        else if (membership?.isPlaying) navigate(`/leagues/${membership.id}/lineups`);
        else await reloadMembership();
    }

    // A page left open while the autodraft runs finds out by itself. Checks often once the draft is due,
    // now and then before that (a host can run it early), and when someone comes back to the tab.
    const waitingId = membership && membership.league.draftStyle === 'autodraft' && isPreDraft(membership.league) ? membership.id : null;
    const draftAt = membership?.league.autodraftStartAt ?? null;
    const showDraftedRef = useRef(showDrafted);
    showDraftedRef.current = showDrafted;
    useEffect(() => {
        if (waitingId === null) return;
        let stopped = false;
        let ticks = 0;
        async function check() {
            const m = await api.getMembershipById(waitingId!).catch(() => null);
            if (stopped || !m) return;
            if (isPreDraft(m.league)) {
                // The host moved the draft, so the countdown has to follow.
                if (m.league.autodraftStartAt !== draftAt) setMembership((shown) => (shown?.id === m.id ? m : shown));
                return;
            }
            stopped = true;
            showDraftedRef.current();
        }
        const timer = window.setInterval(() => {
            ticks += 1;
            const due = draftAt !== null && new Date(draftAt).getTime() <= now().getTime();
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

    useLoad(async (run) => {
        // Wait for auth to resolve — user starts out null while the session
        // loads, and checking ownership against a not-yet-loaded user would
        // bounce the page home even for its rightful owner.
        if (!membershipId || authLoading) return;
        const m = await api.getMembershipById(Number(membershipId));
        if (run.stale) return;
        if (!m || m.userId !== user?.id) {
            navigate('/home');
            return;
        }
        // The draft ran since this page loaded.
        if (run.refresh && waitingId === m.id && !isPreDraft(m.league)) return showDrafted();
        if (hasRevealAhead(m, tipSeen(`alias-reveal:${m.id}`))) return navigate(`/leagues/${m.id}/reveal`, { replace: true });
        const [count, roster, injured, on, names] = await Promise.all([
            api.leagueMemberCount(m.leagueId),
            api.rosterForMember(m.id),
            // Without it, the page still works: the database refuses changes while one is open.
            fetchInjuryDraft(m.league).catch(() => null),
            m.league.draftStyle === 'live' && isPreDraft(m.league) && !run.refresh ? draftIsOn(m.leagueId) : false,
            m.league.aliasMode && isPreDraft(m.league) ? fetchAliasPool(m.leagueId) : null
        ]);
        if (run.stale) return;
        // Straight to the draft room, in this page's place so Back doesn't return here and open it again.
        if (on) return navigate(`/leagues/${m.id}/draft`, { replace: true });
        setAliasPool(names);
        setMembership(m);
        setEditTeamName(m.teamName);
        setEditColors([m.teamColor1, m.teamColor2].filter((c): c is string => Boolean(c)));
        setMemberCount(count);
        setRosterRows(roster);
        setInjuryDraft(injured?.draft?.status === 'open' ? injured.draft : null);
        setLoading(false);
        await loadLeagueSide(m, run).catch((e) => {
            if (run.refresh) throw e;
        });
        if (!run.stale) setTeamsTried(true);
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

    /** Goes up when you change who you drafted elsewhere. */
    const [poolVersion, setPoolVersion] = useState(0);
    const ownPool = usePoolFor(membership?.league.poolLimit ?? null, membership?.leagueId, membership?.userId, poolVersion);
    const myPool = forWheel(ownPool, Boolean(membership && isPreDraft(membership.league) && readyOnly(membership.league)));

    if (loading || !membership) {
        return (
            <div className="full-page-loader">
                <LoadingIndicator />
            </div>
        );
    }

    const league = membership.league;
    const rostersLocked = season.phase !== 'preseason';
    const isCommish = withHostOverride(membership.id, hostsHere(membership, user));
    const noTrades = noTradesLocked(league, rostersLocked);
    const injuryOpen = rostersLocked ? null : injuryDraft;
    const canAdd = !injuryOpen && !league.placeholders && ((!rostersLocked && !noTrades) || (league.tradeMode === 'no_trades' && league.lateRosterAdds && !spinsForTrades(league)));
    const canRemove = !injuryOpen && !rostersLocked && !noTrades && !league.placeholders;
    const placeholders = placeholderCount(league, rosterRows.length);
    const draftPending = isPreDraft(league);
    const liveDraft = league.draftStyle === 'live';
    const gymnasts = rosterRows.map((r) => r.gymnast);
    const rosterReady = membership.isPlaying && !draftPending;

    const autodraft = !liveDraft && teams.length > 0 ? { teams: Math.max(league.maxTeams ?? 0, teams.length), upTo: (league.maxTeams ?? 0) > teams.length, rosterSize: league.rosterSize } : undefined;

    const elsewhere = isLeftover(league.poolLimit) && <DraftedElsewhere membership={membership} onChanged={() => setPoolVersion((v) => v + 1)} />;
    const draftList = (foot?: ReactNode) => (
        <AliasesProvider value={aliases}>
        <StatsHiddenProvider value={hidesStats(league)}>
            <DraftListSummary
                key={draftListVersion}
                memberId={membership.id}
                poolLimit={myPool}
                everyTeam={league.everyTeam}
                offerGymcordList
                onEdit={() => setDraftListOpen(true)}
                live={liveDraft}
                autodraft={autodraft}
                themed={league.roundThemes && !listless({ wheel: league.draftWheel, themes: league.roundThemes }) ? league : null}
                elsewhere={elsewhere}
                foot={foot}
            />
        </StatsHiddenProvider>
        </AliasesProvider>
    );

    // Your side or partner. A live draft page puts its countdown above this.
    const groupCards = league.format !== 'solo' && (
        <>
            <UnevenNote league={league} teams={teams} isHost={isCommish} />
            {/* Nothing to choose: the countdown says when you find out. */}
            {!(liveDraft && draftPending && league.placedBy === 'random' && !teams.find((t) => t.memberId === membership.id)?.group) && (
                <GroupCard league={league} teams={teams} memberId={membership.id} onChanged={reloadMembership} />
            )}
        </>
    );

    return (
        <main className="page">
            {!(liveDraft && draftPending) && groupCards}
            {injuryOpen && membership.isPlaying && <InjuryDraftNotice memberId={membership.id} draft={injuryOpen} always />}
            {draftPending && aliasPool && <AliasCard membership={membership} pool={aliasPool} />}
            <div className={`roster-page${draftPending && liveDraft ? ' draft-page draft-page--live' : draftPending && membership.isPlaying ? ' draft-page' : ''}${rosterReady ? ' roster-page--ready' : ''}`}>
                {!membership.isPlaying && (
                    <>
                        {draftPending && !liveDraft && league.autodraftStartAt && (
                            <div className="league-summary league-summary--bare">
                                <DraftCountdown at={new Date(league.autodraftStartAt)} />
                            </div>
                        )}
                        {/* Before a live draft, the countdown and the link come first, and the players are listed below. */}
                        {!(liveDraft && draftPending) && <HostOnlyNotice membership={membership} invite={season.phase === 'preseason'} />}
                    </>
                )}
                {rosterReady && (
                    <aside className="roster-side" aria-label="Your team">
                        {rosterRows.length > 0 && <RosterPotential membership={membership} gymnasts={gymnasts} />}
                        {(canRemove || injuryOpen) && rosterRows.length >= league.rosterSize && (
                            <Link to={`/leagues/${membership.id}/lineups`} className="gds-button gds-button--primary">
                                Set your Week 1 lineup
                            </Link>
                        )}
                        {!canAdd && !injuryOpen && league.tradeMode !== 'none' && (
                            <Link to={`/leagues/${membership.id}/trades`} className="gds-button gds-button--secondary">
                                {league.tradeMode === 'waiver' ? 'Go to waivers' : 'Go to trades'}
                            </Link>
                        )}
                    </aside>
                )}

                {!(liveDraft && draftPending) && <AnnounceReminder membership={membership} drafted={rosterRows.length > 0} />}
                {draftPending && !liveDraft && membership.isPlaying && (
                    <aside className="draft-side" aria-label="Draft time">
                        <p className="draft-side__kind">Autodraft{league.autodraftStartAt && new Date(league.autodraftStartAt) > season.now ? ' in' : ''}</p>
                        {league.autodraftStartAt ? <DraftCountdown at={new Date(league.autodraftStartAt)} /> : <p className="dls__sub">No draft time yet.</p>}
                        <div className="draft-side__actions">
                            {isCommish && !justYou(membership) && <ShareDraftLink league={league} full={membership.full} />}
                            {isCommish && <RunDraftNow at={league.autodraftStartAt} onClick={() => setDraftConfirm(true)} />}
                        </div>
                    </aside>
                )}
                {/* The live draft part below may open with its guide, so other tips wait for it. */}
                {liveDraft && draftPending && !teamsTried && <span data-guide-next hidden />}
                {liveDraft && draftPending && teamsTried && (
                    <DraftWaiting key={membership.id} membership={membership} teams={teams} isHost={isCommish} joined={joined} onMakeList={() => setDraftListOpen(true)} onDone={reloadMembership} list={draftList} elsewhere={elsewhere} group={<><AnnounceReminder membership={membership} />{groupCards}</>} />
                )}
                {!membership.isPlaying ? null : draftPending ? (
                    !liveDraft && draftList()
                ) : (
                    <section className={`dls${canRemove ? '' : ' dls--no-x'}`} aria-label="Your roster">
                        <div className="dls__head">
                            <h3 className="dls__title">
                                {rosterRows.length + placeholders} of {league.rosterSize} gymnasts
                            </h3>
                            {canAdd && rosterRows.length < league.rosterSize && <Button onClick={() => openRoster(membership.id)}>Add gymnasts</Button>}
                        </div>
                        {league.placeholders && (
                            <p className="dls__sub">
                                Rosters are locked.{placeholders > 0 && ` You have ${placeholders} placeholder${placeholders === 1 ? '' : 's'} for picks who aren’t on a college roster. They can’t go in lineups.`}
                            </p>
                        )}
                        {rosterRows.length === 0 ? (
                            <p className="dls__sub">No gymnasts yet.</p>
                        ) : (
                            <RosterList
                                gymnasts={gymnasts}
                                leagueId={membership.leagueId}
                                memberId={membership.id}
                                placeholders={placeholders}
                                freshmen={freshmenOnly(league.poolLimit)}
                                canRemove={canRemove}
                                onChange={(next) => setRosterRows(next.map((gymnast) => ({ gymnastId: gymnast.id, gymnast })))}
                            />
                        )}
                    </section>
                )}

                {draftPending && !membership.isPlaying && !liveDraft && (isCommish || !league.autodraftStartAt) && (
                    <section className="lg-panel" aria-label="Draft">
                        <div className="lg-draft">
                            <div>
                                <span className="lg-kicker">Autodraft</span>
                                <p>{!league.autodraftStartAt ? "The league host hasn't set a draft time yet." : 'All draft lists already done? You can start the draft early.'}</p>
                            </div>
                            {isCommish && (
                                <div className="lg-draft__actions">
                                    <RunDraftNow at={league.autodraftStartAt} onClick={() => setDraftConfirm(true)} />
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
                    {!isCommish && ` If you leave after ${league.draftStyle === 'previously_drafted' ? 'Week 1 locks' : 'the draft'}, you can only rejoin if your league host lets you.`}
                </Text>
            </Dialog>
            {leagueSettingsOpen && (
                <LeagueSettingsDialog
                    league={league}
                    teams={teams}
                    rosterCounts={rosterCounts}
                    onDelete={() => navigate(`/leagues/${membership.id}/info?settings=delete`)}
                    onClose={() => setLeagueSettingsOpen(false)}
                    onAliases={() => {
                        setLeagueSettingsOpen(false);
                        navigate(`/leagues/${membership.id}/aliases`);
                    }}
                    onSaved={() => {
                        syncDiscord(league.id);
                        setLeagueSettingsOpen(false);
                        toast('League settings saved', 'success');
                        reloadMembership();
                    }}
                />
            )}
            {draftListOpen && (
                <AliasesProvider value={aliases}>
                <StatsHiddenProvider value={hidesStats(league)}>
                <DraftListDialog
                    memberId={membership.id}
                    leagueId={membership.leagueId}
                    rosterSize={league.rosterSize}
                    poolLimit={myPool}
                    everyTeam={league.everyTeam}
                    offerGymcordList
                    autodraft={autodraft}
                    onClose={() => {
                        setDraftListOpen(false);
                        setDraftListVersion((v) => v + 1);
                    }}
                />
                </StatsHiddenProvider>
                </AliasesProvider>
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

/** Runs the autodraft early, which can't be undone. A quiet link until the last 10 minutes, when everyone's likely here. */
function RunDraftNow({ at, onClick }: { at?: string | null; onClick: () => void }) {
    const now = useNow(10_000);
    if (at && new Date(at).getTime() - now > 10 * 60_000) {
        return (
            <button type="button" className="dl-link" onClick={onClick}>
                Run draft now
            </button>
        );
    }
    return (
        <Button variant="secondary" onClick={onClick}>
            Run draft now
        </Button>
    );
}

/** Countdown to the league's autodraft, shown at the top of the league page until it happens. */
function DraftCountdown({ at }: { at: Date }) {
    const ms = at.getTime() - useNow();
    return (
        <div className="ad-countdown" role="status">
            {ms > 0 ? (
                <>
                    Autodraft in <strong>{formatCountdown(ms)}</strong>
                    <span className="ad-countdown__when"><span className="ad-countdown__dot"> · </span>{formatLock(at)}</span>
                </>
            ) : (
                <strong>Autodraft running now</strong>
            )}
        </div>
    );
}
