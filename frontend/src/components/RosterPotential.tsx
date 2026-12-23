import { useState } from 'react';
import { ShareFatIcon } from 'gymcord-design-system';
import type { Gymnast, LeagueMembership } from '../lib/api';
import { drawDraftImage, imageName } from '../lib/draftImage';
import { EVENTS, EVENT_SHORT } from '../lib/lineups';
import { ScoringPotential, teamPotential } from './ScoringPotential';
import { ShareImageDialog } from './ShareImageDialog';

/** Above the roster on phones and tablets, beside it on computers. */
const STACKED = '(max-width: 960px)';
const points = (v: number) => (v > 0 ? v.toFixed(2) : '–');

/** What your roster could score in a week, and Share for a picture of the whole team. Where it sits above the roster, it starts closed. */
export function RosterPotential({ membership, gymnasts }: { membership: LeagueMembership; gymnasts: Gymnast[] }) {
    const { league } = membership;
    const [open, setOpen] = useState(() => !window.matchMedia(STACKED).matches);
    const [sharing, setSharing] = useState(false);
    const { events, total } = teamPotential(gymnasts, league.countScore);

    const draw = () =>
        drawDraftImage({
            leagueName: league.name,
            teamName: membership.teamName,
            colors: [membership.teamColor1, membership.teamColor2],
            total: { score: points(total) },
            highlights: [],
            events: EVENTS.map((e) => ({ name: EVENT_SHORT[e], score: points(events[e].score), gymnasts: [] })),
            roster: gymnasts.map((g) => ({ name: `${g.firstName} ${g.lastName}`, team: g.team }))
        });

    return (
        <div className="rp">
            <div className="rp__top">
                <button type="button" className="rp__toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
                    <span>Scoring potential</span> <strong>{points(total)}</strong>
                </button>
                <button type="button" className="rp__share" aria-label="Share your roster" title="Share" onClick={() => setSharing(true)}>
                    <ShareFatIcon size={20} />
                </button>
            </div>
            {open && (
                <div className="rp__body">
                    <ScoringPotential gymnasts={gymnasts} upCount={league.upCount} countScore={league.countScore} />
                    <p className="tr-fine">Those averages are in bold on your roster.</p>
                </div>
            )}
            {sharing && <ShareImageDialog title="Share your roster" alt={`${membership.teamName}: ${gymnasts.length} gymnasts with their schools. Scoring potential ${points(total)}.`} fileName={imageName(membership.teamName, 'roster')} draw={draw} onClose={() => setSharing(false)} />}
        </div>
    );
}
