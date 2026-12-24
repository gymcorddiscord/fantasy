import { AVERAGES_SEASON, Gymnast } from '../lib/api';
import { useStatsHidden } from '../lib/hardMode';
import { Event, EVENTS, EVENT_SHORT } from '../lib/lineups';
import type { EventScores } from '../lib/potential';

/** How many of these gymnasts compete each event, and their average on it. Gymnasts with no scores count as neither, never as zero.
 * Freshmen have no college scores, so with `club` it counts who has a Level 10 score on it instead. */
export function EventAverages({ gymnasts, upCount, label, club }: { club?: EventScores; gymnasts: Gymnast[]; /** How many go up on each event, to show the count out of. */ upCount?: number; label: string }) {
    if (useStatsHidden()) return null;
    const on = (e: Event) => gymnasts.filter((g) => g.events[e] || club?.(g)[e] != null);
    const average = (e: Event) => {
        const scores = on(e).flatMap((g) => g.eventAverages[e] ?? []);
        return scores.length === 0 ? null : scores.reduce((sum, v) => sum + v, 0) / scores.length;
    };
    const unscored = gymnasts.filter((g) => !EVENTS.some((e) => g.events[e] || club?.(g)[e] != null)).length;
    return (
        <div className="ea">
            <p className="ea__label">
                {label}
                {unscored > 0 && <span> · {unscored} with no {club ? 'Level 10 high' : `scores from ${AVERAGES_SEASON}`}</span>}
            </p>
            <ul className="ea__events" aria-label={label}>
                {EVENTS.map((e) => {
                    const count = on(e).length;
                    const avg = average(e);
                    return (
                        <li key={e} className={upCount && count >= upCount ? 'ea__full' : ''}>
                            <span className="ea__event">
                                {EVENT_SHORT[e]} <strong>{upCount ? `${count}/${upCount}` : count}</strong>
                            </span>
                            {!club && <span className="ea__avg">{avg == null ? '–' : `${avg.toFixed(2)} AVG`}</span>}
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}
