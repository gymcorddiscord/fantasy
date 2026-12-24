import { useState } from 'react';
import { ShareFatIcon } from 'gymcord-design-system';
import type { LeagueMembership } from '../lib/api';
import { imageName } from '../lib/draftImage';
import { fmtScore } from '../lib/lineups';
import { fetchLeagueTeams, fetchTeamWeeks } from '../lib/standings';
import { drawWeek, type PlayedWeek } from '../lib/weekReport';
import { ShareImageDialog } from './ShareImageDialog';

/** Share on a locked week: a picture of how the team did, instead of what it could do. */
export function ShareWeekButton({ membership, season, played }: { membership: LeagueMembership; season: number; played: PlayedWeek }) {
    const [sharing, setSharing] = useState(false);
    const { week, live, results } = played;
    return (
        <>
            <button type="button" className="rp__share" aria-label="Share your week" title="Share" onClick={() => setSharing(true)}>
                <ShareFatIcon size={20} />
            </button>
            {sharing && (
                <ShareImageDialog
                    title="Share your week"
                    alt={`${membership.teamName}, Week ${week}: ${fmtScore(results.total)}${live ? ' so far' : ''}.`}
                    fileName={imageName(membership.teamName, `week-${week}`)}
                    draw={async () => {
                        const [teams, weeks] = await Promise.all([fetchLeagueTeams(membership.leagueId), fetchTeamWeeks(membership.leagueId, season)]);
                        return drawWeek(played, membership, teams, weeks);
                    }}
                    onClose={() => setSharing(false)}
                />
            )}
        </>
    );
}
