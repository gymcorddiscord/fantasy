import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRightIcon } from 'gymcord-design-system';
import type { LeagueMembership } from '../lib/api';
import { ordinal } from '../lib/draftImage';
import { fmtScore } from '../lib/lineups';
import { loadPlayedWeek, type WeekScore } from '../lib/playedWeek';
import { markTipSeen } from '../lib/seenTips';
import { ThinCloseIcon } from './RowIcons';
import { ShareWeekButton } from './ShareWeekButton';

/** On Lineups from Monday until the next lock: how your team did last week, ready to share. Its X hides it for that week. */
export function WeekScoreCard({ membership, season, score }: { membership: LeagueMembership; season: number; score: WeekScore }) {
    const { week, total, rank, teams, finished } = score;
    const [open, setOpen] = useState(true);
    if (!open) return null;
    return (
        <section className="ws" aria-label={`Your Week ${week} score`}>
            <Link to={`/leagues/${membership.id}/lineups/${week}`} className="ws__score">
                <span className="ws__label">Your Week {week} score{finished ? '' : ' so far'}</span>
                <span className="ws__line">
                    <strong>{fmtScore(total)}</strong>
                    <span className="ws__place">
                        {rank && `${ordinal(rank)} of ${teams}`}
                        <ChevronRightIcon size={16} />
                    </span>
                </span>
            </Link>
            <ShareWeekButton membership={membership} season={season} week={week} total={total} load={() => loadPlayedWeek(membership, season, week)} />
            <button
                type="button"
                className="ws__close"
                aria-label="Close"
                onClick={() => {
                    markTipSeen(`week-score:${membership.id}-${week}`);
                    setOpen(false);
                }}
            >
                <ThinCloseIcon />
            </button>
        </section>
    );
}
