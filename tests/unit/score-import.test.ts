import { describe, expect, it } from 'vitest';
import { deriveWeekNumber, isValidIsoDate, parseCsv, parseScoreImportCsv } from '../../frontend/src/lib/scoreImport';

const HEADER = 'meet_date,gymnast_name,gymnast_school,event,score,meet_name,opponent,location,is_exhibition';

describe('score files', () => {
    it('reads quotes, commas and Windows line ends', () => {
        expect(parseCsv('a,"b, ""c"""\r\n1,2\r\n\r\n')).toEqual([['a', 'b, "c"'], ['1', '2']]);
    });
    it('reads a good row', () => {
        const { parsed, outcomes } = parseScoreImportCsv(`${HEADER}\n2027-01-09,Ada Archer,Amberly,VT,9.85,Opener,Birchwood,home,`);
        expect(outcomes).toEqual([]);
        expect(parsed[0]).toMatchObject({ rowNumber: 1, meetDate: '2027-01-09', gymnastName: 'Ada Archer', event: 'vault', score: 9.85 });
    });
    it('refuses bad dates, events and scores, and leaves out all-around rows', () => {
        const row = (date: string, event: string, score: string) => `${date},Ada Archer,Amberly,${event},${score},,,,`;
        const { parsed, outcomes } = parseScoreImportCsv([HEADER, row('2027-02-30', 'VT', '9.8'), row('2027-01-09', 'PB', '9.8'), row('2027-01-09', 'VT', '98'), row('2027-01-09', 'AA', '39.2')].join('\n'));
        expect(parsed).toEqual([]);
        expect(outcomes.map((o) => o.kind)).toEqual(['error', 'error', 'error', 'excluded']);
    });
    it('knows real dates', () => {
        expect(isValidIsoDate('2028-02-29')).toBe(true);
        expect(isValidIsoDate('2027-02-29')).toBe(false);
    });
    it('puts a Thursday meet in the week before', () => {
        expect(['2027-01-07', '2027-01-08', '2027-01-14', '2027-01-15'].map(deriveWeekNumber)).toEqual([0, 1, 1, 2]);
    });
});
