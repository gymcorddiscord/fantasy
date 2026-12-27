import { useState } from 'react';
import { Button, TextField } from 'gymcord-design-system';
import { Dialog } from './Dialog';
import { deleteLeague, hostToolError, OwnerLeague } from '../lib/hostTools';
import { useAuth } from '../lib/AuthContext';
import { fetchLeagueTeams } from '../lib/standings';

/** Asks for the league's name before deleting it, so it can't happen by accident. */
export function DeleteLeagueDialog({ league, teamCount, alone, owner, onClose, onDeleted }: {
    league: { id: number; name: string };
    teamCount: number;
    /** Nobody but the host is in it. */
    alone?: boolean;
    /** Set when the site owner deletes it from the Admin page, which may be someone else's league. */
    owner?: OwnerLeague & { made: string };
    onClose: () => void;
    onDeleted: () => void;
}) {
    const { user } = useAuth();
    const [typed, setTyped] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const matches = typed.trim().toLowerCase() === league.name.trim().toLowerCase();

    async function run() {
        setBusy(true);
        setError(null);
        try {
            // The page may have been open for a while.
            if (alone && (await fetchLeagueTeams(league.id)).some((t) => t.userId !== user?.id)) {
                setError('Someone just joined this league. Refresh the page to see them.');
                setBusy(false);
                return;
            }
            await deleteLeague(league.id, typed, Boolean(owner));
            onDeleted();
        } catch (e) {
            setError(hostToolError(e));
            setBusy(false);
        }
    }

    return (
        <Dialog
            open
            onClose={() => !busy && onClose()}
            title={`Delete ${league.name}?`}
            actions={
                <>
                    <Button variant="tertiary" onClick={onClose} disabled={busy}>
                        Cancel
                    </Button>
                    <Button className="btn-danger" onClick={run} disabled={busy || !matches}>
                        {busy ? 'Deleting' : 'Delete league'}
                    </Button>
                </>
            }
        >
            <div className="mt">
                {owner ? (
                    <>
                        <p>
                            {owner.mine ? 'You host this league' : owner.hostName ? `${owner.hostName} hosts this league` : 'This league has no host'}. It was made {owner.made}. Deleting it removes {teamCount === 1 ? 'the 1 team' : `all ${teamCount} teams`} for everyone
                            {owner.posted && ', and takes down its Discord post'}.
                        </p>
                        <p>
                            Nobody gets a message about it{!owner.mine && owner.hostName && ', so tell the host yourself'}. A copy is kept, but you can’t bring the league back from this page.
                        </p>
                    </>
                ) : alone ? (
                    <p>Nobody else has joined, so this only deletes the league and what you’ve set up in it. If you’ve sent anyone the invite link, it will stop working. You can’t undo this.</p>
                ) : (
                    <>
                        <p>
                            This deletes {teamCount === 1 ? 'the 1 team' : `all ${teamCount} teams`}, every roster and lineup, the standings and History, for everyone. You can’t undo it.
                        </p>
                        <p>Only want to stop hosting? Make another player the host instead: on League info, tap Manage beside their team.</p>
                    </>
                )}
                <TextField label="Type the league name to delete it" value={typed} onChange={setTyped} error={error ?? undefined} helperText={league.name} disabled={busy} />
            </div>
        </Dialog>
    );
}
