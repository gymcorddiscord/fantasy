import { ReactNode, useEffect, useState } from 'react';
import { injuryLabel } from '../lib/injury';
import { Button, Dialog, LoadingIndicator } from 'gymcord-design-system';
import type { Gymnast } from '../lib/api';
import { supabase } from '../lib/supabase';
import { EVENTS, EVENT_LONG, EVENT_SHORT, Event, MeetScheduleEntry, fmtScore } from '../lib/lineups';
import { meetWhenLocal } from '../lib/season';
import { useClubHighs } from '../lib/clubHighs';
import { useSeason } from '../lib/SeasonContext';
import { SchoolLogo } from './SchoolLogo';
import { Sparkline } from './Sparkline';

interface EventStats {
    average: number | null;
    median: number | null;
    high: number | null;
    last: number | null;
    meets: number;
    weekly: { week: number; score: number }[];
}

const CLASS_LABEL: Record<string, string> = { FR: 'Freshman', SO: 'Sophomore', JR: 'Junior', SR: 'Senior', GR: 'Graduate', '5TH': '5th year' };

async function loadStats(gymnastId: number, season: number): Promise<Record<Event, EventStats>> {
    const [{ data: metrics }, { data: weeks }] = await Promise.all([
        supabase
            .from('gymnast_event_season_metrics')
            .select('event, average_score, median_score, high_score, most_recent_score, meet_count')
            .eq('gymnast_id', gymnastId)
            .eq('season_year', season),
        supabase
            .from('gymnast_event_week_scores')
            .select('event, week_number, score')
            .eq('gymnast_id', gymnastId)
            .eq('season_year', season)
            .order('week_number')
    ]);
    const out = {} as Record<Event, EventStats>;
    for (const e of EVENTS) out[e] = { average: null, median: null, high: null, last: null, meets: 0, weekly: [] };
    const n = (v: unknown) => (v == null ? null : Number(v));
    for (const m of metrics || []) {
        if (!(m.event in out)) continue;
        out[m.event as Event] = {
            ...out[m.event as Event],
            average: n(m.average_score),
            median: n(m.median_score),
            high: n(m.high_score),
            last: n(m.most_recent_score),
            meets: Number(m.meet_count ?? 0)
        };
    }
    for (const w of weeks || []) {
        if (w.event in out) out[w.event as Event].weekly.push({ week: w.week_number, score: Number(w.score) });
    }
    return out;
}

function trendNote(weekly: { score: number }[]): string | null {
    if (weekly.length < 3) return null;
    const last3 = weekly.slice(-3).map((w) => w.score);
    const avgAll = weekly.reduce((a, b) => a + b.score, 0) / weekly.length;
    const avg3 = last3.reduce((a, b) => a + b, 0) / 3;
    if (avg3 - avgAll > 0.03) return 'Trending up';
    if (avgAll - avg3 > 0.03) return 'Trending down';
    return 'Steady';
}

/**
 * Everything worth knowing about one gymnast before you put her up: this
 * week's meet(s), and each event's numbers this season (or last season's,
 * before she's competed). Opens from a tap on her name anywhere.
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
    const [stats, setStats] = useState<{ season: number; byEvent: Record<Event, EventStats> } | null>(null);

    const clubHighs = useClubHighs(gymnast != null);

    useEffect(() => {
        if (!gymnast) return;
        let cancelled = false;
        setStats(null);
        (async () => {
            let byEvent = await loadStats(gymnast.id, season);
            let usedSeason = season;
            if (EVENTS.every((e) => byEvent[e].meets === 0)) {
                byEvent = await loadStats(gymnast.id, season - 1);
                usedSeason = season - 1;
            }
            if (!cancelled) setStats({ season: usedSeason, byEvent });
        })();
        return () => {
            cancelled = true;
        };
    }, [gymnast?.id, season]);

    if (!gymnast) return null;
    const events = EVENTS.filter((e) => gymnast.events[e]);
    const club = clubHighs.get(gymnast.id);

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
                            {gymnast.classYear ? ` · ${CLASS_LABEL[gymnast.classYear.toUpperCase()] ?? gymnast.classYear}` : ''}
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

                <section className="gsheet__section">
                    <h4 className="gsheet__label">
                        {stats && stats.season !== season ? `Last season (${stats.season})` : `${season} season`}
                    </h4>
                    {!stats ? (
                        <LoadingIndicator />
                    ) : events.length === 0 ? (
                        <p className="gsheet__note">{club ? 'No college scores yet.' : "We don't have her events yet."}</p>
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
                                        <th className="gsheet__hide-sm">Meets</th>
                                        <th className="gsheet__trend-col">Trend</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {events.map((e) => {
                                        const s = stats.byEvent[e];
                                        const trend = trendNote(s.weekly);
                                        return (
                                            <tr key={e}>
                                                <th scope="row" title={EVENT_LONG[e]}>
                                                    {EVENT_SHORT[e]}
                                                </th>
                                                <td>{fmtScore(s.average)}</td>
                                                <td>{fmtScore(s.median)}</td>
                                                <td>{fmtScore(s.high)}</td>
                                                <td>{fmtScore(s.last)}</td>
                                                <td className="gsheet__hide-sm">{s.meets || '—'}</td>
                                                <td className="gsheet__trend-col">
                                                    {s.weekly.length >= 2 ? <Sparkline values={s.weekly.map((w) => w.score)} label={trend ?? undefined} /> : <span className="gsheet__muted">—</span>}
                                                </td>
                                            </tr>
                                        );
                                    })}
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
