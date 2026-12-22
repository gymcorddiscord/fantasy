import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CloseIcon } from 'gymcord-design-system';
import type { League } from '../lib/api';
import { loadDraftListIds } from '../lib/draftList';
import { draftedCardPending, markDraftedCardSeen } from '../lib/firstRun';
import { useSeason } from '../lib/SeasonContext';

// Teams drafted longer ago than this have moved on.
const SHOW_FOR_MS = 14 * 24 * 60 * 60 * 1000;

/** Shown once per team, the first time its player opens Lineups after the draft. */
export function DraftedCard({ memberId, league, rosterIds }: { memberId: number; league: League; rosterIds: number[] }) {
    const season = useSeason();
    const [open, setOpen] = useState(
        () =>
            league.autodraftCompletedAt !== null &&
            season.now.getTime() - new Date(league.autodraftCompletedAt).getTime() < SHOW_FOR_MS &&
            draftedCardPending(memberId)
    );
    const [top, setTop] = useState<number[] | null>(null);

    useEffect(() => {
        if (!open) return;
        markDraftedCardSeen(memberId);
        // Without the list the card still works, just without the count.
        loadDraftListIds(memberId)
            .then((ids) => setTop(ids.slice(0, league.rosterSize)))
            .catch(() => {});
    }, [open, memberId, league.rosterSize]);

    if (!open) return null;
    const got = top?.filter((id) => rosterIds.includes(id)).length ?? 0;
    return (
        <section className="drafted" aria-label="Your team is drafted">
            <button type="button" className="drafted__close" aria-label="Close" onClick={() => setOpen(false)}>
                <CloseIcon size={16} />
            </button>
            <h2>Your team is drafted</h2>
            <p>
                {top !== null && top.length > 0 && `You got ${got} of your top ${top.length}. `}
                Next, set your lineup below.
            </p>
            <Link to={`/leagues/${memberId}/draft-results`}>See draft results</Link>
        </section>
    );
}
