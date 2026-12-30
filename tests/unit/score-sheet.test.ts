import { expect, it, vi } from 'vitest';

vi.mock('../../frontend/src/lib/supabase', () => ({ supabase: {} }));
const { eventTotal, findByName, readScore, showScore } = await import('../../frontend/src/lib/scoreSheet');

it('reads a score typed with or without the point', () => {
    const cases: [string, number | null | undefined][] = [
        ['9875', 9.875], ['9.875', 9.875], ['9,875', 9.875], [' 985 ', 9.85], ['99', 9.9], ['9', 9], ['9.', 9], ['98625', 9.8625],
        ['10', 10], ['100', 10], ['10000', 10], ['10.0', 10], ['10.000', 10],
        ['', null], ['  ', null],
        ['0', undefined], ['0.0', undefined], ['10.05', undefined], ['98.75', undefined], ['9.87.5', undefined], ['-9.8', undefined], ['abc', undefined], ['987500', undefined]
    ];
    for (const [text, score] of cases) expect(readScore(text), `“${text}”`).toBe(score);
});

it('reads back what it shows', () => {
    for (const s of [9.875, 9.8625, 10, 9.9, 0.5]) expect(readScore(showScore(s))).toBe(s);
    expect([9.875, 9.8625, 10].map(showScore)).toEqual(['9.875', '9.8625', '10.000']);
});

it('adds up the best five', () => {
    expect(eventTotal([9.9, 9.8, 9.7, 9.6, 9.5, 5])).toBeCloseTo(48.5);
    expect(eventTotal([])).toBe(0);
});

it('finds a gymnast by last name first, in the school being typed', () => {
    const g = (id: number, firstName: string, lastName: string, teamId: number) => ({ id, firstName, lastName, teamId });
    const all = [g(1, 'Jordan', 'Chiles', 1), g(2, 'Chloe', 'Cho', 2), g(3, 'Ana', 'Pérez', 2), g(4, 'Bo', "O'Neal", 1)];
    expect(findByName(all, 'ch', 1)?.id).toBe(1);
    expect(findByName(all, 'ch', 2)?.id).toBe(2);
    expect(findByName(all, 'chl', 1)?.id).toBe(2);
    expect(findByName(all, 'pere', 1)?.id).toBe(3);
    expect(findByName(all, "o'n", 2)?.id).toBe(4);
    expect(findByName(all, 'zz', 1)).toBeUndefined();
});
