import type { Gymnast, NcaaTeam } from './api';
import { clubHighLabel, compareClubHighs, type ClubHighs } from './clubHighs';
import { drawDraftImage, type DraftImage } from './draftImage';
import { EVENTS, EVENT_LONG, EVENT_SHORT, Event, fmtScore } from './lineups';
import { schoolStripe } from '../components/DraftTeamArt';
import { teamPotential } from '../components/ScoringPotential';

const hundredths = (v: number) => Math.round(v * 100 + 1e-6) / 100;
const best = <T,>(items: T[], score: (x: T) => number): T | undefined => items.reduce<T | undefined>((top, x) => (top === undefined || score(x) > score(top) ? x : top), undefined);

export interface Place {
    score: number;
    rank: number;
    /** How far above the league's average team. */
    lead: number;
}

export interface Highlight {
    label: string;
    name: string;
    detail: string;
    team?: NcaaTeam;
    rank?: number;
    gymnast?: Gymnast;
}

export interface TeamReport {
    mine: ReturnType<typeof teamPotential>;
    total: Place;
    by: Record<Event, Place>;
    highlights: Highlight[];
    /** False when no other team has gymnasts yet: being first of one means nothing. */
    ranked: boolean;
    /** A team nobody has a college score on, like all freshmen: its gymnasts, best club high first, to show instead of four empty events. */
    unscored: { name: string; score: string; stripe: string }[];
}

/** A team's scoring potential, where that ranks in its league, and a few things worth noticing. The finished draft and Share your team both use it. */
export function teamReport(rosters: ReadonlyMap<number, Gymnast[]>, teamId: number, countScore: number, clubHighs: ReadonlyMap<number, ClubHighs>, drafted = false): TeamReport {
    const gymnasts = rosters.get(teamId) ?? [];
    const mine = teamPotential(gymnasts, countScore);
    const all = [...rosters].map(([id, team]) => (id === teamId ? mine : teamPotential(team, countScore)));
    const place = (score: (p: typeof mine) => number): Place => {
        const scores = all.map((p) => hundredths(score(p)));
        const you = hundredths(score(mine));
        return { score: you, rank: scores.filter((v) => v > you).length + 1, lead: you - scores.reduce((a, b) => a + b, 0) / scores.length };
    };
    const by = Object.fromEntries(EVENTS.map((e) => [e, place((p) => p.events[e].score)])) as Record<Event, Place>;
    const ranked = rosters.size > 1;
    const unscored =
        mine.total > 0
            ? []
            : [...gymnasts]
                  .sort((a, b) => compareClubHighs(clubHighs.get(a.id), clubHighs.get(b.id), 'all'))
                  .map((g) => ({ name: g.lastName, score: (clubHighs.has(g.id) && clubHighLabel(clubHighs.get(g.id)!, 'all')) || '–', stripe: schoolStripe(g.team).onDark }));
    return { mine, total: place((p) => p.total), by, highlights: highlightsOf(gymnasts, by, clubHighs, drafted, ranked), ranked, unscored };
}

/** The school with the most gymnasts. Null when no school has two. */
function topSchool(gymnasts: Gymnast[]) {
    const counts = new Map<number, { team: NcaaTeam; n: number }>();
    for (const g of gymnasts) counts.set(g.team.id, { team: g.team, n: (counts.get(g.team.id)?.n ?? 0) + 1 });
    const [first, second] = [...counts.values()].sort((a, b) => b.n - a.n);
    return first && first.n > 1 ? { ...first, tied: second?.n === first.n } : null;
}

/** Each one is left out when there's nothing to show. */
function highlightsOf(gymnasts: Gymnast[], by: Record<Event, Place>, clubHighs: ReadonlyMap<number, ClubHighs>, drafted: boolean, ranked: boolean): Highlight[] {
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
    if (school) items.push({ label: drafted ? 'Most drafted school' : 'Most gymnasts from', name: school.team.shortName, detail: `${school.n} ${drafted ? 'picks' : 'gymnasts'}${school.tied ? ' (tied)' : ''}`, team: school.team });
    // With nobody to compare to, every event is as good as the next.
    if (event && ranked) items.push({ label: 'Best event', name: EVENT_LONG[event], detail: by[event].score.toFixed(2), rank: by[event].rank });
    if (aa) items.push(one('Top all-arounder', aa, `${hundredths(allAround(aa)).toFixed(2)} AA`));
    if (freshman) items.push(one('Top freshman', freshman.g, `${clubHighLabel(freshman.high, 'all')}, Level 10 high`));
    return items;
}

/** The picture of a team: its highlights, its scoring potential, and whose averages count on each event. */
export function drawTeamReport({ mine, total, by, highlights, ranked, unscored }: TeamReport, names: Pick<DraftImage, 'kicker' | 'leagueName' | 'teamName' | 'colors'>) {
    const shown = ({ score, rank }: Place) => (score > 0 ? { score: score.toFixed(2), rank: ranked ? rank : undefined } : { score: '–' });
    return drawDraftImage({
        ...names,
        total: unscored.length > 0 ? undefined : shown(total),
        highlights: highlights.map((h) => ({ ...h, stripe: h.team && schoolStripe(h.team).onDark })),
        events: unscored.length > 0 ? [{ name: 'Team', score: '', gymnasts: unscored }] : EVENTS.map((e) => ({
            name: EVENT_SHORT[e],
            ...shown(by[e]),
            gymnasts: mine.events[e].best.map((g) => ({ name: g.lastName, score: fmtScore(g.eventAverages[e]), stripe: schoolStripe(g.team).onDark }))
        }))
    });
}
