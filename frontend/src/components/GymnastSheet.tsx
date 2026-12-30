import { ReactNode, useEffect, useState } from 'react';
import { injuryParts } from '../lib/injury';
import { Button, Dropdown, LoadingIndicator } from 'gymcord-design-system';
import { Dialog } from './Dialog';
import type { Gymnast } from '../lib/api';
import { isAlias, useAliasNames } from '../lib/aliases';
import { EVENTS, EVENT_LONG, EVENT_SHORT, Event, MeetScheduleEntry, fmtScore, ordinal } from '../lib/lineups';
import { EventSummary, SeasonScores, TeamRank, loadSeasonNqs, loadSeasonScores, loadTeamRanks, summarize } from '../lib/gymnastScores';
import { meetWhenLocal, weekOneScored } from '../lib/season';
import { ClubHighs, useClubHighs } from '../lib/clubHighs';
import { ClubSeason, useClubSeasons } from '../lib/clubSeason';
import { HIDDEN_NOTE, useStatsHidden } from '../lib/hardMode';
import { useSeason } from '../lib/SeasonContext';
import { useGymnastFacts } from '../lib/gymnastFacts';
import { GymnastFactIcons, LightIcon } from './GymnastFactIcons';
import { SchoolLogo } from './SchoolLogo';
import { Score, ScoreList } from './ScoreList';
import { SeasonOption, SeasonPick } from './SeasonPick';

/** Everything else shows as it's saved: FR, SO, JR, SR. */
const CLASS_LABEL: Record<string, string> = { '5TH': '5th' };

export const classLabel = (g: Gymnast) => (g.classYear ? CLASS_LABEL[g.classYear.toUpperCase()] ?? g.classYear.toUpperCase() : '');

/** What the last column can show. The three numbers people compare most always stay. */
const EXTRAS = [
    { value: '9.9', label: '9.9+ scores' },
    { value: '9.95', label: '9.95+ scores' },
    { value: 'meets', label: 'Meets competed %' },
    { value: 'rank', label: 'Rank on team' }
] as const;
type Extra = (typeof EXTRAS)[number]['value'];
// Kept while the site is open, so looking at one gymnast after another shows the same thing.
let lastExtra: Extra = '9.9';

/** How bad it is in color, then what it is in gray, like the line with her school. */
function Injury({ status, note }: { status: Gymnast['injuryStatus']; note?: string | null }) {
    const { label, what, noTimeline } = injuryParts(status, note);
    return (
        <div className={`gsheet__injury gsheet__injury--${status}`}>
            <LightIcon name="injury" size={18} />
            <span>
                <span className="gsheet__injury-label">{label}</span>
                {what && ` · ${what}`}
                {noTimeline && <>, <span className="gsheet__injury-when">timeline unknown</span></>}
            </span>
        </div>
    );
}

/**
 * Everything worth knowing about one gymnast before you put her up: this
 * week's meet(s), each event's numbers, and every score behind them, from this
 * season (or last season, before she's competed). Freshmen show their club scores
 * until then. Opens from a tap on her name anywhere, Gymnast stats included.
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
    /** The season someone switched to, or 'club'. */
    const [picked, setPicked] = useState<number | 'club' | null>(null);

    const statsHidden = useStatsHidden();
    const names = useAliasNames();
    const clubHighs = useClubHighs(gymnast != null && !statsHidden);
    const hasClub = gymnast != null && clubHighs.has(gymnast.id);
    const clubSeasons = useClubSeasons(hasClub);
    const facts = useGymnastFacts(gymnast?.id);

    useEffect(() => {
        setStats(undefined);
        setPicked(null);
    }, [gymnast?.id]);

    const pickedSeason = picked === 'club' ? null : picked;
    useEffect(() => {
        if (!gymnast || statsHidden) return;
        let cancelled = false;
        setFailed(false);
        loadSeasonScores(gymnast.id, gymnast.team.id, season, pickedSeason).then(
            (s) => !cancelled && setStats(s),
            () => !cancelled && setFailed(true)
        );
        return () => {
            cancelled = true;
        };
    }, [gymnast?.id, season, statsHidden, pickedSeason]);

    if (!gymnast || isAlias(gymnast)) return null;
    const events = statsHidden ? [] : EVENTS.filter((e) => gymnast.events[e]);
    const club = clubHighs.get(gymnast.id);
    const showClub = club != null && (picked === 'club' || stats === null);
    // Oldest first, like the filters on Gymnast stats. This season is there before its first scores, so people know it's on its way.
    const years = stats ? [...stats.seasons].reverse() : showClub ? [] : [season];
    const soon = stats !== undefined && !years.includes(season) && !weekOneScored(season);
    const seasons: SeasonOption[] = [
        ...(club && stats !== undefined ? [{ value: 'club', label: clubHeading(club, clubSeasons.get(gymnast.id)) }] : []),
        ...years.map((y) => ({ value: String(y), label: `${y} season` })),
        ...(stats?.satOut ? [{ value: String(stats.satOut), label: `${stats.satOut} season`, none: "Didn't compete" }] : []),
        ...(soon ? [{ value: String(season), label: `${season} season`, none: 'Coming soon' }] : [])
    ].sort((a, b) => (a.value === 'club' ? -1 : b.value === 'club' ? 1 : Number(a.value) - Number(b.value)));
    const summaries = stats ? summarize(stats.meets) : [];

    return (
        <Dialog open onClose={onClose} ariaLabel={`${gymnast.firstName} ${gymnast.lastName}`} size="lg" actions={actions}>
            <div className="gsheet">
                {top}
                <div className="gsheet__head">
                    <SchoolLogo team={gymnast.team} size={48} />
                    <div>
                        <div className="gsheet__name">
                            {gymnast.firstName}{' '}
                            {/* The icons stay beside her last name, also when a long name takes two lines. */}
                            <span className="gsheet__last">
                                {gymnast.lastName}
                                <GymnastFactIcons gymnastId={gymnast.id} facts={facts} statsHidden={Boolean(statsHidden)} />
                            </span>
                        </div>
                        <div className="gsheet__meta dotted">
                            {names.has(gymnast.id) && <span>Drafted as {names.get(gymnast.id)}</span>}
                            <span>{gymnast.team.name}</span>
                            {gymnast.classYear && <span>{classLabel(gymnast)}</span>}
                            {events.length > 0 && <span className="keep">{events.length === 4 ? 'All-around' : events.map((e) => EVENT_SHORT[e]).join(' ')}</span>}
                        </div>
                        {gymnast.injuryStatus !== 'healthy' && <Injury status={gymnast.injuryStatus} note={gymnast.injuryNote} />}
                    </div>
                </div>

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
                    <p className="gsheet__note">{HIDDEN_NOTE[statsHidden]}</p>
                ) : (
                    <>
                        <section className="gsheet__section">
                            {stats !== undefined && (
                                <SeasonPick
                                    options={seasons}
                                    value={showClub ? 'club' : String(stats?.season ?? season)}
                                    onChange={(v) => setPicked(v === 'club' ? v : Number(v))}
                                />
                            )}
                            {!failed && stats?.satOut && stats.season < stats.satOut && (
                                <p className="gsheet__satout">
                                    Didn't compete in {stats.satOut}. These scores are from {stats.season}
                                    {stats.school && `, at ${stats.school}`}.
                                </p>
                            )}
                            {failed ? (
                                <p className="gsheet__note">Couldn't load her scores. Check your connection and try again.</p>
                            ) : stats === undefined ? (
                                <LoadingIndicator />
                            ) : showClub ? (
                                <ClubScores club={club} season={clubSeasons.get(gymnast.id)} />
                            ) : stats === null ? (
                                <p className="gsheet__note">We don't have any scores for her from {season - 1} or {season}.</p>
                            ) : (
                                <EventNumbers gymnast={gymnast} stats={stats} summaries={summaries} isThisSeason={stats.season === season} />
                            )}
                        </section>
                        {!failed && stats && !showClub && <ScoreList stats={stats} summaries={summaries} />}
                    </>
                )}
            </div>
        </Dialog>
    );
}

/** NQS, average, high and one more number of your choice for each event. */
function EventNumbers({ gymnast, stats, summaries, isThisSeason }: { gymnast: Gymnast; stats: SeasonScores; summaries: (EventSummary & { event: Event })[]; isThisSeason: boolean }) {
    const [picked, setExtra] = useState(lastExtra);
    // We only have her own scores from a season before the one she sat out, not her team's.
    const extras = stats.nqs ? EXTRAS.filter((x) => x.value !== 'rank') : EXTRAS;
    const extra = extras.some((x) => x.value === picked) ? picked : '9.9';
    // Undefined while loading, null if they didn't load.
    const [ranks, setRanks] = useState<Partial<Record<Event, TeamRank>> | null | undefined>();
    const [nqsNow, setNqsNow] = useState<Partial<Record<Event, number | null>>>({});

    useEffect(() => {
        if (extra !== 'rank') return;
        let cancelled = false;
        setRanks(undefined);
        loadTeamRanks(gymnast.id, gymnast.team.id, stats.season).then(
            (r) => !cancelled && setRanks(r),
            () => !cancelled && setRanks(null)
        );
        return () => {
            cancelled = true;
        };
    }, [extra === 'rank', gymnast.id, stats.season]);

    // The numbers on the gymnast herself are last season's.
    useEffect(() => {
        if (!isThisSeason) return;
        let cancelled = false;
        loadSeasonNqs(gymnast.id, stats.season).then(
            (n) => !cancelled && setNqsNow(n),
            () => {}
        );
        return () => {
            cancelled = true;
        };
    }, [isThisSeason, gymnast.id, stats.season]);

    const extraFor = (s: EventSummary & { event: Event }): ReactNode => {
        if (extra === 'meets') return stats.teamMeets ? `${Math.round((s.scores.length / stats.teamMeets) * 100)}%` : '—';
        if (extra === 'rank') {
            const r = ranks?.[s.event];
            return r ? <>{ordinal(r.place)} <span className="gsheet__muted">of {r.of}</span></> : <span className="gsheet__muted">{ranks === undefined ? '…' : '—'}</span>;
        }
        const count = s.scores.filter((v) => v >= Number(extra)).length;
        return count || <span className="gsheet__muted">0</span>;
    };

    return (
        <>
        <table className="gsheet__table">
            <thead>
                <tr>
                    <td />
                    <th scope="col">NQS</th>
                    <th scope="col">Average</th>
                    <th scope="col">High</th>
                    <th scope="col" className="gsheet__pick">
                        <Dropdown<Extra> options={[...extras]} value={extra} onChange={(v) => setExtra((lastExtra = v))} />
                    </th>
                </tr>
            </thead>
            <tbody>
                {summaries.map((s) => (
                    <tr key={s.event}>
                        <th scope="row" title={EVENT_LONG[s.event]}>
                            {EVENT_SHORT[s.event]}
                        </th>
                        <td>
                            <Score value={stats.nqs ? stats.nqs[s.event] : isThisSeason ? nqsNow[s.event] : gymnast.eventNqs[s.event]} />
                        </td>
                        <td>{fmtScore(s.average)}</td>
                        <td>{fmtScore(s.high)}</td>
                        <td className="gsheet__count">{extraFor(s)}</td>
                    </tr>
                ))}
            </tbody>
        </table>
        {extra === 'rank' && stats.school && <p className="gsheet__note">Rank on team compares her with {gymnast.team.shortName}'s gymnasts.</p>}
        </>
    );
}

const clubHeading = (club: ClubHighs, season: ClubSeason | undefined) => `${season ? `${season.season} club season` : 'Club highs'}, Level ${club.level}`;

/** A freshman's scores from before college. Her season is missing if she'd gone elite, and then only her highs show. */
function ClubScores({ club, season }: { club: ClubHighs; season: ClubSeason | undefined }) {
    const events = EVENTS.filter((e) => club.events[e] != null || season?.events[e].meets);
    return (
        <>
            <table className="gsheet__table">
                <thead>
                    <tr>
                        <td />
                        {season && <th scope="col">Club NQS</th>}
                        {season && <th scope="col">Average</th>}
                        <th scope="col">Best ever</th>
                        {season && <th scope="col">Meets</th>}
                    </tr>
                </thead>
                <tbody>
                    {events.map((e) => (
                        <tr key={e}>
                            <th scope="row" title={EVENT_LONG[e]}>
                                {EVENT_SHORT[e]}
                            </th>
                            {season && (
                                <td>
                                    <Score value={season.events[e].nqs} />
                                </td>
                            )}
                            {season && (
                                <td>
                                    <Score value={season.events[e].average} />
                                </td>
                            )}
                            <td>
                                <Score value={club.events[e]} />
                            </td>
                            {season && <td className="gsheet__count">{season.events[e].meets}</td>}
                        </tr>
                    ))}
                </tbody>
            </table>
            <p className="gsheet__note">
                {club.aa != null && `Her best all-around score in club was ${fmtScore(club.aa)}. `}
                These scores come from{' '}
                <a href={club.sourceUrl} target="_blank" rel="noopener noreferrer">
                    Meet Scorebook
                </a>
                .
            </p>
        </>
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
