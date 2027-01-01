import { expect, test } from 'vitest';
import { shortOpponent } from '../../frontend/src/lib/opponents';

test('Opponents go by the short names fans use, and the rest keep their own', () => {
    expect(['Gustavus Adolphus', 'Arizona State', 'Alabama', 'Missouri'].map(shortOpponent)).toEqual(['Gustavus', 'ASU', 'Bama', 'Mizzou']);
    // Two schools are OSU, and a meet's name isn't a school.
    expect(['Ohio State', 'Oregon State', 'Arizona', 'SFM Collegiate Quad'].map(shortOpponent)).toEqual(['Ohio State', 'Oregon State', 'Arizona', 'SFM Collegiate Quad']);
});
