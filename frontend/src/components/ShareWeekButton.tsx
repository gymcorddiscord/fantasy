import { useState } from 'react';
import { ShareFatIcon } from 'gymcord-design-system';
import type { LeagueMembership } from '../lib/api';
import { imageName } from '../lib/draftImage';
import { fmtScore } from '../lib/lineups';
import { fetchUpCount, fetchWeekFinished } from '../lib/playedWeek';
import { fetchLeagueTeams, fetchTeamWeeks } from '../lib/standings';
import { drawWeek, type PlayedWeek } from '../lib/weekReport';
import { ShareImageDialog } from './ShareImageDialog';

interface ShareWeekProps {
    membership: LeagueMembership;
    season: number;
    week: number;
    total: number;
    /** The week, from the page or fetched when it's time to draw. */
    load: () => PlayedWeek | Promise<PlayedWeek>;
}

/** Share on a locked week: a picture of how the team did, instead of what it could do. */
export function ShareWeekButton({ membership, season, week, total, load }: ShareWeekProps) {
    const [sharing, setSharing] = useState(false);
    const [soFar, setSoFar] = useState(false);
    return (
        <>
            <button type="button" className="rp__share" aria-label="Share your week" title="Share" onClick={() => setSharing(true)}>
                <ShareFatIcon size={20} />
            </button>
            {sharing && (
                <ShareImageDialog
                    title="Share your week"
                    alt={`${membership.teamName}, Week ${week}: ${fmtScore(total)}${soFar ? ' so far' : ''}.`}
                    fileName={imageName(membership.teamName, `week-${week}`)}
                    draw={async () => {
                        const [played, finished, upCount, teams, weeks] = await Promise.all([load(), fetchWeekFinished(season, week), fetchUpCount(membership, season, week), fetchLeagueTeams(membership.leagueId), fetchTeamWeeks(membership.leagueId, season)]);
                        setSoFar(!finished);
                        return drawWeek({ ...played, finished, upCount }, membership, teams, weeks);
                    }}
                    onClose={() => setSharing(false)}
                />
            )}
        </>
    );
}
