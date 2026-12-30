import { describe, expect, it } from 'vitest';
import type { Gymnast } from '../../frontend/src/lib/api';
import { aliasProblem, aliasRule, hasRevealAhead, readAliasNames, readAliasPairs, splitAliasLine } from '../../frontend/src/lib/aliases';

const g = (id: number, firstName: string, lastName: string) => ({ id, firstName, lastName, team: { shortName: 'LSU' } }) as unknown as Gymnast;
const everyone = [g(1, 'Ada', 'Archer'), g(2, 'Bea', 'Baker'), g(3, 'Cleo', 'Cole'), g(4, 'Cleo', 'Cole'), g(5, 'Dot', 'Smith-Jones')];

describe('pasted aliases', () => {
    it('splits a line however people type it', () => {
        for (const line of ['Pikachu, Ada Archer', 'Pikachu\tAda Archer', 'Pikachu = Ada Archer', 'Pikachu: Ada Archer', 'Pikachu - Ada Archer', 'Pikachu -> Ada Archer', '1. Pikachu, Ada Archer', '• Pikachu → Ada Archer'])
            expect(splitAliasLine(line), line).toEqual(['Pikachu', 'Ada Archer']);
        expect(splitAliasLine('Ho-Oh, Dot Smith-Jones')).toEqual(['Ho-Oh', 'Dot Smith-Jones']);
        expect(splitAliasLine('  Mr. Mime ')).toEqual(['Mr. Mime', '']);
    });
    it('matches gymnasts, asks when unsure and takes either order', () => {
        const read = readAliasPairs('Pikachu, Ada Archer\nEevee, Bea Bakr\nMew, Cleo Cole\nDitto, Nobody Known\nOnix', everyone);
        expect(read.map((l) => [l.name, l.gymnast?.id ?? null, l.candidates.length, l.guessed])).toEqual([['Pikachu', 1, 0, false], ['Eevee', 2, 0, true], ['Mew', null, 2, false], ['Ditto', null, 0, false], ['Onix', null, 0, false]]);
        expect(readAliasPairs('Ada Archer, Pikachu\nBea Baker, Eevee', everyone).map((l) => [l.name, l.gymnast?.id])).toEqual([['Pikachu', 1], ['Eevee', 2]]);
    });
    it('takes names alone from lines or commas', () => {
        expect(readAliasNames('Pikachu, Eevee\n\n2) Mew\tOnix').map((l) => l.name)).toEqual(['Pikachu', 'Eevee', 'Mew', 'Onix']);
    });
    it('catches doubles and gymnasts who are already someone', () => {
        const lines = readAliasPairs('Pikachu, Ada Archer\npikachu, Bea Baker\nMew, Ada Archer\nOnix, Bea Baker\n' + 'x'.repeat(41), everyone);
        const wrong = aliasProblem(lines, new Map([[2, 'Eevee']]));
        expect(wrong.map((w) => w.skip)).toEqual([false, true, false, false, true]);
        expect(wrong[2].text).toBe('Ada Archer is already Pikachu.');
        expect(wrong[3].text).toBe('Bea Baker is already Eevee.');
        // Pasting the same list again changes nothing.
        expect(aliasProblem(readAliasPairs('Eevee, Bea Baker', everyone), new Map([[2, 'Eevee']]))[0].text).toBeNull();
    });
});

it('only players in a drafted alias league who haven’t met their team go to the reveal', () => {
    const m = (isPlaying: boolean, aliasMode: 'site' | null, autodraftCompletedAt: string | null) => ({ isPlaying, league: { aliasMode, autodraftCompletedAt } });
    expect(hasRevealAhead(m(true, 'site', 'x'), false)).toBe(true);
    for (const [a, seen] of [[m(true, 'site', 'x'), true], [m(false, 'site', 'x'), false], [m(true, null, 'x'), false], [m(true, 'site', null), false]] as const) expect(hasRevealAhead(a, seen)).toBe(false);
    expect(aliasRule(false, true)).toContain('Trades are a surprise too');
});
