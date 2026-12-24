import { AVERAGES_SEASON, Gymnast } from '../lib/api';
import { Event, EVENTS, EVENT_SHORT } from '../lib/lineups';
import { teamPotential } from '../lib/potential';

/** What a team could score in a week if everyone hit their average: the best averages on each event, as many as the league counts. */
export function ScoringPotential({ gymnasts, upCount, countScore }: { gymnasts: Gymnast[]; /** How many go up on each event. */ upCount: number; /** How many scores count on each event. */ countScore: number }) {
    const { events, total } = teamPotential(gymnasts, countScore);
    return (
        <PotentialBox
            total={total}
            events={EVENTS.map((e) => ({ e, ...events[e] }))}
            upCount={upCount}
            note={countScore === 1 ? `In a week, using the best ${AVERAGES_SEASON} average on each event.` : `In a week, using the best ${countScore} averages from ${AVERAGES_SEASON} on each event.`}
        />
    );
}

/** The same for a whole side: its teams' scoring potentials added up, the way a side's score is its teams' scores added up. */
export function SidePotential({ rosters, upCount, countScore }: { /** Each team's gymnasts. */ rosters: Gymnast[][]; upCount: number; countScore: number }) {
    const teams = rosters.map((r) => teamPotential(r, countScore));
    const sum = (of: (t: (typeof teams)[number]) => number) => teams.reduce((n, t) => n + of(t), 0);
    return (
        <PotentialBox
            total={sum((t) => t.total)}
            events={EVENTS.map((e) => ({ e, up: sum((t) => Math.min(t.events[e].up, upCount)), score: sum((t) => t.events[e].score), short: sum((t) => t.events[e].short) }))}
            upCount={upCount * rosters.length}
            note={countScore === 1 ? `In a week, adding up every team’s best ${AVERAGES_SEASON} average on each event.` : `In a week, adding up every team’s best ${countScore} averages from ${AVERAGES_SEASON} on each event.`}
        />
    );
}

function PotentialBox({ total, events, upCount, note }: { total: number; events: { e: Event; up: number; score: number; short: number }[]; upCount: number; note: string }) {
    return (
        <div className="ea sp">
            <p className="ea__label sp__head">
                Scoring potential
                <strong>{total > 0 ? total.toFixed(2) : '–'}</strong>
            </p>
            <ul className="ea__events" aria-label="Scoring potential by event">
                {events.map(({ e, up, score, short }) => (
                    <li key={e}>
                        <span className="ea__event">
                            {EVENT_SHORT[e]} <strong>{`${up}/${upCount}`}</strong>
                        </span>
                        <span className="sp__score">{score > 0 ? score.toFixed(2) : '–'}</span>
                        {short > 0 && <span className="sp__short">Needs {short} more</span>}
                    </li>
                ))}
            </ul>
            <p className="tr-fine sp__note">
                {note}
            </p>
        </div>
    );
}
