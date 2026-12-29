import { describe, expect, it } from 'vitest';
import type { Gymnast } from '../../frontend/src/lib/api';
import { matchGymnastName } from '../../frontend/src/lib/nameMatch';
import { matchPaste, namesFromPaste } from '../../frontend/src/lib/pasteList';
import { rankBySearch, rankSchools } from '../../frontend/src/lib/search';

const school = (slug: string, name: string, shortName = name) => ({ id: 1, slug, name, shortName });
const GREENVILLE = school('greenville', 'Greenville');
const BOWLING_GREEN = school('bowling-green', 'Bowling Green');
const GEORGIA = school('georgia', 'Georgia');
const PENN_STATE = school('penn-state', 'Penn State');
const TEXAS_WOMANS = school('texas-woman-s', "Texas Woman's");

let id = 0;
const g = (firstName: string, lastName: string, team = GEORGIA) => ({ id: ++id, firstName, lastName, team }) as unknown as Gymnast;
const names = (list: { firstName: string; lastName: string }[]) => list.map((x) => `${x.firstName} ${x.lastName}`);

describe('search', () => {
    it('puts an exact last name first, then schools that start with it, then later words', () => {
        const pool = [g('Zoe', 'Hill', BOWLING_GREEN), g('Mia', 'Stone', GREENVILLE), g('Ava', 'Green'), g('Ida', 'Greenberg')];
        expect(names(rankBySearch(pool, 'green'))).toEqual(['Ava Green', 'Ida Greenberg', 'Mia Stone', 'Zoe Hill']);
    });
    it('ignores accents, apostrophes and missing spaces', () => {
        const pool = [g('Zoé', "O'Brien"), g('Ana', 'Diaz-Long'), g('Kim', 'Park', TEXAS_WOMANS)];
        expect(names(rankBySearch(pool, 'zoe obrien'))).toEqual(["Zoé O'Brien"]);
        expect(names(rankBySearch(pool, 'diazlong'))).toEqual(['Ana Diaz-Long']);
        expect(names(rankBySearch(pool, 'texas womans'))).toEqual(['Kim Park']);
    });
    it('takes a name and school in either order', () => {
        const pool = [g('Sue', 'Smith', PENN_STATE), g('Sue', 'Smith', GEORGIA)];
        expect(rankBySearch(pool, 'smith penn')).toEqual([pool[0]]);
    });
    it('knows school initials, only when typed in full', () => {
        expect(rankSchools([GEORGIA, PENN_STATE], 'uga')).toEqual([GEORGIA]);
        expect(rankSchools([GEORGIA, PENN_STATE], 'ug')).toEqual([]);
        expect(rankSchools([GEORGIA, PENN_STATE], 'psu')).toEqual([PENN_STATE]);
    });
    it('keeps everyone, in order, when the box is empty', () => {
        const pool = [g('B', 'B'), g('A', 'A')];
        expect(rankBySearch(pool, '  ')).toEqual(pool);
    });
});

describe('a pasted draft list', () => {
    it('copes with a huge paste', () => {
        const pool = Array.from({ length: 2200 }, (_, i) => g(`Name${i}`, 'Walker'));
        const start = Date.now();
        for (const text of [Array.from({ length: 20000 }, (_, i) => `Nobody Number${i}`).join('\n'), 'x'.repeat(200000), '('.repeat(200000), '\n'.repeat(300000), `${'a\t'.repeat(50000)}`]) matchPaste(text, pool);
        // About 2 seconds here. GitHub's computers can take three times as long, and a real slowdown takes minutes.
        expect(Date.now() - start).toBeLessThan(15000);
    }, 20000);
    it('leaves out the other columns of a spreadsheet, even with school names we don’t know', () => {
        const pool = [g('Ava', 'Green'), g('Grace', 'Walker'), g('Mia', 'Stone')];
        // The misspelled one stays, so someone gets to look at it.
        expect(namesFromPaste('Ava Green\tUGA\nGrace Walker\tOle Miss\r\nMia Ston\tLIU', pool)).toEqual(['Ava Green', 'Grace Walker', 'Mia Ston']);
        expect(namesFromPaste('First\tLast\tSchool\nAva\tGreen\tUGA\nGrace\tWalker\tLIU\nMia\tStone\tLIU', pool)).toEqual(['Ava Green', 'Grace Walker', 'Mia Stone']);
        expect(namesFromPaste('Green\tAva\nWalker\tGrace', pool)).toEqual(['Ava Green', 'Grace Walker']);
        expect(namesFromPaste('Green, Ava\nWalker, Grace', pool)).toEqual(['Ava Green', 'Grace Walker']);
        // One team in each column.
        expect(namesFromPaste('Ava Green\tGrace Walker\nMia Stone\tNobody Here', pool)).toEqual(['Ava Green', 'Grace Walker', 'Mia Stone', 'Nobody Here']);
    });
    const pool = [g('Ava', 'Green'), g('Grace', 'Walker'), g('Gracie', 'Walker'), g('Sam', 'Lee', GEORGIA), g('Sam', 'Lee', PENN_STATE)];
    it('drops ranks, schools, scores and repeats', () => {
        expect(namesFromPaste('Rank\tName\tSchool\tAvg\n1. Ava Green\tGeorgia\t9.850\n2) Grace Walker (JR)\n- Ava Green', pool)).toEqual(['Ava Green', 'Grace Walker']);
    });
    it('takes an exact name over a close one', () => {
        expect(matchPaste('Grace Walker', pool)[0]).toMatchObject({ gymnast: pool[1], guessed: false });
    });
    it('marks a misspelled match as a guess', () => {
        expect(matchPaste('Ava Gren', pool)[0]).toMatchObject({ gymnast: pool[0], guessed: true });
    });
    it('asks when two gymnasts share a name', () => {
        expect(matchPaste('Sam Lee', pool)[0]).toMatchObject({ gymnast: null, candidates: [pool[3], pool[4]] });
    });
    it('leaves a stranger unmatched', () => {
        expect(matchGymnastName('Quentin Blackwood', pool).state).toBe('unmatched');
    });
});
