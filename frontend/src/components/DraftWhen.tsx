import type { League } from '../lib/api';
import type { DraftNow } from '../lib/draftNow';
import { draftDayTime } from '../lib/predraft';
import { useSeason } from '../lib/SeasonContext';

/** When a league drafts, or whether it's your turn once it is drafting, at the end of its row in the league switcher. The spaces are for screen readers. */
export function DraftWhen({ league, live, now }: { league: League; /** It's drafting right now. */ live?: boolean; now?: DraftNow }) {
    const { day, time } = draftDayTime(league, useSeason().now);
    if (live) return now === 'turn' || now === 'paused' ? <span className={`league-when league-when--${now}`}> <span>{now === 'turn' ? 'Your turn' : 'Paused'}</span></span> : null;
    return (
        <span className="league-when">
            {' '}
            <span>{day}</span> <span>{time}</span>
        </span>
    );
}
