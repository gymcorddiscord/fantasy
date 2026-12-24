import { describe, expect, it } from 'vitest';
import type { ClubHighs } from '../../frontend/src/lib/clubHighs';
import type { Event, SelectionMap } from '../../frontend/src/lib/lineups';
import type { SeasonMetrics } from '../../frontend/src/lib/metrics';
import { projectTotal } from '../../frontend/src/lib/projected';

type Averages = Record<number, Partial<Record<Event, number>>>;
const season = (averages: Averages) => Object.fromEntries(Object.entries(averages).map(([id, by]) => [id, Object.fromEntries(Object.entries(by).map(([e, average]) => [e, { average }]))]));
const metrics = (current: Averages, last: Averages = {}) => ({ current: season(current), lastSeason: season(last) }) as unknown as SeasonMetrics;
const up = (picks: Record<number, Event[]>): SelectionMap => new Map(Object.entries(picks).map(([id, events]) => [Number(id), new Set(events)]));
const high = (vault: number, level = '10') => ({ level, events: { vault, bars: null, beam: null, floor: null }, aa: null, sourceUrl: '' }) as ClubHighs;

describe('projected total', () => {
    const scores = metrics({ 1: { vault: 9.9, bars: 9.8 }, 2: { vault: 9.8 }, 3: { vault: 9.7 } });

    it('adds up the best averages on each event, only from gymnasts who are up', () => {
        const project = (picks: Record<number, Event[]>) => projectTotal({ able: [1, 2, 3], selections: up(picks), metrics: scores, countScore: 2 });
        expect(project({ 1: ['vault'], 3: ['vault'] })).toEqual({ total: 19.6, from: 'average', noScore: 0 });
        expect(project({ 1: ['vault', 'bars'], 2: ['vault'], 3: ['vault'] }).total).toBe(29.5);
        expect(project({}).total).toBe(0);
    });

    it('leaves out anyone who can’t score that week', () => {
        expect(projectTotal({ able: [2, 3], selections: up({ 1: ['vault'], 2: ['vault'] }), metrics: scores, countScore: 2 }).total).toBe(9.8);
    });

    it('uses last season until she competes the event', () => {
        const last = { 1: { vault: 9.5 }, 2: { vault: 9.6 } };
        const project = (current: Averages) => projectTotal({ able: [1, 2], selections: up({ 1: ['vault'], 2: ['vault'] }), metrics: metrics(current, last), countScore: 2 });
        expect(project({})).toEqual({ total: 19.1, from: 'lastSeason', noScore: 0 });
        expect(project({ 1: { vault: 9.9 } })).toEqual({ total: 19.5, from: 'average', noScore: 0 });
    });

    it('counts who is up without any score', () => {
        expect(projectTotal({ able: [1, 7, 8], selections: up({ 1: ['beam'], 7: ['vault', 'bars'] }), metrics: scores, countScore: 2 })).toMatchObject({ total: 0, noScore: 1 });
    });

    it('goes by Level 10 highs in a league of freshmen until the first college scores, and never adds up both', () => {
        const clubHighs = new Map([[1, high(9.95)], [2, high(9.9)], [3, high(10, '9')]]);
        const project = (current: Averages) => projectTotal({ able: [1, 2, 3], selections: up({ 1: ['vault'], 2: ['vault'], 3: ['vault'] }), metrics: metrics(current), countScore: 3, clubHighs });
        expect(project({})).toEqual({ total: 19.85, from: 'club', noScore: 1 });
        expect(project({ 1: { vault: 9.7 } })).toEqual({ total: 9.7, from: 'average', noScore: 2 });
    });
});
