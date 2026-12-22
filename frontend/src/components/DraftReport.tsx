import { Button } from 'gymcord-design-system';
import { useMemo, useState } from 'react';
import type { Gymnast, NcaaTeam } from '../lib/api';
import { clubHighLabel, useClubHighs } from '../lib/clubHighs';
import { drawDraftImage, ordinal, shareImage } from '../lib/draftImage';
import type { DraftTeam } from '../lib/liveDraft';
import { EVENTS, EVENT_LONG, EVENT_SHORT, Event, fmtScore } from '../lib/lineups';
import { useToast } from './Toast';
import { DraftIcon } from './DraftIcons';
import { schoolLook, schoolStripe } from './DraftTeamArt';
import { SchoolLogo } from './SchoolLogo';
import { teamPotential } from './ScoringPotential';

const hundredths = (v: number) => Math.round(v * 100 + 1e-6) / 100;

interface Place {
    score: number;
    rank: number;
    /** How far above the league's average team. */
    lead: number;
}

const Medal = ({ rank }: { rank: number }) => <span className={`rep-medal rep-medal--${rank <= 3 ? rank : 'n'}`}>{ordinal(rank)}</span>;

/** Each team's scoring potential, and where one team ranks on it. */
function usePlaces(teams: DraftTeam[], roster: (teamId: number) => Gymnast[], teamId: number, countScore: number) {
    return useMemo(() => {
        const all = teams.map((t) => ({ id: t.id, p: teamPotential(roster(t.id), countScore) }));
        const mine = all.find((x) => x.id === teamId)!.p;
        const place = (score: (p: typeof mine) => number): Place => {
            const scores = all.map((x) => hundredths(score(x.p)));
            const you = hundredths(score(mine));
            return { score: you, rank: scores.filter((v) => v > you).length + 1, lead: you - scores.reduce((a, b) => a + b, 0) / scores.length };
        };
        return { mine, total: place((p) => p.total), by: Object.fromEntries(EVENTS.map((e) => [e, place((p) => p.events[e].score)])) as Record<Event, Place> };
    }, [teams, roster, teamId, countScore]);
}

/** What a team could score on each event, with the gymnasts whose averages count, in their school colors. */
export function DraftReport({ teams, roster, teamId, countScore, names, onOpen }: { /** What the shared image says at the top. */ names: { kicker?: string; league: string; team: string }; teams: DraftTeam[]; roster: (teamId: number) => Gymnast[]; teamId: number; countScore: number; onOpen: (g: Gymnast) => void }) {
    const { mine, total, by } = usePlaces(teams, roster, teamId, countScore);
    const gymnasts = useMemo(() => roster(teamId), [roster, teamId]);
    const highlights = useHighlights(gymnasts, by);
    const toast = useToast();
    const [busy, setBusy] = useState(false);
    const [open, setOpen] = useState(false);

    async function share() {
        setBusy(true);
        try {
            const me = teams.find((t) => t.id === teamId)!;
            const image = await drawDraftImage({
                kicker: names.kicker,
                leagueName: names.league,
                teamName: names.team,
                colors: [me.color1, me.color2],
                total: { score: total.score.toFixed(2), rank: total.rank },
                highlights: highlights.map((h) => ({ ...h, stripe: h.team && schoolStripe(h.team).onDark })),
                events: EVENTS.map((e) => ({
                    name: EVENT_SHORT[e],
                    score: by[e].score > 0 ? by[e].score.toFixed(2) : '–',
                    rank: by[e].rank,
                    gymnasts: mine.events[e].best.map((g) => ({ name: g.lastName, score: fmtScore(g.eventAverages[e]), stripe: schoolStripe(g.team).onDark }))
                }))
            });
            await shareImage(image, `${names.team.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'my-team'}-draft.png`);
        } catch {
            toast('That image didn\u2019t save. Try again.', 'warning');
        } finally {
            setBusy(false);
        }
    }

    return (
        <>
            <Highlights items={highlights} onOpen={onOpen} />
            <div className="rep">
                <div className="rep__top">
                    <h2 className="rep__total">
                        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
                            <span className="rep__label">Scoring potential</span> <strong className="rep-num">{total.score.toFixed(2)}</strong> <Medal rank={total.rank} />
                        </button>
                    </h2>
                    <Button variant="secondary" className="rep__share" icon={<DraftIcon name="share" size={18} />} disabled={busy} onClick={share}>
                        Share
                    </Button>
                </div>
                {open &&
                    EVENTS.map((e) => (
                        <section key={e} className="rep__event" aria-label={EVENT_LONG[e]}>
                            <div className="rep__head">
                                <span className="rep-ev">{EVENT_SHORT[e]}</span>
                                <span className="rep-num">{by[e].score > 0 ? by[e].score.toFixed(2) : '–'}</span>
                                <Medal rank={by[e].rank} />
                            </div>
                            <ol className="rep__names">
                                {mine.events[e].best.map((g) => (
                                    <li key={g.id}>
                                        <button type="button" className="rep__chip" style={schoolLook(g.team)} onClick={() => onOpen(g)}>
                                            <strong>{g.lastName}</strong>
                                            <span>{fmtScore(g.eventAverages[e])}</span>
                                        </button>
                                    </li>
                                ))}
                            </ol>
                        </section>
                    ))}
            </div>
        </>
    );
}

/** The school with the most picks. Null when no school was picked twice. */
function topSchool(gymnasts: Gymnast[]) {
    const counts = new Map<number, { team: NcaaTeam; n: number }>();
    for (const g of gymnasts) counts.set(g.team.id, { team: g.team, n: (counts.get(g.team.id)?.n ?? 0) + 1 });
    const [first, second] = [...counts.values()].sort((a, b) => b.n - a.n);
    return first && first.n > 1 ? { ...first, tied: second?.n === first.n } : null;
}

const best = <T,>(items: T[], score: (x: T) => number): T | undefined => items.reduce<T | undefined>((top, x) => (top === undefined || score(x) > score(top) ? x : top), undefined);

interface Highlight {
    label: string;
    name: string;
    detail: string;
    team?: NcaaTeam;
    rank?: number;
    gymnast?: Gymnast;
}

/** A few things worth noticing about a new team. Each one is left out when there's nothing to show. */
function useHighlights(gymnasts: Gymnast[], by: Record<Event, Place>): Highlight[] {
    const clubHighs = useClubHighs();
    return useMemo(() => {
        const school = topSchool(gymnasts);
        const event = best(EVENTS.filter((e) => by[e].score > 0), (e) => -by[e].rank * 1000 + by[e].lead);

        const allAround = (g: Gymnast) => EVENTS.reduce((sum, e) => sum + g.eventAverages[e]!, 0);
        const aa = best(gymnasts.filter((g) => g.injuryStatus !== 'long_term' && EVENTS.every((e) => g.eventAverages[e] != null)), allAround);

        // Club highs are only compared like with like: all-around if any freshman has one, otherwise a single event.
        const freshmen = gymnasts.flatMap((g) => {
            const high = clubHighs.get(g.id);
            return high?.level === '10' ? [{ g, high, event: Math.max(...EVENTS.map((e) => high.events[e] ?? 0)) }] : [];
        });
        const withAa = freshmen.filter((f) => f.high.aa != null);
        const freshman = withAa.length > 0 ? best(withAa, (f) => f.high.aa!) : best(freshmen, (f) => f.event);

        const one = (label: string, g: Gymnast, detail: string): Highlight => ({ label, name: `${g.firstName} ${g.lastName}`, detail, team: g.team, gymnast: g });
        const items: Highlight[] = [];
        if (school) items.push({ label: 'Most drafted school', name: school.team.shortName, detail: `${school.n} picks${school.tied ? ' (tied)' : ''}`, team: school.team });
        if (event) items.push({ label: 'Best event', name: EVENT_LONG[event], detail: by[event].score.toFixed(2), rank: by[event].rank });
        if (aa) items.push(one('Top all-arounder', aa, `${hundredths(allAround(aa)).toFixed(2)} AA`));
        if (freshman) items.push(one('Top freshman', freshman.g, `${clubHighLabel(freshman.high, 'all')}, Level 10 high`));
        return items;
    }, [gymnasts, by, clubHighs]);
}

function Highlights({ items, onOpen }: { items: Highlight[]; onOpen: (g: Gymnast) => void }) {
    return (
        <ul className="hl" aria-label="Team highlights">
            {items.map(({ label, name, detail, team, rank, gymnast }) => {
                const inside = (
                    <>
                        <span className="hl__label">{label}</span>
                        <strong className="hl__name">{name}</strong>
                        <span className="hl__detail">{detail}</span>
                        <span className="hl__mark">
                            {rank && <Medal rank={rank} />}
                            {team && <SchoolLogo team={team} size={32} />}
                        </span>
                    </>
                );
                const look = team && schoolLook(team);
                return (
                    <li key={label}>
                        {gymnast ? (
                            <button type="button" className="hl__tile" style={look} onClick={() => onOpen(gymnast)}>
                                {inside}
                            </button>
                        ) : (
                            <div className="hl__tile" style={look}>
                                {inside}
                            </div>
                        )}
                    </li>
                );
            })}
        </ul>
    );
}
