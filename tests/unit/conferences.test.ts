import { expect, it } from 'vitest';
import { byConference, lineAbove } from '../../frontend/src/lib/conferences';

const sorted = (...list: string[]) => list.sort(byConference);

it('puts the four picked most first, then the rest A to Z', () => {
    const list = sorted('WIAC', 'ACC', 'Pac-12', 'Big 12', 'EAGL', 'SEC', 'Big Ten');
    expect(list).toEqual(['SEC', 'Big Ten', 'Big 12', 'ACC', 'EAGL', 'Pac-12', 'WIAC']);
    expect(lineAbove(list)).toBe('EAGL');
});

it('has a line only between the two groups', () => {
    expect(lineAbove(sorted('MAC', 'ACC'))).toBe('MAC');
    expect(lineAbove(sorted('WIAC', 'NCGA'))).toBeNull();
    expect(lineAbove(sorted('SEC', 'ACC'))).toBeNull();
    expect(lineAbove([])).toBeNull();
});
