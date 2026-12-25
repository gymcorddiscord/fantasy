import { syncDiscord } from '../lib/discord';
import { announceLeaguesChanged } from '../lib/firstRun';
import { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Button, Card, Heading, LoadingIndicator, Text, TextField } from 'gymcord-design-system';
import { api, InvitedLeague, LeagueMembership, JoinLeagueError } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { setPendingJoinCode } from '../lib/pendingJoin';
import { useModals } from '../lib/ModalsContext';
import { StepIndicator } from '../components/StepIndicator';
import { TeamIdentityStep } from '../components/TeamIdentityStep';
import { LeagueBadge } from '../components/LeagueBadge';
import { TeamBadge } from '../components/TeamBadge';
import { useToast } from '../components/Toast';
import { useSeason } from '../lib/SeasonContext';
import { formatIn, formatLock } from '../lib/season';
import { hidesStats } from '../lib/hardMode';
import { isPreDraft } from '../lib/predraft';
import { mostTeams, oneEach, poolLabel } from '../lib/draftPool';
import { SeePoolList } from '../components/PoolList';
import { fetchLeagueTeams, LeagueTeam } from '../lib/standings';
import { formatSummary, openPartnerLink, sideLabels } from '../lib/groups';
import { PartnerPicker, SidePicker } from '../components/GroupSetup';
import { firstSwatches, markOn } from '../lib/teamColors';
import { tradeErrorMessage, tradeRulesSummary } from '../lib/trades';
import { LoginHelp } from '../components/LoginHelp';

const BAD_CODE = "We can't find a league with that code. Check it with your league host.";

type Step = 'code' | 'team' | 'group' | 'welcome';

// Accepts either a bare code or a full ".../join/:code" link (including the
// app's own hash-routed URLs) — pulls just the code segment out either way.
function parseJoinCode(input: string): string {
    const trimmed = input.trim();
    const marker = '/join/';
    const idx = trimmed.toLowerCase().lastIndexOf(marker);
    if (idx === -1) return trimmed;
    return trimmed.slice(idx + marker.length).split(/[/?#]/)[0];
}

/** Two colors to start with, one light and one dark, so joining takes a name and one tap. They can still change them. */
function startingColors(): string[] {
    const all = firstSwatches([]).map((s) => s.hex);
    const light = all.filter((hex) => markOn(hex) === '#14141f');
    const dark = all.filter((hex) => !light.includes(hex));
    const any = (from: string[]) => from[Math.floor(Math.random() * from.length)];
    return [any(light), any(dark)];
}

export function JoinLeague() {
    const { code: codeParam } = useParams<{ code: string }>();
    const navigate = useNavigate();
    const { user, signInWithDiscord } = useAuth();
    const { openRoster, openCreateLeague } = useModals();
    const toast = useToast();
    const season = useSeason();

    const [step, setStep] = useState<Step>('code');
    useEffect(() => {
        window.scrollTo(0, 0);
    }, [step]);
    const [code, setCode] = useState(codeParam ?? '');
    const [codeError, setCodeError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);

    const [league, setLeague] = useState<InvitedLeague | null>(null);
    const [memberCount, setMemberCount] = useState<number | null>(null);

    const [teamName, setTeamName] = useState('');
    const [teamNameError, setTeamNameError] = useState<string | null>(null);
    const [colors, setColors] = useState<string[]>([]);

    // Versus: everyone picks a side here. Duel: they can ask someone who's free, unless a partner's link brought them.
    const [leagueTeams, setLeagueTeams] = useState<LeagueTeam[]>([]);
    const [groupError, setGroupError] = useState<string | null>(null);
    const versus = league?.format === 'versus';
    const free = leagueTeams.filter((t) => t.group === null);
    const invitedBy = free.find((t) => t.memberId === league?.partner);
    const picksGroup = league?.placedBy === 'players' && (versus || (league.format === 'duel' && !invitedBy && free.length > 0));
    const [side, setSide] = useState<number | null>(null);
    const [partner, setPartner] = useState<number | null>(null);
    const asked = free.find((t) => t.memberId === partner);
    const [membership, setMembership] = useState<LeagueMembership | null>(null);
    // Keeps up while someone thinks of a team name.
    const opened = useRef(Date.now());
    const [, tick] = useState(0);
    useEffect(() => {
        const id = window.setInterval(() => tick((n) => n + 1), 30_000);
        return () => window.clearInterval(id);
    }, []);
    const startsIn = league?.autodraftStartAt ? formatIn(new Date(league.autodraftStartAt).getTime() - season.now.getTime() - (Date.now() - opened.current)) : '';
    const draftName = league?.draftStyle === 'live' ? 'Live draft' : 'Autodraft';

    // Someone who opens an invite link has already given us the code. Signed
    // in, they go straight to the league preview; signed out, they see which
    // league it is and a button to log in.
    const [invitedTo, setInvitedTo] = useState<string | null>(null);
    const checkedLink = useRef<string | null>(null);
    useEffect(() => {
        if (!codeParam || checkedLink.current === codeParam) return;
        checkedLink.current = codeParam;
        setCode(codeParam);
        if (user) {
            handleContinue(codeParam);
            return;
        }
        api.getLeagueByCode(parseJoinCode(codeParam))
            .then((found) => {
                if (found) setInvitedTo(found.name);
                else setCodeError(BAD_CODE);
            })
            .catch(() => {});
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [codeParam, user]);

    async function handleContinue(input: string = code) {
        const parsed = parseJoinCode(input);
        if (!parsed) return;

        if (!user) {
            setPendingJoinCode(parsed);
            await signInWithDiscord();
            return;
        }

        setSubmitting(true);
        setCodeError(null);
        try {
            const found = await api.getLeagueByCode(parsed);
            if (!found) {
                setCodeError(BAD_CODE);
                return;
            }
            // First, so the link brings players back to a league that's full.
            const existing = await api.getMembership(found.id);
            if (existing) {
                // Someone who's in the league already can still say yes to a partner's link.
                if (found.partner && found.partner !== existing.id) {
                    const problem = await openPartnerLink(parsed).then(() => null, tradeErrorMessage);
                    toast(problem ?? 'You have a partner', problem ? 'warning' : 'success');
                } else if (!isPreDraft(found)) toast(`You're already in ${found.name}`);
                announceLeaguesChanged(existing);
                navigate(`/leagues/${existing.id}`);
                return;
            }
            // A league with a small draft pool has room for fewer teams.
            const [count, most] = await Promise.all([api.leagueMemberCount(found.id), mostTeams(found)]);
            if (found.poolLimit) found.maxTeams = Math.min(found.maxTeams ?? most, most);
            if (count >= (found.maxTeams ?? most)) {
                setCodeError(`${found.name} is full. Ask the league host if a spot opens up.`);
                return;
            }
            setLeagueTeams(found.format !== 'solo' ? await fetchLeagueTeams(found.id) : []);
            setLeague(found);
            setMemberCount(count);
            setColors((c) => (c.length === 2 ? c : startingColors()));
            setStep('team');
        } catch {
            setCodeError("Couldn't check that code. Try again.");
        } finally {
            setSubmitting(false);
        }
    }

    async function handleConfirmAndJoin() {
        if (!league) return;
        const trimmedName = teamName.trim();
        if (!trimmedName || colors.length !== 2) return;

        setSubmitting(true);
        setTeamNameError(null);
        setGroupError(null);
        try {
            const result = await api.joinLeague(parseJoinCode(code), trimmedName, colors[0], colors[1], { side, ask: partner });
            announceLeaguesChanged(result);
            syncDiscord(league.id);
            // The Draft tab greets them, and shows how it works if they're new.
            if (league.draftStyle === 'live' && isPreDraft(league)) {
                navigate(`/leagues/${result.id}`, { replace: true, state: { joined: true } });
                return;
            }
            setMembership(result);
            setStep('welcome');
        } catch (err) {
            if (err instanceof JoinLeagueError && err.reason === 'side_full') {
                setGroupError(err.message);
                setSide(null);
                fetchLeagueTeams(league.id).then(setLeagueTeams, () => {});
                return;
            }
            // The other problems are about the team, and show beside its name.
            setStep('team');
            if (err instanceof JoinLeagueError) {
                setTeamNameError(err.message);
            } else {
                setTeamNameError("Couldn't join the league. Try again.");
            }
        } finally {
            setSubmitting(false);
        }
    }

    if (step === 'code') {
        return (
            <main className="page-narrow">
                <Card elevation="raised">
                    <div className="wizard-panel">
                        <Heading level={2}>{invitedTo ? `Join ${invitedTo}` : 'Join a league'}</Heading>
                        <TextField
                            label="Invite link or code"
                            placeholder="Paste it here"
                            value={code}
                            onChange={(v) => {
                                setCode(v);
                                setCodeError(null);
                            }}
                            error={codeError ?? undefined}
                            helperText={!user ? "Next, you'll log in with Discord." : undefined}
                            disabled={submitting}
                        />
                        <div className="wizard-footer wizard-footer--anchored">
                            {user ? (
                                <Button variant="tertiary" onClick={openCreateLeague} disabled={submitting}>
                                    Start a league
                                </Button>
                            ) : (
                                <Button variant="tertiary" onClick={() => navigate('/')} disabled={submitting}>
                                    Cancel
                                </Button>
                            )}
                            <Button onClick={() => handleContinue()} disabled={!code.trim() || submitting}>
                                {submitting ? 'Checking' : user ? 'Next →' : 'Log in with Discord'}
                            </Button>
                        </div>
                        {!user && <LoginHelp />}
                    </div>
                </Card>
            </main>
        );
    }

    if (step === 'team' && league) {
        return (
            <main className="page-narrow">
                <Card elevation="raised">
                    <div className="wizard-panel join-team">
                        {picksGroup && <StepIndicator label="Join a league" step={1} count={2} />}
                        <div className="join-head">
                            {/* In the colors they pick below. */}
                            <span className="join-head__icon">
                                <LeagueBadge icon={league.leagueIcon} color1={colors[0] ?? null} color2={colors[1] ?? null} size="md" />
                            </span>
                            <Heading level={2}>Join {league.name}</Heading>
                        </div>
                        <dl className="league-preview">
                            <div>
                                <dt>Draft</dt>
                                <dd>
                                    {league.placeholders
                                        ? 'Already done, and rosters are locked. Ask the league host to add your gymnasts.'
                                        : league.draftStyle === 'previously_drafted'
                                        ? `Held outside this site. You add your ${league.rosterSize} gymnasts after the draft.`
                                        : league.autodraftCompletedAt
                                          ? 'The draft is already done.'
                                          : league.autodraftStartAt
                                            ? `${draftName}, ${formatLock(new Date(league.autodraftStartAt))}${startsIn && ` (${startsIn.replaceAll(' ', '\u00a0')})`}`
                                            : `${draftName}, time not set yet`}
                                </dd>
                            </div>
                            <div>
                                <dt>Teams</dt>
                                <dd>{league.maxTeams ? `${memberCount} of ${league.maxTeams}` : memberCount}</dd>
                            </div>
                            {league.format !== 'solo' && (
                                <div>
                                    <dt>Format</dt>
                                    <dd>{invitedBy ? `Duel: teams of two. You’ll be partners with ${invitedBy.ownerName}, and your scores add up.` : formatSummary(league)}</dd>
                                </div>
                            )}
                        </dl>
                        <details className="join-rules">
                            <summary>Scoring and rules</summary>
                            <dl className="league-preview">
                            <div>
                                <dt>Scoring</dt>
                                <dd>
                                    Put up to {league.upCount} gymnasts on each event every week. The best {league.countScore} scores count.
                                </dd>
                            </div>
                            {hidesStats(league) && (
                                <div>
                                    <dt>Hard mode</dt>
                                    <dd>Gymnasts’ stats are hidden until the draft ends</dd>
                                </div>
                            )}
                            {league.poolLimit && (
                                <div>
                                    <dt>Draft pool</dt>
                                    <dd>{poolLabel(league.poolLimit)}{oneEach(league.poolLimit) ? ' on each team' : ''}. <SeePoolList limit={league.poolLimit} /></dd>
                                </div>
                            )}
                            <div>
                                <dt>Roster changes</dt>
                                <dd>{tradeRulesSummary(league)}</dd>
                            </div>
                            </dl>
                        </details>
                        <TeamIdentityStep
                            teamName={teamName}
                            onTeamNameChange={(v) => {
                                setTeamName(v);
                                setTeamNameError(null);
                            }}
                            colors={colors}
                            onColorsChange={setColors}
                            leagueIcon={league.leagueIcon}
                            teamNameError={teamNameError}
                            disabled={submitting}
                            hideHeading
                            compact
                        />
                        <div className="wizard-footer wizard-footer--anchored">
                            {!codeParam && (
                                <Button variant="tertiary" onClick={() => setStep('code')} disabled={submitting}>
                                    ← Back
                                </Button>
                            )}
                            <Button className="join-go" onClick={picksGroup ? () => setStep('group') : handleConfirmAndJoin} disabled={!teamName.trim() || colors.length !== 2 || submitting}>
                                {picksGroup ? (versus ? 'Next: pick a side →' : 'Next: find a partner →') : submitting ? 'Joining' : 'Join league'}
                            </Button>
                        </div>
                    </div>
                </Card>
            </main>
        );
    }

    if (step === 'group' && league) {
        return (
            <main className="page-narrow">
                <Card elevation="raised">
                    <div className="wizard-panel">
                        <StepIndicator label="Join a league" step={2} count={2} />
                        <Heading level={2}>{versus ? 'Pick your side' : 'Find a partner'}</Heading>
                        <Text tone="secondary">{versus ? 'Your score adds to your side’s all season.' : 'Your scores add up all season. We’ll ask them to say yes.'}</Text>
                        {versus ? (
                            <SidePicker league={league} teams={leagueTeams} value={side} onChange={setSide} />
                        ) : (
                            <PartnerPicker teams={free} value={partner} onChange={setPartner} later />
                        )}
                        {groupError && (
                            <p className="tr-error" role="alert">
                                {groupError}
                            </p>
                        )}
                        <div className="wizard-footer wizard-footer--anchored">
                            <Button variant="tertiary" onClick={() => setStep('team')} disabled={submitting}>
                                ← Back
                            </Button>
                            <Button onClick={handleConfirmAndJoin} disabled={submitting || (versus && side === null)}>
                                {submitting ? 'Joining' : asked ? `Join and ask ${asked.ownerName}` : 'Join league'}
                            </Button>
                        </div>
                    </div>
                </Card>
            </main>
        );
    }

    if (step === 'welcome' && league && membership) {
        const next = isPreDraft(league)
            ? { text: 'Next, rank the gymnasts you want so the autodraft can pick for you.', button: 'Go to my draft list', addsRoster: false }
            : league.placeholders
              ? { text: 'Rosters are locked. Ask the league host to add your gymnasts.', button: 'Go to my league', addsRoster: false }
              : league.draftStyle === 'previously_drafted' && season.phase === 'preseason'
              ? { text: 'After your league drafts, add your gymnasts here.', button: 'Add my gymnasts', addsRoster: true }
              : { text: '', button: 'Go to my league', addsRoster: false };
        return (
            <main className="page-narrow">
                <Card elevation="raised">
                    <div className="wizard-panel">
                        <Heading level={2}>You're in {league.name}</Heading>
                        <div className="welcome-team-row">
                            <TeamBadge color1={membership.teamColor1} color2={membership.teamColor2} size="md" />
                            <Text>
                                Your team is <strong>{membership.teamName}</strong>{side ? <>, on <strong>{sideLabels(league.sideNames)[side - 1]}</strong></> : null}. {invitedBy ? `You and ${invitedBy.ownerName} are partners. ` : asked ? `We asked ${asked.ownerName} to be your partner. ` : ''}{next.text}
                            </Text>
                        </div>
                        <div className="wizard-footer wizard-footer--stacked">
                            <Button
                                onClick={() => {
                                    navigate(`/leagues/${membership.id}`);
                                    if (next.addsRoster) openRoster(membership.id);
                                }}
                                style={{ width: '100%' }}
                            >
                                {next.button}
                            </Button>
                            {next.addsRoster && (
                                <Button variant="secondary" onClick={() => navigate(`/leagues/${membership.id}`)} style={{ width: '100%' }}>
                                    Do this later
                                </Button>
                            )}
                        </div>
                    </div>
                </Card>
            </main>
        );
    }

    return (
        <div className="full-page-loader">
            <LoadingIndicator />
        </div>
    );
}
