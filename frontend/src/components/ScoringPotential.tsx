import { AVERAGES_SEASON, Gymnast } from '../lib/api';
import { Event, EVENTS, EVENT_SHORT } from '../lib/lineups';

/** Out for a long time, so her average won't help. */
const isOut = (g: Gymnast) => g.injuryStatus === 'long_term';

const hundredths = (v: number) => Math.round(v * 100 + 1e-6) / 100;

/** The best averages on each event, as many as the league counts, added up. */
export function teamPotential(gymnasts: Gymnast[], countScore: number) {
    const able = gymnasts.filter((g) => !isOut(g));
    const events = Object.fromEntries(
        EVENTS.map((e) => {
            const best = able
                .filter((g) => g.eventAverages[e] != null)
                .sort((a, b) => b.eventAverages[e]! - a.eventAverages[e]!)
                .slice(0, countScore);
            return [e, { up: able.filter((g) => g.events[e]).length, score: hundredths(best.reduce((sum, g) => sum + g.eventAverages[e]!, 0)), best, short: countScore - best.length }];
        })
    ) as Record<Event, { up: number; score: number; best: Gymnast[]; short: number }>;
    return { able, events, total: EVENTS.reduce((sum, e) => sum + events[e].score, 0) };
}

/** What a team could score in a week if everyone hit their average: the best averages on each event, as many as the league counts. */
export function ScoringPotential({ gymnasts, upCount, countScore }: { gymnasts: Gymnast[]; /** How many go up on each event. */ upCount: number; /** How many scores count on each event. */ countScore: number }) {
    const { able, events, total } = teamPotential(gymnasts, countScore);
    const unscored = able.filter((g) => EVENTS.every((e) => g.eventAverages[e] == null)).length;
    const out = gymnasts.length - able.length;
    const left = [unscored > 0 && `${unscored} with no ${AVERAGES_SEASON} scores`, out > 0 && `${out} out long term`].filter(Boolean).join(' and ');
    return (
        <div className="ea sp">
            <p className="ea__label sp__head">
                Scoring potential
                <strong>{total > 0 ? total.toFixed(2) : '–'}</strong>
            </p>
            <ul className="ea__events" aria-label="Scoring potential by event">
                {EVENTS.map((e) => ({ e, ...events[e] })).map(({ e, up, score, short }) => (
                    <li key={e}>
                        <span className="ea__event">
                            {EVENT_SHORT[e]} <strong>{`${Math.min(up, upCount)}/${upCount}`}</strong>
                        </span>
                        <span className="sp__score">{score > 0 ? score.toFixed(2) : '–'}</span>
                        {short > 0 && <span className="sp__short">Needs {short} more</span>}
                    </li>
                ))}
            </ul>
            <p className="tr-fine sp__note">
                {countScore === 1 ? `In a week, using the best ${AVERAGES_SEASON} average on each event.` : `In a week, using the best ${countScore} averages from ${AVERAGES_SEASON} on each event.`}
                {left && ` Not counted: ${left}.`}
            </p>
        </div>
    );
}
