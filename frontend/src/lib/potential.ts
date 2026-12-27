import type { Gymnast } from './api';
import type { ClubHighs } from './clubHighs';
import { freshmenOnly, type PoolLimit } from './draftPool';
import { Event, EVENTS } from './lineups';
import { collegeEvents, type SeasonStats } from './poolStats';

/**
 * The scores a team's potential can be worked out from. College scores are from last season. 'club' is a freshman's
 * best Level 10 scores, for leagues of freshmen. Elsewhere they're only added to college scores in a picture, when someone asks for it (withClubHighs).
 */
export type PotentialScore = 'average' | 'nqs' | 'median' | 'high' | 'club';
/** Null: she doesn't have one. Undefined: nobody knows what she competes. */
export type EventScores = (g: Gymnast) => Record<Event, number | null | undefined>;

export const POTENTIAL_SCORES: Record<PotentialScore, { label: string; /** In a row of four or five buttons on a phone. */ short?: string; /** After "Scoring potential". */ by: string; /** Before both sides' totals, where it's tight. */ sides: string; one: string; /** After "No", in an empty spot of the picture. */ none?: string; many: string }> = {
    average: { label: 'Average', by: 'by average', sides: 'Potential', one: 'average', many: 'averages' },
    nqs: { label: 'NQS', by: 'by NQS', sides: 'By NQS', one: 'NQS', many: 'NQS' },
    median: { label: 'Median', by: 'by median', sides: 'By median', one: 'median', many: 'medians' },
    high: { label: 'Season high', short: 'High', by: 'by season high', sides: 'By high', one: 'season high', many: 'season highs' },
    club: { label: 'Level 10 high', short: 'Level 10', by: 'by Level 10 high', sides: 'By Level 10', one: 'Level 10 high', none: 'score', many: 'Level 10 highs' }
};

const averages: EventScores = (g) => g.eventAverages;

const COLLEGE: PotentialScore[] = ['average', 'nqs', 'median', 'high'];
/** The scores a league can choose from, the one to start with first. Freshmen have no college scores until one of them redshirts. */
export const potentialScores = (limit: PoolLimit, gymnasts: Gymnast[]): PotentialScore[] =>
    freshmenOnly(limit) ? ['club', ...(gymnasts.some((g) => EVENTS.some((e) => g.eventAverages[e] != null)) ? COLLEGE : [])] : COLLEGE;

const NOT_KNOWN = { vault: undefined, bars: undefined, beam: undefined, floor: undefined };
/** What each gymnast's events count as. Medians and season highs come from `season` (useSeasonStats or api.allScoreMetrics) and Level 10 highs from `clubHighs`. */
export function eventScores(by: PotentialScore, season: SeasonStats | null = null, clubHighs?: ReadonlyMap<number, ClubHighs>): EventScores {
    if (by === 'average') return averages;
    if (by !== 'club') return (g) => collegeEvents(g, by, season);
    return (g) => {
        const high = clubHighs?.get(g.id);
        // Level 9 is scored more easily, so it isn't added up with Level 10.
        return high?.level === '10' ? high.events : NOT_KNOWN;
    };
}

/** Her Level 10 highs, if she has no college scores to go by. */
export const onlyClubHigh = (g: Gymnast, clubHighs: ReadonlyMap<number, ClubHighs>) => {
    const high = clubHighs.get(g.id);
    return high?.level === '10' && EVENTS.every((e) => g.eventAverages[e] == null) ? high : undefined;
};
/** College scores, with Level 10 highs for the freshmen who don't have any. */
export const withClubHighs =
    (scores: EventScores, clubHighs: ReadonlyMap<number, ClubHighs>): EventScores =>
    (g) =>
        onlyClubHigh(g, clubHighs)?.events ?? scores(g);

const hundredths = (v: number) => Math.round(v * 100 + 1e-6) / 100;

export interface EventPotential {
    /** How many gymnasts compete it. */
    up: number;
    score: number;
    /** Whose scores count, best first. */
    best: Gymnast[];
    /** How many more gymnasts it takes to fill every score that counts. */
    short: number;
    /** Scores left empty though there are gymnasts for them, because they don't have this kind. NQS takes six meets, and not every freshman's club scores are known. */
    unscored: number;
}

export interface Potential {
    events: Record<Event, EventPotential>;
    total: number;
}

/** The best scores on each event, as many as the league counts, added up. Gymnasts out for the season don't count. */
export function teamPotential(gymnasts: Gymnast[], countScore: number, scores: EventScores = averages): Potential {
    const able = gymnasts.filter((g) => g.injuryStatus !== 'long_term').map((g) => ({ g, s: scores(g) }));
    const events = Object.fromEntries(
        EVENTS.map((e): [Event, EventPotential] => {
            const best = able
                .filter(({ s }) => s[e] != null)
                .sort((a, b) => b.s[e]! - a.s[e]!)
                .slice(0, countScore);
            const short = countScore - Math.min(countScore, Math.max(best.length, able.filter(({ g, s }) => g.eventAverages[e] != null || s[e] !== null).length));
            return [e, { up: able.filter(({ g, s }) => g.events[e] || s[e] != null).length, score: hundredths(best.reduce((sum, { s }) => sum + s[e]!, 0)), best: best.map(({ g }) => g), short, unscored: countScore - best.length - short }];
        })
    ) as Record<Event, EventPotential>;
    return { events, total: EVENTS.reduce((sum, e) => sum + events[e].score, 0) };
}

/** A side's potential: its teams' added up, the way a side's score is its teams' scores added up. */
export function sidePotential(rosters: Gymnast[][], countScore: number, scores?: EventScores) {
    const teams = rosters.map((r) => teamPotential(r, countScore, scores));
    const sum = (of: (t: Potential) => number) => teams.reduce((n, t) => n + of(t), 0);
    const events = Object.fromEntries(EVENTS.map((e) => [e, { score: sum((t) => t.events[e].score), unscored: sum((t) => t.events[e].unscored) }])) as Record<Event, { score: number; unscored: number }>;
    return { teams, events, total: sum((t) => t.total) };
}

export interface TeamTotal {
    total: number;
    /** How many gymnasts it's from. */
    picks: number;
    /** Only once the draft is over. Before that, whoever picked last looks ahead. Null too while a team has nothing to score. */
    place: number | null;
}

/** Every team's potential, by team id. Teams that are level share a place. */
export function teamTotals(ids: number[], roster: (id: number) => Gymnast[], countScore: number, scores: EventScores, done: boolean): Map<number, TeamTotal> {
    const teams = ids.map((id) => ({ id, picks: roster(id).length, total: hundredths(teamPotential(roster(id), countScore, scores).total) }));
    return new Map(teams.map(({ id, picks, total }) => [id, { total, picks, place: done && total > 0 ? 1 + teams.filter((t) => t.total > total).length : null }]));
}
