import { Link } from 'react-router-dom';
import { Button } from 'gymcord-design-system';
import { LeagueMembership } from '../lib/api';
import { copyText, inviteLink } from '../lib/clipboard';
import { useToast } from './Toast';
import '../styles/lineups.css';

/** Shown where a player's own team would be, for a league host who isn't playing. */
export function HostOnlyNotice({ membership, what, invite }: { membership: LeagueMembership; what?: string; invite?: boolean }) {
    const toast = useToast();
    const code = membership.league.joinCode;
    async function copyInvite() {
        if (!code) return;
        if (await copyText(inviteLink(code))) toast('Invite link copied', 'success');
        else toast(`Couldn't copy the link. Invite code: ${code}`, 'warning');
    }
    return (
        <section className="lu-empty host-only">
            <h2>You're hosting, not playing</h2>
            <p>
                {what ?? (invite ? 'Invite players to join, then each one sets up a team.' : "You don't have a team in this league.")} You can change any roster from the Trades tab.
            </p>
            <div className="host-only__actions">
                {invite && code && <Button onClick={copyInvite}>Copy invite link</Button>}
                <Link to={`/leagues/${membership.id}/leaderboard`} className={`gds-button gds-button--${invite && code ? 'secondary' : 'primary'}`}>
                    See the teams
                </Link>
            </div>
        </section>
    );
}
