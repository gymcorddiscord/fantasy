import { expect, test } from 'vitest';
import { shortOpponent } from '../../frontend/src/lib/opponents';

test('Opponents go by the short names fans use, and the rest keep their own', () => {
    expect(['Gustavus Adolphus', 'Arizona State', 'Alabama', 'Missouri'].map(shortOpponent)).toEqual(['Gustavus', 'ASU', 'Bama', 'Mizzou']);
    // Two schools are OSU, so each has its own.
    expect(['Ohio State', 'Oregon State'].map(shortOpponent)).toEqual(['tOSU', 'OrSU']);
    expect(["Texas Woman's", 'William & Mary', 'UW-La Crosse', 'Big Ten Conference'].map(shortOpponent)).toEqual(['TWU', 'W&M', 'La Crosse', 'Big Ten']);
    // The rest stay whole.
    expect(['Arizona', 'Boise State', 'Ball State', 'SFM Collegiate Quad', 'NCGA Championships'].map(shortOpponent)).toEqual(['Arizona', 'Boise State', 'Ball State', 'SFM Collegiate Quad', 'NCGA Championships']);
});
