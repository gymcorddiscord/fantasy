import { expect, it } from 'vitest';
import { listGoal } from '../../frontend/src/lib/listGoal';

it('grows with the league and with the teams', () => {
    expect([4, 6, 8, 10, 12].map((teams) => listGoal(teams, 20, null, null))).toEqual([60, 80, 100, 120, 140]);
    expect([10, 15, 25].map((size) => listGoal(8, size, null, null))).toEqual([50, 80, 130]);
});

it('asks for more when the league drafts a big part of its pool', () => {
    expect(listGoal(10, 20, 'conference:SEC+conference:Big Ten', 305)).toBe(160);
    expect(listGoal(10, 20, 'division:I', 1190)).toBe(120);
    expect(listGoal(12, 50, null, null)).toBe(480);
});

it('asks for more with one gymnast per school', () => {
    expect(listGoal(8, 20, 'one_per_school', 1700)).toBe(120);
});

it('never asks for more than could help', () => {
    expect(listGoal(2, 20, null, null)).toBe(40);
    // 3 teams of 5 draft 15 in all.
    expect(listGoal(3, 5, null, null)).toBe(15);
    expect(listGoal(6, 20, 'conference:SEC+one_per_school', 104)).toBe(104);
    expect(listGoal(1, 20, null, null)).toBeNull();
});
