import { ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, CloseIcon, TextField } from 'gymcord-design-system';
import { Dialog } from './Dialog';
import { League } from '../lib/api';
import { InactiveTeam } from '../lib/inactiveTeams';
import { handOverLeague, hostToolError, removeTeam, renameTeam } from '../lib/hostTools';
import { isPreDraft } from '../lib/predraft';
import { LeagueTeam } from '../lib/standings';
import { limitName, nameCount } from '../lib/names';
import { HostShield } from './HostBadge';
import { LineupIcon } from './LineupIcons';

type Step = 'pick' | 'rename' | 'host' | 'remove';

/** For the league host: rename another player's team, make them the host, or remove the team. */
export function ManageTeamDialog({
    league,
    team,
    gymnasts: gymnastsNow,
    removed,
    hostIsPlaying,
    membershipId,
    onClose,
    onDone
}: {
    league: League;
    team: LeagueTeam;
    /** How many gymnasts are on the team. */
    gymnasts: number;
    /** Set when the team was already removed. */
    removed: InactiveTeam['removed'];
    hostIsPlaying: boolean;
    membershipId: number;
    onClose: () => void;
    /** The pop-up stays busy until this is done. `leftLeague`: the person using this is no longer in the league. */
    onDone: (message: string, leftLeague: boolean) => void | Promise<void>;
}) {
    // The page behind reloads before this closes. The words here stay about the team as it was.
    const [gymnasts] = useState(gymnastsNow);
    const [step, setStep] = useState<Step>('pick');
    const [name, setName] = useState(team.teamName);
    const [lock, setLock] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function run(what: () => Promise<[string, boolean?]>) {
        setBusy(true);
        setError(null);
        try {
            const [message, left = false] = await what();
            await onDone(message, left);
        } catch (e) {
            setError(hostToolError(e));
            setBusy(false);
        }
    }

    const close = () => !busy && onClose();
    const back = () => {
        setError(null);
        setStep('pick');
    };
    const actions = (label: string, busyLabel: string, onClick: () => void, { danger = false, disabled = false } = {}) => (
        <>
            <Button variant="tertiary" onClick={back} disabled={busy}>
                Back
            </Button>
            <Button className={danger ? 'btn-danger' : undefined} onClick={onClick} disabled={busy || disabled}>
                {busy ? busyLabel : label}
            </Button>
        </>
    );

    if (step === 'rename') {
        return (
            <Dialog
                open
                onClose={close}
                title={`Rename ${team.teamName}`}
                actions={actions(
                    'Save name',
                    'Saving',
                    () => run(async () => {
                        await renameTeam(team.memberId, name.trim(), lock);
                        return ['Team name saved'];
                    }),
                    { disabled: !name.trim() }
                )}
            >
                <div className="mt">
                    <TextField label="Team name" value={name} onChange={(v) => { setName(limitName(v, name)); setError(null); }} error={error ?? undefined} helperText={nameCount(name)} disabled={busy} />
                    <label className="ls-check">
                        <input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} disabled={busy} />
                        Don’t let {team.ownerName} change it
                    </label>
                </div>
            </Dialog>
        );
    }

    if (step === 'host') {
        return (
            <Dialog
                open
                onClose={close}
                title={`Make ${team.ownerName} the league host?`}
                actions={actions('Make host', 'Saving', () =>
                    run(async () => {
                        const { left } = await handOverLeague(league.id, team.memberId);
                        return [`${team.ownerName} is now the league host`, left];
                    })
                )}
            >
                <div className="mt">
                    <p>
                        {team.ownerName} takes over right away: settings, trades and the invite code. {hostIsPlaying ? 'You keep your team and become a player.' : 'You don’t have a team, so you’ll leave the league.'}
                    </p>
                    <p>Only {team.ownerName} can make you the host again.</p>
                    {error && <p className="tr-error" role="alert">{error}</p>}
                </div>
            </Dialog>
        );
    }

    if (step === 'remove') {
        // The same rule as host_remove_team() in the database, except that a team can also have past lineups and no gymnasts.
        const staysListed = !isPreDraft(league) && gymnasts > 0;
        return (
            <Dialog
                open
                onClose={close}
                title={`Remove ${team.teamName}?`}
                actions={actions(
                    'Remove team',
                    'Removing',
                    () => run(async () => {
                        const { left } = await removeTeam(league.id, team.memberId);
                        return [left ? `${team.teamName} is out of the league` : `${team.teamName} was removed`];
                    }),
                    { danger: true }
                )}
            >
                <div className="mt">
                    <p>
                        {staysListed
                            ? `${gymnasts === 1 ? 'Its 1 gymnast goes' : `Its ${gymnasts} gymnasts go`} back to the draft pool. The team keeps its past scores, marked Removed.`
                            : `${team.ownerName} is taken out of the league and can’t rejoin unless you allow it.`}
                    </p>
                    <p>
                        {staysListed
                            ? 'You can bring it back from the Host tab in Trades, with any gymnasts nobody else has picked up.'
                            : 'To let them rejoin, go to the Host tab in Trades.'}
                    </p>
                    {error && <p className="tr-error" role="alert">{error}</p>}
                </div>
            </Dialog>
        );
    }

    const row = (icon: ReactNode, title: string, detail: string, to: Step) => (
        <button type="button" className="ts-host" onClick={() => setStep(to)}>
            {icon}
            <span>
                <strong>{title}</strong>
                <span>{detail}</span>
            </span>
            <span aria-hidden="true">›</span>
        </button>
    );
    return (
        <Dialog open onClose={close} title={team.teamName}>
            <div className="mt">
                <p className="ls-fine">{team.ownerName}’s team{removed && '. It was removed.'}</p>
                <div>
                    {row(<LineupIcon name="rename" size={20} />, 'Rename team', 'For a name that doesn’t belong in your league', 'rename')}
                    {!removed && row(<HostShield size={20} />, 'Make league host', 'Hand the league over to this player', 'host')}
                    {!removed && row(<CloseIcon size={20} />, 'Remove team', 'Take this team out of play', 'remove')}
                </div>
                {removed && (
                    <Link to={`/leagues/${membershipId}/trades?tab=host`} className="gds-button gds-button--secondary">
                        Bring back on the Host tab
                    </Link>
                )}
            </div>
        </Dialog>
    );
}
