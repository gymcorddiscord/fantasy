import type { Gymnast, NcaaTeam } from './api';
import { clubHighLabel, compareClubHighs, type ClubHighs } from './clubHighs';
import { drawDraftImage, type DraftImage } from './draftImage';
import { EVENTS, EVENT_LONG, EVENT_SHORT, Event, fmtScore } from './lineups';
import { schoolStripe } from '../components/DraftTeamArt';
import { POTENTIAL_SCORES, eventScores, onlyClubHigh, teamPotential, withClubHighs, type EventScores, type Potential, type PotentialScore } from './potential';
import type { SeasonStats } from './poolStats';

const hundredths = (v: number) => Math.round(v * 100 + 1e-6) / 100;
/** The stripe of an empty spot. */
export const EMPTY = '#35354F';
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
    mine: Potential;
    /** Which scores it's all worked out from. */
    score: PotentialScore;
    scores: EventScores;
    total: Place;
    by: Record<Event, Place>;
    highlights: Highlight[];
    /** False when ranks are left out, or no other team has gymnasts yet: being first of one means nothing. */
    ranked: boolean;
    /** A team nobody has a college score on, like all freshmen: its gymnasts, best club high first, to show instead of four empty events. */
    unscored: { name: string; detail: string; stripe: string }[];
    /** Gymnasts whose Level 10 highs are added to the others' college scores. */
    fromClub: ReadonlySet<Gymnast>;
}

/** A team's scoring potential, where that ranks in its league, and a few things worth noticing. The finished draft and Share team stats both use it. */
export function teamReport(rosters: ReadonlyMap<number, Gymnast[]>, teamId: number, countScore: number, clubHighs: ReadonlyMap<number, ClubHighs>, { drafted = false, ranks = true, score = 'average', season = null, addClubHighs = false }: { /** Right after a draft, gymnasts are picks. */ drafted?: boolean; ranks?: boolean; score?: PotentialScore; /** Needed for medians and season highs. */ season?: SeasonStats | null; /** Freshmen without college scores count with their Level 10 highs, on every team. */ addClubHighs?: boolean } = {}): TeamReport {
    const gymnasts = rosters.get(teamId) ?? [];
    const college = eventScores(score, season, clubHighs);
    const adding = addClubHighs && score !== 'club';
    const scores = adding ? withClubHighs(college, clubHighs) : college;
    const fromClub = new Set(adding ? gymnasts.filter((g) => onlyClubHigh(g, clubHighs)) : []);
    const mine = teamPotential(gymnasts, countScore, scores);
    const all = [...rosters].map(([id, team]) => (id === teamId ? mine : teamPotential(team, countScore, scores)));
    const place = (of: (p: Potential) => number): Place => {
        const league = all.map((p) => hundredths(of(p)));
        const you = hundredths(of(mine));
        return { score: you, rank: league.filter((v) => v > you).length + 1, lead: you - league.reduce((a, b) => a + b, 0) / league.length };
    };
    const by = Object.fromEntries(EVENTS.map((e) => [e, place((p) => p.events[e].score)])) as Record<Event, Place>;
    const ranked = ranks && rosters.size > 1;
    // Averages, medians, highs and NQS are all college scores, so spots without this kind still count as having some. Without any Level 10 highs there's nothing.
    const unscored =
        EVENTS.some((e) => mine.events[e].best.length + (score === 'club' ? 0 : mine.events[e].unscored) > 0)
            ? []
            : [...gymnasts]
                  .sort((a, b) => compareClubHighs(clubHighs.get(a.id), clubHighs.get(b.id), 'all'))
                  .map((g) => ({ name: g.lastName, detail: (clubHighs.has(g.id) && clubHighLabel(clubHighs.get(g.id)!, 'all')) || '–', stripe: schoolStripe(g.team).onDark }));
    return { mine, total: place((p) => p.total), by, highlights: highlightsOf(gymnasts, by, college, clubHighs, drafted, ranked, score === 'club'), ranked, unscored, fromClub, score, scores };
}

/** The school with the most gymnasts. Null when no school has two. */
function topSchool(gymnasts: Gymnast[]) {
    const counts = new Map<number, { team: NcaaTeam; n: number }>();
    for (const g of gymnasts) counts.set(g.team.id, { team: g.team, n: (counts.get(g.team.id)?.n ?? 0) + 1 });
    const [first, second] = [...counts.values()].sort((a, b) => b.n - a.n);
    return first && first.n > 1 ? { ...first, tied: second?.n === first.n } : null;
}

/** Each one is left out when there's nothing to show. */
function highlightsOf(gymnasts: Gymnast[], by: Record<Event, Place>, scores: EventScores, clubHighs: ReadonlyMap<number, ClubHighs>, drafted: boolean, ranked: boolean, freshmenOnly: boolean): Highlight[] {
    const school = topSchool(gymnasts);
    const event = best(EVENTS.filter((e) => by[e].score > 0), (e) => (ranked ? -by[e].rank * 1000 + by[e].lead : by[e].score));

    const allAround = (g: Gymnast) => EVENTS.reduce((sum, e) => sum + scores(g)[e]!, 0);
    // Her best four events from different meets aren't an all-around score, so among freshmen it's their best real one, below.
    const aa = freshmenOnly ? undefined : best(gymnasts.filter((g) => g.injuryStatus !== 'long_term' && EVENTS.every((e) => scores(g)[e] != null)), allAround);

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
    if (event) items.push({ label: 'Best event', name: EVENT_LONG[event], detail: by[event].score.toFixed(2), rank: ranked ? by[event].rank : undefined });
    if (aa) items.push(one('Top all-arounder', aa, `${hundredths(allAround(aa)).toFixed(2)} AA`));
    if (freshman) items.push(one(freshmenOnly ? (withAa.length > 0 ? 'Top all-arounder' : 'Top score') : 'Top freshman', freshman.g, `${clubHighLabel(freshman.high, 'all')}${freshmenOnly ? '' : ', Level 10 high'}`));
    return items;
}

export interface PictureOptions {
    /** Says which scores it uses, for a picture where people can choose. */
    named?: boolean;
    highlights?: boolean;
    /** The team's gymnasts, to also show the ones that don't count on any event. */
    roster?: Gymnast[];
    /** Everyone's full name and school instead of who counts on each event. No highlights or ranks. */
    names?: Gymnast[];
}

/** The picture of a team: its highlights, its scoring potential, and whose scores count on each event. */
export function drawTeamReport({ mine, total, by, highlights, ranked, unscored, fromClub, score, scores }: TeamReport, about: Pick<DraftImage, 'kicker' | 'leagueName' | 'teamName' | 'colors'>, { named = false, highlights: withHighlights = true, roster = [], names: everyone }: PictureOptions = {}) {
    const shown = ({ score, rank }: Place) => (score > 0 ? { score: score.toFixed(2), rank: ranked ? rank : undefined } : { score: '–' });
    const stripe = (g: Gymnast) => schoolStripe(g.team).onDark;
    const events: DraftImage['events'] = EVENTS.map((e) => ({
        name: EVENT_SHORT[e],
        ...shown(by[e]),
        // A spot nobody has this kind of score for shows as one, so a low total explains itself.
        gymnasts: [
            ...mine.events[e].best.map((g) => ({ name: g.lastName, detail: `${fmtScore(scores(g)[e])}${fromClub.has(g) ? '*' : ''}`, stripe: stripe(g) })),
            ...Array.from({ length: mine.events[e].unscored }, () => ({ name: '–', detail: `No ${POTENTIAL_SCORES[score].none ?? POTENTIAL_SCORES[score].one}`, stripe: EMPTY }))
        ]
    }));
    const counted = new Set(EVENTS.flatMap((e) => mine.events[e].best));
    const rest = roster.filter((g) => !counted.has(g));
    if (rest.length > 0) events.push({ name: 'Also on the team', gymnasts: rest.map((g) => ({ name: g.lastName, detail: g.team.shortName, stripe: stripe(g) })), words: true });
    const scored = unscored.length === 0;
    // Highs run higher than averages, so the picture says when it has both.
    const clubCounts = EVENTS.some((e) => mine.events[e].best.some((g) => fromClub.has(g)));
    if (everyone)
        return drawDraftImage({
            ...about,
            scoreName: named ? POTENTIAL_SCORES[score].by : undefined,
            note: clubCounts ? 'Includes Level 10 highs for freshmen' : undefined,
            total: scored ? { score: shown(total).score } : undefined,
            highlights: [],
            events: scored ? EVENTS.map((e) => ({ name: EVENT_SHORT[e], score: shown(by[e]).score, gymnasts: [] })) : [],
            roster: everyone.map((g) => ({ name: `${g.firstName} ${g.lastName}`, team: g.team }))
        });
    return drawDraftImage({
        ...about,
        note: clubCounts ? '* Includes Level 10 highs for freshmen' : undefined,
        scoreName: named ? POTENTIAL_SCORES[score].by : undefined,
        total: scored ? shown(total) : undefined,
        highlights: withHighlights ? highlights.map((h) => ({ ...h, stripe: h.team && schoolStripe(h.team).onDark })) : [],
        events: scored ? events : [{ name: 'Team', gymnasts: unscored }]
    });
}
