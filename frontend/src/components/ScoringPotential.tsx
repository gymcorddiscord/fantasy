import { useMemo, useRef, useState, type ReactNode } from 'react';
import { CheckIcon, Dropdown } from 'gymcord-design-system';
import { AVERAGES_SEASON, Gymnast } from '../lib/api';
import { Event, EVENTS, EVENT_LONG, EVENT_SHORT } from '../lib/lineups';
import type { DraftTeam } from '../lib/liveDraft';
import { useClubHighs } from '../lib/clubHighs';
import { freshmenOnly, type PoolLimit } from '../lib/draftPool';
import { eventScores, POTENTIAL_SCORES, potentialScores, sidePotential, teamPotential, type EventScores, type PotentialScore } from '../lib/potential';
import { needsSeasonStats, rowStats, useSeasonStats, type RowStats, type SeasonStats } from '../lib/poolStats';
import { hasScores } from '../pages/Trades';
import { SCORE_CHOICES } from './scoreChoices';
import { TeamBadge } from './TeamBadge';
import { useToast } from './Toast';

export interface PotentialChoice {
    /** What there is to pick from. */
    offered: PotentialScore[];
    picked: PotentialScore;
    pick: (by: PotentialScore) => void;
    /** What the numbers on screen are from. Behind `picked` while medians or season highs load. */
    by: PotentialScore;
    scores: EventScores;
    /** Last season's stats, once medians or highs are picked. */
    season: SeasonStats | null;
    /** The same scores for a gymnast's row. Undefined leaves the row on averages. */
    row: (g: Gymnast) => RowStats | undefined;
}

/** Which scores scoring potential goes by. One for a whole page, so its numbers always agree. `gymnasts` is everyone it could be about. */
export function usePotentialChoice(limit: PoolLimit, gymnasts: Gymnast[]): PotentialChoice {
    const toast = useToast();
    const offered = useMemo(() => potentialScores(limit, gymnasts), [limit, gymnasts]);
    const [chosen, pick] = useState<PotentialScore | null>(null);
    const picked = chosen && offered.includes(chosen) ? chosen : offered[0];
    const clubHighs = useClubHighs(freshmenOnly(limit));
    const season = useSeasonStats(needsSeasonStats(picked), () => {
        pick(null);
        toast('Those scores didn’t load. Check your connection and try again.', 'warning');
    });
    const shown = useRef<PotentialScore>(offered[0]);
    if (!needsSeasonStats(picked) || season) shown.current = picked;
    const by = shown.current;
    return useMemo(() => ({ offered, picked, pick, by, scores: eventScores(by, season, clubHighs), season, row: (g) => (by === 'average' ? undefined : rowStats(g, by, 'all', season, clubHighs.get(g.id), hasScores(g))) }), [offered, picked, by, season, clubHighs]);
}

const iconOf = (s: PotentialScore) => SCORE_CHOICES.find((c) => c.value === (s === 'club' ? 'high' : s))?.icon;

/** Average, NQS, median or season high. Among freshmen, Level 10 high, as plain words while it's the only one. */
export const PotentialPicker = ({ choice }: { choice: PotentialChoice }) =>
    choice.offered.length === 1 ? (
        <span className="sp__only">{POTENTIAL_SCORES[choice.by].label}</span>
    ) : (
        <div className="sp__by" role="group" aria-label="Scores to use for scoring potential">
            <Dropdown options={choice.offered.map((value) => ({ value, label: POTENTIAL_SCORES[value].label, icon: iconOf(value) }))} value={choice.picked} onChange={choice.pick} />
        </div>
    );

export const points = (v: number) => (v > 0 ? v.toFixed(2) : '–');

const note = (by: PotentialScore, countScore: number, side: boolean) => {
    const { one, many } = POTENTIAL_SCORES[by];
    if (by === 'club') {
        const which = countScore === 1 ? 'best Level 10 high' : `${countScore} best Level 10 highs`;
        return `Freshmen don’t have college scores yet, so this adds up ${side ? 'every team’s' : 'the'} ${which} on each event. A Level 10 high is a gymnast’s best club score from any season.`;
    }
    const which = countScore === 1 ? `best ${AVERAGES_SEASON} ${one}` : `best ${countScore} ${many} from ${AVERAGES_SEASON}`;
    return `In a week, ${side ? 'adding up every team’s' : 'using the'} ${which} on each event.`;
};

interface Props {
    /** How many scores count on each event. */
    countScore: number;
    choice: PotentialChoice;
}

/** What a team could score in a week: the best scores on each event, as many as the league counts. */
export function ScoringPotential({ gymnasts, upCount, countScore, choice, noPicker }: Props & { /** The page has the choice of scores and what they mean in one place already. */ noPicker?: boolean; gymnasts: Gymnast[]; /** How many go up on each event. */ upCount: number }) {
    const { events, total } = teamPotential(gymnasts, countScore, choice.scores);
    return <PotentialBox total={total} events={events} upCount={upCount} choice={choice} noPicker={noPicker} note={noPicker ? '' : note(choice.by, countScore, false)} />;
}

export interface SideTeam {
    team: DraftTeam;
    roster: Gymnast[];
    /** What to call it: "You" or its name. */
    name: string;
}

/** The same for a whole side, then each of its teams and what they're still missing. Gymnasts only count for their own team, so gaps are never added up. */
export function SidePotential({ name, teams, countScore, choice, onTeam }: Props & { name: string; teams: SideTeam[]; onTeam?: (id: number) => void }) {
    const side = sidePotential(teams.map((t) => t.roster), countScore, choice.scores);
    const rows = teams.map((t, i) => ({ ...t, potential: side.teams[i] })).sort((a, b) => b.potential.total - a.potential.total);
    const gaps = rows.some((r) => EVENTS.some((e) => r.potential.events[e].short > 0));
    return (
        <PotentialBox total={side.total} events={side.events} choice={choice} note={note(choice.by, countScore, true)}>
            <table className="st">
                <caption className={gaps ? undefined : 'sr-only'}>{gaps ? `Gymnasts still needed for ${countScore} ${countScore === 1 ? 'score' : 'scores'} an event` : name}</caption>
                <thead className={gaps ? undefined : 'sr-only'}>
                    <tr>
                        <th scope="col">
                            <span className="sr-only">Team</span>
                        </th>
                        {gaps &&
                            EVENTS.map((e) => (
                                <th key={e} scope="col" abbr={EVENT_LONG[e]}>
                                    {EVENT_SHORT[e]}
                                </th>
                            ))}
                        <th scope="col">Potential</th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map(({ team, name, potential }) => {
                        const who = (
                            <>
                                <TeamBadge color1={team.color1} color2={team.color2} size="sm" />
                                <span>{name}</span>
                            </>
                        );
                        return (
                            <tr key={team.id}>
                                <th scope="row">
                                    {onTeam ? (
                                        <button type="button" className="st__team" onClick={() => onTeam(team.id)}>
                                            {who}
                                        </button>
                                    ) : (
                                        <span className="st__team">{who}</span>
                                    )}
                                </th>
                                {gaps &&
                                    EVENTS.map((e) => {
                                        const { short } = potential.events[e];
                                        return <td key={e}>{short > 0 ? <strong>{short}</strong> : <span className="st__ok"><CheckIcon size={14} /><span className="sr-only">None</span></span>}</td>;
                                    })}
                                <td className="st__score">{points(potential.total)}</td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
            {gaps && <p className="tr-fine sp__note">Each team scores only its own gymnasts. Leave one for a teammate if she helps them more, and they pick before the other side does.</p>}
        </PotentialBox>
    );
}

interface BoxEvent {
    score: number;
    up?: number;
    short?: number;
    unscored: number;
}

function PotentialBox({ total, events, upCount, choice, noPicker, note, children }: { noPicker?: boolean; total: number; events: Record<Event, BoxEvent>; upCount?: number; choice: PotentialChoice; note: string; /** Goes between the total and the events. */ children?: ReactNode }) {
    return (
        <div className="ea sp">
            <div className="ea__label sp__head">
                <span className="sp__title">Scoring potential</span>
                <strong>{points(total)}</strong>
                {!noPicker && <PotentialPicker choice={choice} />}
            </div>
            {children}
            <ul className="ea__events" aria-label="Scoring potential by event">
                {EVENTS.map((e) => {
                    const { up, score, short, unscored } = events[e];
                    return (
                        <li key={e}>
                            <span className="ea__event">
                                {EVENT_SHORT[e]} {upCount && <strong>{`${up}/${upCount}`}</strong>}
                            </span>
                            <span className="sp__score">{points(score)}</span>
                            {Boolean(short) && <span className="sp__short">Needs {short} more</span>}
                            {unscored > 0 && choice.by !== 'club' && <span className="sp__short">Missing {unscored} NQS</span>}
                        </li>
                    );
                })}
            </ul>
            <p className="tr-fine sp__note">
                {note}
                {EVENTS.some((e) => events[e].unscored > 0) && (choice.by === 'club' ? ' Gymnasts without one don’t count yet.' : ' It takes six scores to get an NQS, so not everyone has one.')}
            </p>
        </div>
    );
}
