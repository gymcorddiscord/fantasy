import { api, type LeagueMembership } from '../lib/api';
import { ShareTeamDialog } from './ShareTeamDialog';

export interface ShareRosterProps {
    membership: LeagueMembership;
    onClose: () => void;
}

/** A picture of the team as it is now. */
export function ShareRosterDialog({ membership, onClose }: ShareRosterProps) {
    const { league } = membership;
    return (
        <ShareTeamDialog
            team={{ id: membership.id, name: membership.teamName, color1: membership.teamColor1, color2: membership.teamColor2 }}
            leagueName={league.name}
            poolLimit={league.poolLimit}
            countScore={league.countScore}
            rosters={() => api.rostersInLeague(league.id)}
            onClose={onClose}
        />
    );
}
