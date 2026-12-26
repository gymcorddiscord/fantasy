import type { League } from '../lib/api';
import { draftDayTime } from '../lib/predraft';
import { useSeason } from '../lib/SeasonContext';

/** When a league drafts, at the end of its row in the league switcher. The spaces are for screen readers. */
export function DraftWhen({ league }: { league: League }) {
    const { day, time } = draftDayTime(league, useSeason().now);
    return (
        <span className="league-when">
            {' '}
            <span>{day}</span> <span>{time}</span>
        </span>
    );
}
