import { describe, expect, it } from 'vitest';
import type { Gymnast } from '../../frontend/src/lib/api';
import { contributors, pickHelp } from '../../frontend/src/lib/pickHelp';
import { eventScores } from '../../frontend/src/lib/potential';

const EVENTS = ['vault', 'bars', 'beam', 'floor'];
const gymnast = (id: number, averages: (number | null)[], more = {}) =>
    ({
        id, classYear: 'JR', injuryStatus: 'healthy',
        eventAverages: Object.fromEntries(EVENTS.map((e, i) => [e, averages[i]])),
        eventNqs: { vault: null, bars: null, beam: null, floor: null },
        events: Object.fromEntries(EVENTS.map((e, i) => [e, averages[i] != null])),
        ...more
    }) as unknown as Gymnast;
const NONE = [null, null, null, null];
const team = [gymnast(1, [9.8, 9.85, null, null]), gymnast(2, [null, 9.8, null, 9.9])];
const help = (g: Gymnast, by: 'average' | 'nqs' = 'average', canScore: Set<string> | null = null) => pickHelp([g], team, { countScore: 2, by, scores: eventScores(by), level10: (id) => (id === 9 ? 39.25 : null), canScore }).get(g.id)!;

describe('what a gymnast adds to your team', () => {
    it('counts the events with room, and only the gain on the ones that are full', () => {
        const all = help(gymnast(5, [9.7, 9.9, 9.75, 9.8]));
        // 9.7 + 9.75 + 9.8, and 9.9 takes the place of 9.8 on bars.
        expect(all.adds).toBeCloseTo(29.35);
        expect(all).toMatchObject({ note: 'Fills VT BB FX' });
        const bars = help(gymnast(6, [null, 9.81, null, null]));
        expect(bars.adds).toBeCloseTo(0.01);
        expect(bars).toMatchObject({ note: 'Little gain on UB' });
        expect(help(gymnast(6, [null, 9.5, null, null])).adds).toBe(0);
    });
    it('shows no number, never a zero, when there is nothing to go by', () => {
        expect(help(gymnast(9, NONE, { classYear: 'FR' }))).toMatchObject({ adds: null, note: 'FR · Level 10 high 39.25' });
        expect(help(gymnast(7, NONE), 'average', new Set())).toMatchObject({ adds: null, note: 'No 2026 scores' });
        // Freshman leagues go by Level 10 scores, so nobody is held to last season's.
        expect(help(gymnast(7, NONE))).toMatchObject({ adds: null, note: 'No Level 10 high' });
        expect(help(gymnast(7, [9.8, null, null, null]), 'nqs', new Set(['7:vault']))).toMatchObject({ adds: null, note: 'No NQS' });
        expect(help(gymnast(7, [9.8, null, null, null]), 'average', new Set())).toMatchObject({ adds: null, note: 'Not likely to count' });
        expect(help(gymnast(7, [9.8, 9.8, 9.8, 9.8], { injuryStatus: 'long_term' }))).toMatchObject({ adds: null, note: 'Long term injury' });
    });
    it('says all 4 on an empty team', () => {
        const g = gymnast(5, [9.7, 9.9, 9.75, 9.8]);
        const { adds, note } = pickHelp([g], [], { countScore: 2, by: 'average', scores: eventScores('average'), level10: () => null, canScore: null }).get(5)!;
        expect(note).toBe('Fills all 4');
        expect(adds).toBeCloseTo(39.15);
    });
});

describe('who could score for a team', () => {
    const at = (school: number, id: number, vault: number, injuryStatus = 'healthy') => gymnast(id, [vault, null, null, null], { team: { id: school }, injuryStatus });
    const everyone = [at(1, 1, 9.9), at(1, 2, 9.85), at(1, 3, 9.8), at(1, 4, 9.75), at(1, 5, 9.7), at(1, 6, 9.65), at(1, 7, 9.95), at(1, 8, 9.99, 'long_term'), at(2, 9, 9.1)];
    const regular = new Set(everyone.filter((g) => g.id !== 7).map((g) => `${g.id}:vault`));
    it('is the five best averages at each school, among those with enough scores', () => {
        // 7 has too few scores and 8 is out, so neither takes a place from 5. 9 is at a small school.
        expect([...contributors(everyone, regular)].sort()).toEqual(['1:vault', '2:vault', '3:vault', '4:vault', '5:vault', '9:vault']);
    });
    it('counts everyone level with the fifth', () => {
        expect(contributors([...everyone, at(1, 10, 9.7)], new Set([...regular, '10:vault'])).has('10:vault')).toBe(true);
    });
    it('never holds your own team to that, so a full event stays full', () => {
        const g = gymnast(5, [null, 9.9, null, 9.7]);
        // Two on bars already, and only one on floor.
        const { adds, note } = pickHelp([g], team, { countScore: 2, by: 'average', scores: eventScores('average'), level10: () => null, canScore: new Set(['5:bars']) }).get(5)!;
        expect(adds).toBeCloseTo(0.1);
        expect(note).toBe('Little gain on UB');
        const floor = pickHelp([g], team, { countScore: 2, by: 'average', scores: eventScores('average'), level10: () => null, canScore: new Set(['5:floor']) }).get(5)!;
        expect(floor).toMatchObject({ note: 'Fills FX' });
        expect(floor.adds).toBeCloseTo(9.7);
    });
    it('keeps an event full when a teammate has no NQS', () => {
        const g = gymnast(5, [null, 9.9, null, null], { eventNqs: { vault: null, bars: 9.82, beam: null, floor: null } });
        const { adds, note } = help(g, 'nqs', new Set(['5:bars']));
        expect(note).toBe('Little gain on UB');
        expect(adds).toBeCloseTo(0.02);
    });
});
