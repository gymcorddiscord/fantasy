import { useState } from 'react';
import type { Gymnast, LeagueMembership } from '../lib/api';
import { teamPotential } from '../lib/potential';
import { points, ScoringPotential, usePotentialChoice } from './ScoringPotential';
import { ShareRosterButton } from './ShareRosterButton';

/** Above the roster on phones and tablets, beside it on computers. */
const STACKED = '(max-width: 960px)';

/** What your roster could score in a week, and Share for a picture of the team. Where it sits above the roster, it starts closed. */
export function RosterPotential({ membership, gymnasts }: { membership: LeagueMembership; gymnasts: Gymnast[] }) {
    const { league } = membership;
    const [open, setOpen] = useState(() => !window.matchMedia(STACKED).matches);
    const choice = usePotentialChoice(league.poolLimit, gymnasts);
    const { total } = teamPotential(gymnasts, league.countScore, choice.scores);

    return (
        <div className="rp">
            <div className="rp__top">
                <button type="button" className="rp__toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
                    <span>Scoring potential</span> <strong>{points(total)}</strong>
                </button>
                <ShareRosterButton membership={membership} />
            </div>
            {open && (
                <div className="rp__body">
                    <ScoringPotential gymnasts={gymnasts} upCount={league.upCount} countScore={league.countScore} choice={choice} />
                </div>
            )}
        </div>
    );
}
