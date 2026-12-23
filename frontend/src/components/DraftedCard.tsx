import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CloseIcon } from 'gymcord-design-system';
import type { League } from '../lib/api';
import { loadDraftListIds } from '../lib/draftList';
import { groupLabel, leagueGroups } from '../lib/groups';
import { useSeason } from '../lib/SeasonContext';
import { markTipSeen, tipSeen } from '../lib/seenTips';
import { fetchLeagueTeams } from '../lib/standings';

// Teams drafted longer ago than this have moved on.
const SHOW_FOR_MS = 14 * 24 * 60 * 60 * 1000;

/** Shown on Lineups after the draft until its player closes it. Then it's gone for good, on every device. */
export function DraftedCard({ memberId, league, rosterIds }: { memberId: number; league: League; rosterIds: number[] }) {
    const season = useSeason();
    const [open, setOpen] = useState(
        () =>
            league.autodraftCompletedAt !== null &&
            season.now.getTime() - new Date(league.autodraftCompletedAt).getTime() < SHOW_FOR_MS &&
            !tipSeen(`drafted:${memberId}`)
    );
    const [top, setTop] = useState<number[] | null>(null);
    /** Your partner or side, which may have been drawn when the draft started. */
    const [withWhom, setWithWhom] = useState<string | null>(null);

    useEffect(() => {
        if (!open) return;
        // Without the list the card still works, just without the count.
        loadDraftListIds(memberId)
            .then((ids) => setTop(ids.slice(0, league.rosterSize)))
            .catch(() => {});
        if (league.format !== 'solo') {
            fetchLeagueTeams(league.id)
                .then((teams) => {
                    const label = groupLabel(leagueGroups(league, teams), teams, memberId);
                    if (label) setWithWhom(league.format === 'duel' ? `Your partner is ${label.replace(/^with /, '')}.` : `You’re on ${label}.`);
                })
                .catch(() => {});
        }
    }, [open, memberId, league]);

    function close() {
        markTipSeen(`drafted:${memberId}`);
        setOpen(false);
    }

    if (!open) return null;
    const got = top?.filter((id) => rosterIds.includes(id)).length ?? 0;
    return (
        <section className="drafted" aria-label="Your team is drafted">
            <button type="button" className="drafted__close" aria-label="Close" onClick={close}>
                <CloseIcon />
            </button>
            <h2>Your team is drafted</h2>
            {withWhom && <p>{withWhom}</p>}
            <p>
                {top !== null && top.length > 0 && `You got ${got} of your top ${top.length}. `}
                Next, set your lineup below.
            </p>
            <Link to={`/leagues/${memberId}/draft-results`}>See draft results</Link>
        </section>
    );
}
