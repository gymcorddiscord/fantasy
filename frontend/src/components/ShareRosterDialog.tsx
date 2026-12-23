import { useState } from 'react';
import { api, type Gymnast, type LeagueMembership } from '../lib/api';
import { drawDraftImage, imageName } from '../lib/draftImage';
import { EVENTS, EVENT_SHORT } from '../lib/lineups';
import { teamPotential } from './ScoringPotential';
import { ShareImageDialog } from './ShareImageDialog';
import { useToast } from './Toast';
import '../styles/roster.css';

const points = (v: number) => (v > 0 ? v.toFixed(2) : '–');

export interface ShareRosterProps {
    membership: LeagueMembership;
    gymnasts?: Gymnast[];
    onClose: () => void;
}

/** A picture of the whole team, to look at before sending it anywhere. Loads the roster itself if the page doesn't have it. */
export function ShareRosterDialog({ membership, gymnasts, onClose }: ShareRosterProps) {
    const { league } = membership;
    const toast = useToast();
    const [team, setTeam] = useState(gymnasts ?? []);

    const draw = async () => {
        const shown = gymnasts ?? (await api.rosterForMember(membership.id)).map((r) => r.gymnast);
        if (shown.length === 0) {
            toast('Your roster is empty, so there’s no picture yet.', 'info');
            onClose();
        }
        setTeam(shown);
        const { events, total } = teamPotential(shown, league.countScore);
        return drawDraftImage({
            leagueName: league.name,
            teamName: membership.teamName,
            colors: [membership.teamColor1, membership.teamColor2],
            total: { score: points(total) },
            highlights: [],
            events: EVENTS.map((e) => ({ name: EVENT_SHORT[e], score: points(events[e].score), gymnasts: [] })),
            roster: shown.map((g) => ({ name: `${g.firstName} ${g.lastName}`, team: g.team }))
        });
    };

    return (
        <ShareImageDialog
            title="Share your team"
            alt={`${membership.teamName}: ${team.length} gymnasts with their schools. Scoring potential ${points(teamPotential(team, league.countScore).total)}.`}
            fileName={imageName(membership.teamName, 'roster')}
            draw={draw}
            onClose={onClose}
        />
    );
}
