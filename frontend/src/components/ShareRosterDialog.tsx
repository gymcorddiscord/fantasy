import { useState } from 'react';
import { api, type LeagueMembership } from '../lib/api';
import { loadClubHighs } from '../lib/clubHighs';
import { imageName, ordinal } from '../lib/draftImage';
import { drawTeamReport, teamReport } from '../lib/teamReport';
import { ShareImageDialog } from './ShareImageDialog';
import { useToast } from './Toast';
import '../styles/roster.css';

export interface ShareRosterProps {
    membership: LeagueMembership;
    onClose: () => void;
}

/** A picture of the team as it is now, in the look of the finished live draft's, to see before sending it anywhere. */
export function ShareRosterDialog({ membership, onClose }: ShareRosterProps) {
    const { league } = membership;
    const toast = useToast();
    const [potential, setPotential] = useState('');

    const draw = async () => {
        const [rosters, clubHighs] = await Promise.all([api.rostersInLeague(league.id), loadClubHighs().catch(() => new Map())]);
        if (!rosters.has(membership.id)) {
            toast('Your roster is empty, so there’s no picture yet.', 'info');
            onClose();
        }
        const report = teamReport(rosters, membership.id, league.countScore, clubHighs);
        const { score, rank } = report.total;
        setPotential(score > 0 ? `scoring potential ${score.toFixed(2)}${report.ranked ? `, ${ordinal(rank)} in the league` : ''}` : 'no scoring potential yet');
        return drawTeamReport(report, { leagueName: league.name, teamName: membership.teamName, colors: [membership.teamColor1, membership.teamColor2] });
    };

    return <ShareImageDialog title="Share your team" alt={`${membership.teamName}: ${potential}.`} fileName={imageName(membership.teamName, 'roster')} draw={draw} onClose={onClose} />;
}
