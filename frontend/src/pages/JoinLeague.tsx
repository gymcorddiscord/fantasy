import { syncDiscord } from '../lib/discord';
import { announceLeaguesChanged } from '../lib/firstRun';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Button, Card, Heading, LoadingIndicator, Text, TextField } from 'gymcord-design-system';
import { api, InvitedLeague, LeagueMembership, JoinLeagueError } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { setPendingJoinCode } from '../lib/pendingJoin';
import { useModals } from '../lib/ModalsContext';
import { StepIndicator } from '../components/StepIndicator';
import { TeamIdentityStep } from '../components/TeamIdentityStep';
import { TeamBadge } from '../components/TeamBadge';
import { useToast } from '../components/Toast';
import { useSeason } from '../lib/SeasonContext';
import { useBackCloses } from '../lib/backButton';
import { formatIn } from '../lib/season';
import { useNow } from '../lib/useNow';
import { isPreDraft } from '../lib/predraft';
import { mostTeams } from '../lib/draftPool';
import { fetchLeagueTeams, LeagueTeam } from '../lib/standings';
import { askPartner, openPartnerLink, pickSide, sideLabels } from '../lib/groups';
import { PartnerPicker, SidePicker } from '../components/GroupSetup';
import { firstSwatches, markOn } from '../lib/teamColors';
import { tradeErrorMessage } from '../lib/trades';
import { LeagueRules } from '../components/LeagueRules';
import { LoginHelp } from '../components/LoginHelp';

const BAD_CODE = "We can't find a league with that code. Check it with your league host.";

type Step = 'code' | 'full' | 'rules' | 'team' | 'group' | 'welcome';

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

/** Joins under a name made from theirs, like "Jo's team". If someone has that one, or it can't be a team name, it gets a number. */
async function joinAs(player: string, join: (teamName: string) => Promise<LeagueMembership>): Promise<LeagueMembership> {
    const mine = `${[...player].slice(0, 21).join('').trim()}’s team`;
    for (const name of [mine, `New team ${100 + Math.floor(Math.random() * 900)}`]) {
        try {
            return await join(name);
        } catch (err) {
            const taken = err instanceof JoinLeagueError && err.reason === 'team_name_taken';
            const unreadable = String((err as { message?: string } | null)?.message).includes('team_name_readable');
            if (name !== mine || !(taken || unreadable)) throw err;
        }
    }
    throw new Error('No name worked.');
}

/** The database's own words when the host has set this team's name. */
const lockedName = (err: unknown) => {
    const message = (err as { message?: string } | null)?.message;
    return message?.includes('set your team name') ? message : null;
};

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
    const [joinError, setJoinError] = useState<string | null>(null);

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
    const choosing = league?.placedBy === 'players' && league.format !== 'solo';
    // Once Week 1 locks, a side is picked while joining or not at all, and nobody can ask for a partner.
    const sideFirst = choosing && versus && season.phase !== 'preseason';
    const picksGroup = choosing && season.phase === 'preseason' && (versus || (league?.format === 'duel' && !invitedBy && free.length > 0));
    const [side, setSide] = useState<number | null>(null);
    const [partner, setPartner] = useState<number | null>(null);
    // What the league really has, once it's saved.
    const [savedSide, setSavedSide] = useState<number | null>(null);
    const [paired, setPaired] = useState(false);
    const asked = free.find((t) => t.memberId === partner);
    const [membership, setMembership] = useState<LeagueMembership | null>(null);
    // Keeps up while someone thinks of a team name.
    const time = useNow(30_000);

    // Joining waits until the last rule has been on the screen.
    const rulesEnd = useRef<HTMLSpanElement>(null);
    const [readAll, setReadAll] = useState(false);
    useLayoutEffect(() => {
        const end = rulesEnd.current;
        if (step !== 'rules' || !end) return;
        // Nothing to scroll on a tall screen. A page they come back to can still be scrolled down.
        if (end.getBoundingClientRect().bottom + window.scrollY < window.innerHeight - 70) return setReadAll(true);
        let settled: number | undefined;
        // The bottom of the screen is behind the button. The wait keeps a second tap on "Keep reading" from joining.
        const watch = new IntersectionObserver(([e]) => {
            window.clearTimeout(settled);
            if (e.isIntersecting) settled = window.setTimeout(() => setReadAll(true), 400);
        }, { rootMargin: '0px 0px -70px 0px' });
        watch.observe(end);
        return () => {
            watch.disconnect();
            window.clearTimeout(settled);
        };
    }, [step]);
    const readOn = () => window.scrollBy({ top: window.innerHeight * 0.6, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });

    // They're in the draft now, so a form mustn't make them miss it.
    const draftIn = league?.draftStyle === 'live' && !league.slowDraft && isPreDraft(league) && league.autodraftStartAt ? new Date(league.autodraftStartAt).getTime() - time : Infinity;
    const draftSoon = draftIn > 60 * 60_000 ? null : draftIn > 0 ? `The live draft starts ${formatIn(draftIn)}.` : 'It’s time for the live draft. You can finish this later.';

    // Someone who opens an invite link has already given us the code. Signed
    // in, they go straight to the league and its rules; signed out, they see
    // the main rules and a button to log in.
    const [invitedTo, setInvitedTo] = useState<InvitedLeague | null>(null);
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
                if (found) setInvitedTo(found);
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
                if (step === 'full') toast('Still full');
                setLeague(found);
                setMemberCount(count);
                setStep('full');
                return;
            }
            setLeagueTeams(found.format !== 'solo' ? await fetchLeagueTeams(found.id) : []);
            setLeague(found);
            setReadAll(false);
            setSide(null);
            setPartner(null);
            setJoinError(null);
            setMemberCount(count);
            setColors((c) => (c.length === 2 ? c : startingColors()));
            setStep('rules');
        } catch {
            setCodeError("Couldn't check that code. Try again.");
        } finally {
            setSubmitting(false);
        }
    }

    /** Saves their spot. The team gets a name of its own until they pick one. */
    async function handleJoin() {
        if (!league || !user) return;
        setSubmitting(true);
        setJoinError(null);
        try {
            const joined = await joinAs(user.displayName, (name) => api.joinLeague(parseJoinCode(code), name, colors[0], colors[1], sideFirst ? { side } : {})).catch(async (err) => {
                // They may be in anyway: the answer got lost, or they joined in another tab.
                const mine = await api.getMembership(league.id).catch(() => null);
                if (mine) return mine;
                throw err;
            });
            announceLeaguesChanged(joined);
            syncDiscord(league.id);
            setMembership(joined);
            if (sideFirst) setSavedSide(side);
            setStep('team');
        } catch (err) {
            if (err instanceof JoinLeagueError && err.reason === 'side_full') {
                setSide(null);
                fetchLeagueTeams(league.id).then(setLeagueTeams, () => {});
            }
            setJoinError(err instanceof JoinLeagueError ? err.message : "Couldn't join the league. Try again.");
        } finally {
            setSubmitting(false);
        }
    }

    async function handleSaveTeam() {
        if (!membership) return;
        setSubmitting(true);
        setTeamNameError(null);
        try {
            const saved = await api.updateTeam(membership.id, { teamName: teamName.trim() || membership.teamName, teamColor1: colors[0], teamColor2: colors[1] });
            announceLeaguesChanged(saved);
            syncDiscord(membership.leagueId); // the bot waits for their team name before it says they joined
            setMembership(saved);
            afterTeam(saved);
        } catch (err) {
            setTeamNameError(err instanceof JoinLeagueError ? err.message : lockedName(err) ?? "Couldn't save your team. Try again.");
        } finally {
            setSubmitting(false);
        }
    }

    function afterTeam(team: LeagueMembership) {
        if (picksGroup) setStep('group');
        else finish(team);
    }

    async function handleGroup() {
        if (!membership || !league) return;
        setSubmitting(true);
        setGroupError(null);
        try {
            if (versus && side !== null) {
                await pickSide(membership.id, side);
                setSavedSide(side);
            } else if (partner !== null) setPaired(await askPartner(membership.id, partner)); // true when they had asked already
            syncDiscord(league.id);
            finish(membership);
        } catch (err) {
            // Usually someone else got there first.
            setGroupError(tradeErrorMessage(err));
            setSide(null);
            setPartner(null);
            fetchLeagueTeams(league.id).then((all) => setLeagueTeams(all.filter((t) => t.memberId !== membership.id)), () => {});
        } finally {
            setSubmitting(false);
        }
    }

    function finish(team: LeagueMembership) {
        // The Draft tab greets them, and shows how it works if they're new.
        if (league?.draftStyle === 'live' && isPreDraft(league)) navigate(`/leagues/${team.id}`, { replace: true, state: { joined: true } });
        else setStep('welcome');
    }

    // Back on the browser or phone goes to their team, and keeps what they typed.
    useBackCloses(step === 'group', () => setStep('team'));

    if (step === 'code') {
        return (
            <main className="page-narrow">
                <Card elevation="raised">
                    <div className="wizard-panel">
                        <Heading level={2}>{invitedTo ? `Join ${invitedTo.name}` : 'Join a league'}</Heading>
                        {invitedTo && !user ? (
                            <LeagueRules league={invitedTo} now={time} />
                        ) : (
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
                        )}
                        <div className="wizard-footer wizard-footer--anchored">
                            {user ? (
                                <Button variant="tertiary" onClick={openCreateLeague} disabled={submitting}>
                                    Start a league
                                </Button>
                            ) : invitedTo ? null : (
                                <Button variant="tertiary" onClick={() => navigate('/')} disabled={submitting}>
                                    Cancel
                                </Button>
                            )}
                            <Button className="join-go" onClick={() => handleContinue()} disabled={!code.trim() || submitting}>
                                {submitting ? 'Checking' : user ? 'Next →' : 'Log in with Discord'}
                            </Button>
                        </div>
                        {!user && <LoginHelp />}
                    </div>
                </Card>
            </main>
        );
    }

    if (step === 'full' && league) {
        return (
            <main className="page-narrow">
                <Card elevation="raised">
                    <div className="wizard-panel">
                        <Heading level={2}>{league.name} is full</Heading>
                        <Text>{memberCount === 1 ? 'The only spot is taken.' : `All ${memberCount} spots are taken.`} If one opens up, you can join with the same link or code. The league host can tell you when.</Text>
                        <div className="wizard-footer wizard-footer--anchored">
                            <Button variant="tertiary" onClick={codeParam ? openCreateLeague : () => setStep('code')} disabled={submitting}>
                                {codeParam ? 'Start a league' : '← Back'}
                            </Button>
                            <Button variant="secondary" onClick={() => handleContinue()} disabled={submitting}>
                                {submitting ? 'Checking' : 'Check again'}
                            </Button>
                        </div>
                    </div>
                </Card>
            </main>
        );
    }

    if (step === 'rules' && league) {
        return (
            <main className="page-narrow">
                <Card elevation="raised">
                    <div className="wizard-panel">
                        <Heading level={2}>Join {league.name}</Heading>
                        <LeagueRules league={league} now={time} teams={memberCount} partnerName={invitedBy?.ownerName} />
                        {sideFirst && (
                            <>
                                <Heading level={3}>Pick your side</Heading>
                                <SidePicker league={league} teams={leagueTeams} value={side} onChange={setSide} />
                            </>
                        )}
                        <span ref={rulesEnd} className="join-end" aria-hidden="true" />
                        {joinError && (
                            <p className="tr-error" role="alert">
                                {joinError}
                            </p>
                        )}
                        <div className="wizard-footer wizard-footer--anchored">
                            {!codeParam && (
                                <Button variant="tertiary" onClick={() => setStep('code')} disabled={submitting}>
                                    ← Back
                                </Button>
                            )}
                            {readAll ? (
                                <Button className="join-go" onClick={handleJoin} disabled={submitting || (sideFirst && side === null)}>
                                    {submitting ? 'Joining' : sideFirst && side === null ? 'Pick a side to join' : 'Join league'}
                                </Button>
                            ) : (
                                <Button className="join-go" variant="secondary" onClick={readOn}>
                                    Keep reading ↓
                                </Button>
                            )}
                        </div>
                    </div>
                </Card>
            </main>
        );
    }

    if (step === 'team' && league) {
        return (
            <main className="page-narrow">
                <Card elevation="raised">
                    <div className="wizard-panel">
                        {picksGroup && <StepIndicator label="Your team" step={1} count={2} />}
                        <div className="join-saved">
                            <Heading level={2}>Your spot is saved</Heading>
                            <Text tone="secondary">You’re in {league.name} as {membership?.teamName}. Change your name and colors now, or do it later.</Text>
                            {draftSoon && <Text>{draftSoon}</Text>}
                        </div>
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
                            nameUntilThen={membership?.teamName}
                            disabled={submitting}
                            hideHeading
                        />
                        <div className="wizard-footer wizard-footer--anchored">
                            <Button variant="tertiary" onClick={() => membership && afterTeam(membership)} disabled={submitting}>
                                Do this later
                            </Button>
                            <Button onClick={handleSaveTeam} disabled={colors.length !== 2 || submitting}>
                                {submitting ? 'Saving' : picksGroup ? 'Next →' : 'Save team'}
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
                        <StepIndicator label="Your team" step={2} count={2} />
                        <Heading level={2}>{versus ? 'Pick your side' : 'Find a partner'}</Heading>
                        <Text tone="secondary">{versus ? 'Your score adds to your side’s all season.' : 'Your scores add up all season. We’ll ask them to say yes.'}</Text>
                        {draftSoon && <Text>{draftSoon}</Text>}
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
                            <Button variant="tertiary" onClick={versus ? () => membership && finish(membership) : () => setStep('team')} disabled={submitting}>
                                {versus ? 'Do this later' : '← Back'}
                            </Button>
                            <Button onClick={handleGroup} disabled={submitting || (versus && side === null)}>
                                {submitting ? 'Saving' : versus ? (side ? `Join ${sideLabels(league.sideNames)[side - 1]}` : 'Join a side') : asked ? `Ask ${asked.ownerName}` : 'Done'}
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
                        <Heading level={2}>{membership.teamName} is ready</Heading>
                        <div className="welcome-team-row">
                            <TeamBadge color1={membership.teamColor1} color2={membership.teamColor2} size="md" />
                            <Text>
                                You’re in {league.name}{savedSide ? <>, on <strong>{sideLabels(league.sideNames)[savedSide - 1]}</strong></> : null}. {invitedBy ? `You and ${invitedBy.ownerName} are partners. ` : asked && paired ? `You and ${asked.ownerName} are partners. ` : asked ? `We asked ${asked.ownerName} to be your partner. ` : ''}{next.text}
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
