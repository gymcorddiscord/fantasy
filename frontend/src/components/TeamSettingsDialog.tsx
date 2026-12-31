import { syncDiscord } from '../lib/discord';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, GearIcon, Heading, Text } from 'gymcord-design-system';
import { Dialog } from './Dialog';
import { api, JoinLeagueError, LeagueMembership } from '../lib/api';
import { announceLeagueLeft, announceLeaguesChanged } from '../lib/firstRun';
import { hostToolError } from '../lib/hostTools';
import { TeamIdentityStep } from './TeamIdentityStep';

/** Team name, colors and leaving the league. Hosts also get a way into the league's own settings. */
export function TeamSettingsDialog({
    membership,
    isHost,
    onClose,
    onSaved,
    onOpenLeagueSettings
}: {
    membership: LeagueMembership;
    isHost: boolean;
    onClose: () => void;
    onSaved: (m: LeagueMembership) => void;
    onOpenLeagueSettings: () => void;
}) {
    const navigate = useNavigate();
    const [name, setName] = useState(membership.teamName);
    const [colors, setColors] = useState<string[]>([membership.teamColor1, membership.teamColor2].filter((c): c is string => Boolean(c)));
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [leaveOpen, setLeaveOpen] = useState(false);
    const [leaving, setLeaving] = useState(false);
    const [leaveError, setLeaveError] = useState<string | null>(null);
    // `isHost` only says whether to offer the league's settings here.
    const hosts = membership.league.commissionerId === membership.userId;

    async function save() {
        const trimmed = name.trim();
        if (!trimmed || colors.length !== 2) return;
        setSaving(true);
        setError(null);
        try {
            const updated = await api.updateTeam(membership.id, { teamName: trimmed, teamColor1: colors[0], teamColor2: colors[1] });
            onSaved(updated);
        } catch (err) {
            setError(err instanceof JoinLeagueError ? err.message : 'Something went wrong saving your team. Please try again.');
            setSaving(false);
        }
    }

    async function leave() {
        setLeaving(true);
        setLeaveError(null);
        try {
            await api.leaveLeague(membership.id);
            syncDiscord(membership.leagueId);
            navigate('/home');
            // A host with no team stays in the league, so for them the list only changes.
            if (hosts) announceLeaguesChanged();
            else announceLeagueLeft(membership.leagueId);
        } catch (e) {
            const why = hostToolError(e);
            setLeaveError(why.startsWith('Couldn\'t save') ? 'Couldn\'t leave the league. Check your connection and try again.' : why);
            setLeaving(false);
        }
    }

    if (leaveOpen) {
        return (
            <Dialog
                open
                onClose={() => !leaving && setLeaveOpen(false)}
                title="Leave league?"
                actions={
                    <>
                        <Button variant="tertiary" onClick={() => setLeaveOpen(false)} disabled={leaving}>
                            Cancel
                        </Button>
                        <Button className="btn-danger" onClick={leave} disabled={leaving}>
                            {leaving ? 'Leaving' : 'Leave league'}
                        </Button>
                    </>
                }
            >
                <Text>
                    This removes {membership.teamName} from {membership.league.name} and puts every gymnast on your roster back in the draft
                    pool. You can't undo it.{hosts ? ' You\'ll still be the league host, so the league stays on your list.' : ` If you leave after ${membership.league.draftStyle === 'previously_drafted' ? 'Week 1 locks' : 'the draft'}, you can only rejoin if your league host lets you.`}
                </Text>
                {leaveError && <p className="tr-error" role="alert">{leaveError}</p>}
            </Dialog>
        );
    }

    return (
        <Dialog
            open
            onClose={() => !saving && onClose()}
            title="Team settings"
            actions={
                <>
                    <Button variant="tertiary" onClick={onClose} disabled={saving}>
                        Cancel
                    </Button>
                    <Button onClick={save} disabled={!name.trim() || colors.length !== 2 || saving}>
                        {saving ? 'Saving' : 'Save team'}
                    </Button>
                </>
            }
        >
            <div className="wizard-panel">
                {isHost && (
                    <button type="button" className="ts-host" onClick={onOpenLeagueSettings}>
                        <GearIcon size={18} />
                        <span>
                            <strong>League settings</strong>
                            <span>League name, icon, rules, waivers and trades</span>
                        </span>
                        <span aria-hidden="true">›</span>
                    </button>
                )}
                <Heading level={3}>Your team</Heading>
                <TeamIdentityStep
                    teamName={name}
                    onTeamNameChange={(v) => {
                        setName(v);
                        setError(null);
                    }}
                    colors={colors}
                    onColorsChange={setColors}
                    leagueIcon={membership.league.leagueIcon}
                    teamNameError={error}
                    nameLocked={membership.nameLocked && !isHost ? 'Your league host set this name. Ask them if you want to change it.' : undefined}
                    disabled={saving}
                    hideHeading
                />
                <div className="danger-zone-inline">
                    <Heading level={3}>Leave this league</Heading>
                    <Text tone="secondary">Your gymnasts go back to the draft pool for the other teams in {membership.league.name}.</Text>
                    <Button className="btn-danger" onClick={() => setLeaveOpen(true)}>
                        Leave league
                    </Button>
                </div>
            </div>
        </Dialog>
    );
}
