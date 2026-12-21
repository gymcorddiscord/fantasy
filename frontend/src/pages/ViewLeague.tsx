import { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import Sortable, { MultiDrag } from 'sortablejs';
import {
    Button,
    Card,
    CheckIcon,
    CloseIcon,
    Dialog,
    DotsSixIcon,
    GearIcon,
    Heading,
    InfoIcon,
    LinkSimpleIcon,
    LoadingIndicator,
    Text,
    Tooltip
} from 'gymcord-design-system';
import { api, Gymnast, JoinLeagueError, LeagueMembership } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { useModals } from '../lib/ModalsContext';
import { TeamIdentityStep } from '../components/TeamIdentityStep';
import { LeagueSettingsDialog } from '../components/LeagueSettingsDialog';
import { DraftListDialog, DraftListSummary } from '../components/DraftListDialog';
import { useSeason } from '../lib/SeasonContext';
import { formatCountdown, formatLock, lockAt } from '../lib/season';
import { fetchLeagueTeams, LeagueTeam } from '../lib/standings';
import { useToast } from '../components/Toast';
import { supabase } from '../lib/supabase';
import { tradeErrorMessage } from '../lib/trades';
import { Link } from 'react-router-dom';
import '../styles/league.css';
import { withHostOverride } from '../lib/hostOverride';
import { tradeRulesSummary, waiverDayLabel } from '../lib/trades';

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
    const [memberCount, setMemberCount] = useState(0);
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

    const [linkCopied, setLinkCopied] = useState(false);
    const [rulesOpen, setRulesOpen] = useState(false);
    const season = useSeason();
    const toast = useToast();
    const [teams, setTeams] = useState<LeagueTeam[]>([]);
    const [maxRoster, setMaxRoster] = useState(0);
    const [leagueSettingsOpen, setLeagueSettingsOpen] = useState(false);
    const [draftListOpen, setDraftListOpen] = useState(false);
    const [draftListVersion, setDraftListVersion] = useState(0);
    const [draftConfirm, setDraftConfirm] = useState(false);
    const [drafting, setDrafting] = useState(false);

    async function loadLeagueSide(m: LeagueMembership) {
        const [t, lr] = await Promise.all([fetchLeagueTeams(m.leagueId), api.rosterForLeague(m.leagueId)]);
        setTeams(t);
        const counts = new Map<number, number>();
        for (const r of lr) counts.set(r.leagueMemberId, (counts.get(r.leagueMemberId) ?? 0) + 1);
        setMaxRoster(Math.max(0, ...Array.from(counts.values())));
    }

    async function reloadMembership() {
        if (!membership) return;
        const m = await api.getMembershipById(membership.id);
        if (m) {
            setMembership(m);
            loadLeagueSide(m).catch(() => {});
            api.rosterForMember(m.id).then(setRosterRows);
        }
    }

    async function runDraftNow() {
        if (!membership) return;
        setDrafting(true);
        try {
            const { data, error } = await supabase.rpc('run_autodraft_now', { p_league: membership.leagueId });
            if (error) throw error;
            toast(`Draft done: ${data} picks made`, 'success');
            setDraftConfirm(false);
            await reloadMembership();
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

    function openSettings() {
        if (!membership) return;
        setEditTeamName(membership.teamName);
        setEditColors([membership.teamColor1, membership.teamColor2].filter((c): c is string => Boolean(c)));
        setEditError(null);
        setSettingsOpen(true);
    }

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
            navigate('/home');
        } catch {
            setLeaving(false);
        }
    }

    function copyInviteLink() {
        if (!membership) return;
        const url = `${window.location.origin}${import.meta.env.BASE_URL}#/join/${membership.league.joinCode}`;
        navigator.clipboard.writeText(url);
        setLinkCopied(true);
        setTimeout(() => setLinkCopied(false), 2000);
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
    const canAdd = !rostersLocked || (league.tradeMode === 'no_trades' && league.lateRosterAdds);
    const canRemove = !rostersLocked;
    const autodraftPending = league.draftStyle === 'autodraft' && !league.autodraftCompletedAt;
    const week1Lock = lockAt(season.season, 1);

    return (
        <main className="page">
            <div className="roster-page">
                <div className="league-summary league-summary--bare">
                    {autodraftPending ? (
                        <button type="button" className="gds-button gds-button--primary" onClick={() => setDraftListOpen(true)}>
                            Edit my draft list
                        </button>
                    ) : canAdd ? (
                        <button
                            type="button"
                            className={`gds-button gds-button--${rosterRows.length >= league.rosterSize ? 'secondary' : 'primary'}`}
                            onClick={() => openRoster(membership.id)}
                            disabled={rosterRows.length >= league.rosterSize && rostersLocked}
                        >
                            Build Your Roster ({rosterRows.length}/{league.rosterSize})
                        </button>
                    ) : (
                        <Link to={`/leagues/${membership.id}/trades`} className="gds-button gds-button--secondary">
                            {league.tradeMode === 'waiver' ? 'Change roster with a waiver claim' : 'Request a trade'}
                        </Link>
                    )}
                    <div className="league-summary__icon-actions">
                        <Tooltip side="bottom" content={linkCopied ? 'Copied!' : 'Copy invite link'}>
                            <button type="button" className="gear-button" aria-label="Copy invite link" onClick={copyInviteLink}>
                                {linkCopied ? <CheckIcon size={18} /> : <LinkSimpleIcon size={18} />}
                            </button>
                        </Tooltip>
                        <Tooltip
                            side="left"
                            content={`${memberCount} team${memberCount === 1 ? '' : 's'} · ${membership.league.upCount} up, ${membership.league.countScore} count · ${tradeRulesSummary(membership.league)} · Preseason`}
                        >
                            <button
                                type="button"
                                className={`gear-button${rulesOpen ? ' gear-button--on' : ''}`}
                                aria-label="League rules"
                                aria-expanded={rulesOpen}
                                onClick={() => setRulesOpen((o) => !o)}
                            >
                                <InfoIcon size={18} />
                            </button>
                        </Tooltip>
                        <Tooltip side="bottom" content="Team settings">
                            <button type="button" className="gear-button" aria-label="Team settings" onClick={openSettings}>
                                <GearIcon size={20} />
                            </button>
                        </Tooltip>
                    </div>
                </div>

                {rulesOpen && (
                    <p className="league-summary__rules" role="status">
                        {`${memberCount} team${memberCount === 1 ? '' : 's'} · ${membership.league.upCount} up, ${membership.league.countScore} count · ${tradeRulesSummary(membership.league)}`}
                    </p>
                )}
                {autodraftPending ? (
                    <DraftListSummary
                        key={draftListVersion}
                        memberId={membership.id}
                        rosterSize={league.rosterSize}
                        onEdit={() => setDraftListOpen(true)}
                    />
                ) : (
                <Card elevation="raised">
                    <div className="wizard-panel">
                        <Heading level={3}>
                            Your Roster ({rosterRows.length}/{membership.league.rosterSize})
                        </Heading>
                        {rosterRows.length === 0 ? (
                            <Text tone="tertiary">No gymnasts added yet.</Text>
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
                                                    <span
                                                        className="roster-table__handle"
                                                        aria-label={`Drag to reorder ${row.gymnast.firstName} ${row.gymnast.lastName}`}
                                                    >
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
                                </table>
                            </div>
                        )}
                    </div>
                </Card>
                )}

                <section className="lg-panel" aria-label="League">
                    <div className="lg-panel__head">
                        <div>
                            <span className="lg-kicker">League</span>
                            <h2 className="lg-title">{league.name}</h2>
                        </div>
                        {isCommish && (
                            <Button variant="secondary" icon={<GearIcon size={16} />} onClick={() => setLeagueSettingsOpen(true)}>
                                League settings
                            </Button>
                        )}
                    </div>
                    <dl className="lg-facts">
                        <div>
                            <dt>Format</dt>
                            <dd>
                                {league.rosterSize} gymnasts · {league.upCount} up · {league.countScore} count
                            </dd>
                        </div>
                        <div>
                            <dt>Teams</dt>
                            <dd>{memberCount}</dd>
                        </div>
                        <div>
                            <dt>Roster moves</dt>
                            <dd>
                                {league.tradeMode === 'waiver'
                                    ? `Waiver wire, ${waiverDayLabel(league.waiverProcessDay)}`
                                    : league.lateRosterAdds
                                      ? 'Host-approved trades (open spots can be filled)'
                                      : 'Host-approved trades'}
                            </dd>
                        </div>
                        <div>
                            <dt>Rosters</dt>
                            <dd>{rostersLocked ? 'Locked since Week 1' : `Open until ${formatLock(week1Lock)}`}</dd>
                        </div>
                        {league.otherTradeRules && (
                            <div className="lg-facts__wide">
                                <dt>House rules</dt>
                                <dd>{league.otherTradeRules}</dd>
                            </div>
                        )}
                    </dl>

                    {league.draftStyle === 'autodraft' && (
                        <div className="lg-draft">
                            <div>
                                <span className="lg-kicker">Autodraft</span>
                                {league.autodraftCompletedAt ? (
                                    <p>The draft is done. Rosters were filled in turn order.</p>
                                ) : league.autodraftStartAt ? (
                                    <p>
                                        Runs {formatLock(new Date(league.autodraftStartAt))}
                                        {new Date(league.autodraftStartAt).getTime() > season.now.getTime() &&
                                            ` · in ${formatCountdown(new Date(league.autodraftStartAt).getTime() - season.now.getTime())}`}
                                        . Teams take turns picking from their own draft lists. If a list runs out, the best available gymnast by season average is picked.
                                    </p>
                                ) : (
                                    <p>No draft time set yet.</p>
                                )}
                            </div>
                            {autodraftPending && (
                                <div className="lg-draft__actions">
                                    {isCommish && (
                                        <Button variant="secondary" onClick={() => setDraftConfirm(true)}>
                                            Run draft now
                                        </Button>
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                    {teams.length > 0 && (
                        <ol className="lg-teams">
                            {teams.map((t) => (
                                <li key={t.memberId} className={t.memberId === membership.id ? 'lg-teams--you' : undefined}>
                                    <span className="lg-teams__swatch" style={{ background: `linear-gradient(135deg, ${t.color1 ?? '#555'} 50%, ${t.color2 ?? t.color1 ?? '#555'} 50%)` }} />
                                    <span className="lg-teams__name">{t.teamName}</span>
                                    <span className="lg-teams__owner">
                                        {t.ownerName}
                                        {t.userId === league.commissionerId && ' · league host'}
                                    </span>
                                </li>
                            ))}
                        </ol>
                    )}
                </section>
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
                    maxRoster={maxRoster}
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
                <Text>Every team's roster is filled right now from their draft lists, in draft order. It runs once and can't be undone.</Text>
            </Dialog>
        </main>
    );
}
