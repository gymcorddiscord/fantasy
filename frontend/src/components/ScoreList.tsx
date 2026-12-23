import type { EventSummary, SeasonScores } from '../lib/gymnastScores';
import { EVENT_LONG, EVENT_SHORT, Event, fmtScore } from '../lib/lineups';
import { formatShortDate } from '../lib/season';

/** Every score from one season, newest meet first. */
export function ScoreList({ stats, summaries }: { stats: SeasonScores; summaries: (EventSummary & { event: Event })[] }) {
    return (
        <section className="gsheet__section">
            <h4 className="gsheet__label">Every {stats.season} score</h4>
            <table className="gsheet__table gsheet__table--scores">
                <thead>
                    <tr>
                        <th scope="col">Meet</th>
                        {summaries.map(({ event }) => (
                            <th key={event} scope="col" title={EVENT_LONG[event]}>
                                {EVENT_SHORT[event]}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {stats.meets.map((m, i) => (
                        <tr key={i}>
                            <th scope="row">
                                <span className="gsheet__date">{m.date ? formatShortDate(m.date) : 'No date'}</span>{' '}
                                {m.meet && <span className="gsheet__meet">{m.meet}</span>}
                            </th>
                            {summaries.map(({ event }) => (
                                <td key={event}>{m.scores[event] == null ? <span className="gsheet__muted">—</span> : fmtScore(m.scores[event])}</td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
        </section>
    );
}

/** "5 of 6", or "5" if we don't know how many meets her school had. */
export function meetCount(stats: SeasonScores, summary: EventSummary): string {
    return stats.teamMeets == null ? String(summary.scores.length) : `${summary.scores.length} of ${stats.teamMeets}`;
}
