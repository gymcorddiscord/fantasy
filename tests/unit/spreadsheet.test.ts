import { describe, expect, it } from 'vitest';
import { toCsv } from '../../frontend/src/lib/spreadsheet';

describe('spreadsheet', () => {
    it('keeps accents, commas and quotes, and rounds scores', () => {
        expect(toCsv([['Name', 'School', 'VT NQS'], ['Zoë Núñez', 'College, The "Big" One', 9.87499999], ['Ann O’Neil', null, null]])).toBe(
            '\uFEFFName,School,VT NQS\r\nZoë Núñez,"College, The ""Big"" One",9.875\r\nAnn O’Neil,,\r\n'
        );
    });
    it('never lets text run as a formula', () => {
        expect(toCsv([['=1+1', '+1', '-1', '@A1', ' =1', 'Smith-Jones', -1]])).toBe("\uFEFF'=1+1,'+1,'-1,'@A1,' =1,Smith-Jones,-1\r\n");
    });
});
