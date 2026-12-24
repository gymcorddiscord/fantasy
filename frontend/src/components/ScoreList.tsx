import { useState } from 'react';
import { SegmentedToggle } from 'gymcord-design-system';
import type { EventSummary, SeasonScores } from '../lib/gymnastScores';
import { EVENT_LONG, EVENT_SHORT, Event, fmtScore } from '../lib/lineups';
import { formatShortDate } from '../lib/season';
import { ScoreTrend } from './ScoreTrend';

type View = 'trend' | 'list';
// Kept while the site is open, so looking at one gymnast after another shows the same thing.
let lastView: View = 'trend';

/** Her scores meet by meet, as lines or as a list. */
export function ScoreList({ stats, summaries }: { stats: SeasonScores; summaries: (EventSummary & { event: Event })[] }) {
    const [picked, setPicked] = useState(lastView);
    const [all, setAll] = useState(false);
    // Two meets don't make a trend.
    const view = stats.meets.length > 2 ? picked : 'list';
    // At least five, and far enough back for the latest score on every event.
    const least = Math.max(5, ...summaries.map(({ event }) => stats.meets.findIndex((m) => m.scores[event] != null) + 1));
    const more = stats.meets.length > least + 1;
    const shown = all || !more ? stats.meets : stats.meets.slice(0, least);
    return (
        <section className="gsheet__section">
            <div className="gsheet__bar">
                <h4 className="gsheet__label">Scores</h4>
                {stats.meets.length > 2 && (
                    <SegmentedToggle<View>
                        size="sm"
                        value={view}
                        onChange={(v) => setPicked((lastView = v))}
                        options={[
                            { value: 'trend', label: 'Trend' },
                            { value: 'list', label: 'List' }
                        ]}
                    />
                )}
            </div>
            {view === 'trend' ? (
                <ScoreTrend key={stats.season} stats={stats} summaries={summaries} />
            ) : (
                <>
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
                            {shown.map((m, i) => (
                                <tr key={i}>
                                    <th scope="row">
                                        <span className="gsheet__date">{m.date ? formatShortDate(m.date) : 'No date'}</span>{' '}
                                        {m.meet && <span className="gsheet__meet">{m.meet}</span>}
                                    </th>
                                    {summaries.map(({ event }) => (
                                        <td key={event}>
                                            <Score value={m.scores[event]} />
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    {more && (
                        <button type="button" className="gsheet__more" onClick={() => setAll(!all)}>
                            {all ? 'Show fewer' : `Show all ${stats.meets.length} meets`}
                        </button>
                    )}
                </>
            )}
        </section>
    );
}

/** A score, or a dash centered where one would be. */
export function Score({ value }: { value: number | null | undefined }) {
    return value == null ? <span className="gsheet__dash">—</span> : <>{fmtScore(value)}</>;
}
