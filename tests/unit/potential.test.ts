import { describe, expect, it } from 'vitest';
import type { Gymnast } from '../../frontend/src/lib/api';
import type { SeasonStats } from '../../frontend/src/lib/poolStats';
import { eventScores, potentialScores, teamPotential } from '../../frontend/src/lib/potential';

const all = (v: number | null) => ({ vault: v, bars: v, beam: v, floor: v });
const gymnast = (id: number, average: number | null, nqs: number | null, injuryStatus = 'healthy') =>
    ({ id, eventAverages: all(average), eventNqs: all(nqs), events: { vault: true, bars: true, beam: true, floor: true }, injuryStatus }) as unknown as Gymnast;
const team = [gymnast(1, 9.9, null), gymnast(2, 9.7, 9.75), gymnast(3, 9.6, 9.8), gymnast(4, 9.95, 9.95, 'long_term')];
const season = { 1: { vault: { high: 9.925, median: 9.85 } }, 2: { vault: { high: 10, median: 9.7 } }, 3: { vault: { high: 9.8, median: 9.725 } } } as unknown as SeasonStats;
const vault = (countScore: number, scores = eventScores('average')) => {
    const { score, best, short, unscored } = teamPotential(team, countScore, scores).events.vault;
    return { score, best: best.map((g) => g.id), short, unscored };
};

describe('scoring potential', () => {
    it('counts whoever is best by the score that’s picked, never someone out for the season', () => {
        expect(vault(2)).toEqual({ score: 19.6, best: [1, 2], short: 0, unscored: 0 });
        expect(vault(2, eventScores('nqs'))).toEqual({ score: 19.55, best: [3, 2], short: 0, unscored: 0 });
        expect(vault(2, eventScores('high', season))).toEqual({ score: 19.93, best: [2, 1], short: 0, unscored: 0 });
        expect(vault(2, eventScores('median', season))).toEqual({ score: 19.58, best: [1, 3], short: 0, unscored: 0 });
    });
    it('tells a missing gymnast from a gymnast without an NQS', () => {
        expect(vault(4)).toMatchObject({ short: 1, unscored: 0 });
        expect(vault(4, eventScores('nqs'))).toMatchObject({ short: 1, unscored: 1 });
    });
    it('adds up the events', () => {
        expect(teamPotential(team, 1).total).toBeCloseTo(39.6);
        expect(teamPotential([], 3).total).toBe(0);
    });
});

describe('the scores a league can choose from', () => {
    const freshman = { eventAverages: { vault: null, bars: null, beam: null, floor: null } } as unknown as Gymnast;
    const redshirt = { eventAverages: { vault: 9.8, bars: null, beam: null, floor: null } } as unknown as Gymnast;
    it('is Level 10 only among freshmen, with any other limit too', () => {
        for (const limit of ['freshmen', 'freshmen+conference:SEC', 'freshmen+one_per_school']) expect(potentialScores(limit, [freshman])).toEqual(['club']);
        expect(potentialScores('freshmen', [freshman, redshirt])).toEqual(['club', 'average', 'nqs', 'median', 'high']);
        for (const limit of [null, 'conference:SEC', 'one_per_school']) expect(potentialScores(limit, [freshman])).toEqual(['average', 'nqs', 'median', 'high']);
    });
});
