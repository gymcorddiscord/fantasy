import type { Gymnast } from './api';
import { Event, EVENTS } from './lineups';
import { collegeEvents, type SeasonStats } from './poolStats';

/** The scores a team's potential can be worked out from. All from last season. */
export type PotentialScore = 'average' | 'nqs' | 'high';
export type EventScores = (g: Gymnast) => Record<Event, number | null>;

export const POTENTIAL_SCORES: Record<PotentialScore, { label: string; /** After "Scoring potential". */ by: string; /** Before both sides' totals, where it's tight. */ sides: string; one: string; many: string }> = {
    average: { label: 'Average', by: 'by average', sides: 'Potential', one: 'average', many: 'averages' },
    nqs: { label: 'NQS', by: 'by NQS', sides: 'By NQS', one: 'NQS', many: 'NQS' },
    high: { label: 'Season high', by: 'by season high', sides: 'By high', one: 'season high', many: 'season highs' }
};

const averages: EventScores = (g) => g.eventAverages;

/** What each gymnast's events count as. Season highs come from `season` (useSeasonStats or api.allScoreMetrics); the others don't need it. */
export const eventScores = (by: PotentialScore, season: SeasonStats | null = null): EventScores => (by === 'average' ? averages : (g) => collegeEvents(g, by, season));

const hundredths = (v: number) => Math.round(v * 100 + 1e-6) / 100;

export interface EventPotential {
    /** How many gymnasts compete it. */
    up: number;
    score: number;
    /** Whose scores count, best first. */
    best: Gymnast[];
    /** How many more gymnasts it takes to fill every score that counts. */
    short: number;
    /** Scores left empty though there are gymnasts for them, because they don't have this kind. NQS takes six meets, so many don't have one. */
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
            const short = countScore - Math.min(countScore, Math.max(best.length, able.filter(({ g }) => g.eventAverages[e] != null).length));
            return [e, { up: able.filter(({ g }) => g.events[e]).length, score: hundredths(best.reduce((sum, { s }) => sum + s[e]!, 0)), best: best.map(({ g }) => g), short, unscored: countScore - best.length - short }];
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
