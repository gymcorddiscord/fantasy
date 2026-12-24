import { ReactNode, useEffect, useState } from 'react';
import { injuryLabel } from '../lib/injury';
import { Button, Dialog, LoadingIndicator } from 'gymcord-design-system';
import type { Gymnast } from '../lib/api';
import { EVENTS, EVENT_LONG, EVENT_SHORT, MeetScheduleEntry, fmtScore } from '../lib/lineups';
import { SeasonScores, loadSeasonScores, summarize } from '../lib/gymnastScores';
import { meetWhenLocal } from '../lib/season';
import { useClubHighs } from '../lib/clubHighs';
import { HARD_MODE_NOTE, useStatsHidden } from '../lib/hardMode';
import { useSeason } from '../lib/SeasonContext';
import { SchoolLogo } from './SchoolLogo';
import { ScoreList, meetCount } from './ScoreList';
import { Sparkline } from './Sparkline';

const CLASS_LABEL: Record<string, string> = { FR: 'Freshman', SO: 'Sophomore', JR: 'Junior', SR: 'Senior', GR: 'Graduate', '5TH': '5th year' };

export const classLabel = (g: Gymnast) => (g.classYear ? CLASS_LABEL[g.classYear.toUpperCase()] ?? g.classYear : '');

function trendNote(scores: number[]): string | null {
    if (scores.length < 3) return null;
    const average = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
    const change = average(scores.slice(-3)) - average(scores);
    return change > 0.03 ? 'Trending up' : change < -0.03 ? 'Trending down' : 'Steady';
}

/**
 * Everything worth knowing about one gymnast before you put her up: this
 * week's meet(s), each event's numbers, and every score behind them, from this
 * season (or last season, before she's competed). Opens from a tap on her name anywhere.
 */
export function GymnastSheet({
    gymnast,
    season,
    weekNumber,
    meets,
    hasSchedule,
    top,
    actions,
    onClose
}: {
    gymnast: Gymnast | null;
    season: number;
    weekNumber?: number;
    meets?: MeetScheduleEntry[];
    hasSchedule?: boolean;
    /** Shown above her name, such as the clock in a live draft. */
    top?: ReactNode;
    /** Buttons that stay at the bottom. */
    actions?: ReactNode;
    onClose: () => void;
}) {
    // Undefined while loading, null if she has no scores.
    const [stats, setStats] = useState<SeasonScores | null | undefined>();
    const [failed, setFailed] = useState(false);

    const statsHidden = useStatsHidden();
    const clubHighs = useClubHighs(gymnast != null && !statsHidden);

    useEffect(() => {
        if (!gymnast || statsHidden) return;
        let cancelled = false;
        setStats(undefined);
        setFailed(false);
        loadSeasonScores(gymnast.id, gymnast.team.id, season).then(
            (s) => !cancelled && setStats(s),
            () => !cancelled && setFailed(true)
        );
        return () => {
            cancelled = true;
        };
    }, [gymnast?.id, season, statsHidden]);

    if (!gymnast) return null;
    const events = statsHidden ? [] : EVENTS.filter((e) => gymnast.events[e]);
    const club = clubHighs.get(gymnast.id);
    const summaries = stats ? summarize(stats.meets) : [];

    return (
        <Dialog open onClose={onClose} ariaLabel={`${gymnast.firstName} ${gymnast.lastName}`} size="lg" actions={actions}>
            <div className="gsheet">
                {top}
                <div className="gsheet__head">
                    <SchoolLogo team={gymnast.team} size={48} />
                    <div>
                        <div className="gsheet__name">
                            {gymnast.firstName} {gymnast.lastName}
                        </div>
                        <div className="gsheet__meta">
                            {gymnast.team.name}
                            {gymnast.classYear ? ` · ${classLabel(gymnast)}` : ''}
                            {events.length > 0 ? ` · ${events.length === 4 ? 'All-around' : events.map((e) => EVENT_SHORT[e]).join(' ')}` : ''}
                        </div>
                    </div>
                </div>

                {gymnast.injuryStatus !== 'healthy' && (
                    <div className={`gsheet__injury gsheet__injury--${gymnast.injuryStatus}`}>
                        {injuryLabel(gymnast.injuryStatus, gymnast.injuryNote)}
                        {gymnast.injuryNote ? `: ${gymnast.injuryNote}` : ''}
                    </div>
                )}

                {weekNumber != null && (
                    <section className="gsheet__section">
                        <h4 className="gsheet__label">Week {weekNumber}</h4>
                        {meets && meets.length > 0 ? (
                            <ul className="gsheet__meets">
                                {meets.map((m, i) => (
                                    <li key={i}>
                                        <span className={`gsheet__venue gsheet__venue--${m.location ?? 'unknown'}`}>
                                            {m.location === 'home' ? 'Home' : m.location === 'away' ? 'Away' : 'Meet'}
                                        </span>
                                        <span>
                                            {m.location === 'away' ? '@ ' : 'vs '}
                                            {m.opponent ?? 'TBA'}
                                        </span>
                                        <span className="gsheet__when">
                                            {meetWhenLocal(m.meetDate, m.meetTime)}
                                            {m.meetFormat ? ` · ${m.meetFormat} meet` : ''}
                                        </span>
                                    </li>
                                ))}
                                {meets.length > 1 && <li className="gsheet__note">Two meets this week. Her best score on each event counts.</li>}
                            </ul>
                        ) : hasSchedule ? (
                            <p className="gsheet__note">{gymnast.team.shortName} has a bye week, so she won't score.</p>
                        ) : (
                            <p className="gsheet__note">We don't have {gymnast.team.shortName}'s schedule yet.</p>
                        )}
                    </section>
                )}

                {statsHidden ? (
                    <p className="gsheet__note">{HARD_MODE_NOTE}</p>
                ) : (
                <section className="gsheet__section">
                    <h4 className="gsheet__label">
                        {stats && stats.season !== season ? `Last season (${stats.season})` : `${season} season`}
                        {stats?.school && ` at ${stats.school}`}
                    </h4>
                    {failed ? (
                        <p className="gsheet__note">Couldn't load her scores. Check your connection and try again.</p>
                    ) : stats === undefined ? (
                        <LoadingIndicator />
                    ) : stats === null ? (
                        <p className="gsheet__note">{club ? 'No college scores yet.' : `We don't have any scores for her from ${season - 1} or ${season}.`}</p>
                    ) : (
                        <div className="gsheet__table-wrap">
                            <table className="gsheet__table">
                                <thead>
                                    <tr>
                                        <th />
                                        <th>Average</th>
                                        <th>Median</th>
                                        <th>High</th>
                                        <th>Last</th>
                                        <th>Meets</th>
                                        <th className="gsheet__trend-col">Trend</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {summaries.map((s) => (
                                        <tr key={s.event}>
                                            <th scope="row" title={EVENT_LONG[s.event]}>
                                                {EVENT_SHORT[s.event]}
                                            </th>
                                            <td>{fmtScore(s.average)}</td>
                                            <td>{fmtScore(s.median)}</td>
                                            <td>{fmtScore(s.high)}</td>
                                            <td>{fmtScore(s.last)}</td>
                                            <td className="gsheet__count">{meetCount(stats, s)}</td>
                                            <td className="gsheet__trend-col">
                                                {s.scores.length >= 2 ? <Sparkline values={s.scores} label={trendNote(s.scores) ?? undefined} /> : <span className="gsheet__muted">—</span>}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                    {stats && stats.season === season && EVENTS.some((e) => gymnast.eventNqs[e] != null) && (
                        <p className="gsheet__note">
                            {season - 1} National Qualifying Score (NQS):{' '}
                            {EVENTS.filter((e) => gymnast.eventNqs[e] != null)
                                .map((e) => `${EVENT_SHORT[e]} ${fmtScore(gymnast.eventNqs[e])}`)
                                .join(' · ')}
                        </p>
                    )}
                </section>
                )}

                {!statsHidden && stats && <ScoreList stats={stats} summaries={summaries} />}

                {club && (
                    <section className="gsheet__section">
                        <h4 className="gsheet__label">Club highs (Level {club.level})</h4>
                        <table className="gsheet__table gsheet__table--club">
                            <thead>
                                <tr>
                                    {EVENTS.map((e) => (
                                        <th key={e} title={EVENT_LONG[e]}>
                                            {EVENT_SHORT[e]}
                                        </th>
                                    ))}
                                    <th title="All-around">AA</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr>
                                    {EVENTS.map((e) => (
                                        <td key={e}>{fmtScore(club.events[e])}</td>
                                    ))}
                                    <td>{fmtScore(club.aa)}</td>
                                </tr>
                            </tbody>
                        </table>
                        <p className="gsheet__note">
                            Her best scores before college, from{' '}
                            <a href={club.sourceUrl} target="_blank" rel="noopener noreferrer">
                                Meet Scorebook
                            </a>
                            .
                        </p>
                    </section>
                )}
            </div>
        </Dialog>
    );
}

/** Lets someone reading stats choose that gymnast without going back to the list. */
export interface SheetPick {
    /** What choosing does: "Choose" or "Drop". */
    verb: string;
    /** Already chosen. */
    on: boolean;
    toggle: () => void;
}

/** Stats that open on top of another pop-up. Render `sheet` beside that pop-up, and give it `under(onClose)`, so Escape closes only the stats. */
export function useGymnastSheet() {
    const season = useSeason();
    const [shown, setShown] = useState<{ g: Gymnast; pick?: SheetPick } | null>(null);
    const close = () => setShown(null);
    const pick = shown?.pick;
    return {
        open: (g: Gymnast, pick?: SheetPick) => setShown({ g, pick }),
        under: (onClose: () => void) => () => {
            if (!shown) onClose();
        },
        sheet: (
            <GymnastSheet
                gymnast={shown?.g ?? null}
                season={season.season}
                onClose={close}
                actions={
                    pick && (
                        <Button
                            variant={pick.on ? 'secondary' : 'primary'}
                            onClick={() => {
                                pick.toggle();
                                close();
                            }}
                        >
                            {pick.on ? 'Unselect' : pick.verb} {shown.g.lastName}
                        </Button>
                    )
                }
            />
        )
    };
}
