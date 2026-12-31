import { Link } from 'react-router-dom';
import { Button, LinkSimpleIcon } from 'gymcord-design-system';
import { LeagueMembership } from '../lib/api';
import { copyText, inviteLink, leagueLinkName } from '../lib/clipboard';
import { useToast } from './Toast';
import '../styles/lineups.css';

/** Shown where a player's own team would be, for a league host who isn't playing. */
export function HostOnlyNotice({ membership, what, invite }: { membership: LeagueMembership; what?: string; invite?: boolean }) {
    const toast = useToast();
    const code = membership.league.joinCode;
    async function copyInvite() {
        if (!code) return;
        if (await copyText(inviteLink(code))) toast(`${leagueLinkName(membership.full)} copied`, 'success');
        else toast(`Couldn't copy the link. ${membership.full ? 'League' : 'Invite'} code: ${code}`, 'warning');
    }
    const share = invite && code && (
        <Button variant={membership.full ? 'secondary' : 'primary'} icon={<LinkSimpleIcon size={18} />} onClick={copyInvite}>
            Copy {leagueLinkName(membership.full).toLowerCase()}
        </Button>
    );
    return (
        <section className="lu-empty host-only">
            <h2>You're hosting, not playing</h2>
            <p>
                {what ?? (invite && membership.full ? 'Every spot in your league is taken.' : invite ? 'Invite players to join, then each one sets up a team.' : "You don't have a team in this league.")} You can change any roster from the Trades tab.
            </p>
            <div className="host-only__actions">
                {!membership.full && share}
                <Link to={`/leagues/${membership.id}/leaderboard`} className={`gds-button gds-button--${share && !membership.full ? 'secondary' : 'primary'}`}>
                    See the teams
                </Link>
                {membership.full && share}
            </div>
        </section>
    );
}
