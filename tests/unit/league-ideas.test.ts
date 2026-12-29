import { describe, expect, it } from 'vitest';
import { nameIdea, pitchIdea, themeIdea } from '../../frontend/src/lib/leagueIdeas';

describe('what a new league is filled in with', () => {
    it('names it after the host and what makes it different', () => {
        expect(nameIdea('Morgan', null, 'solo')).toBe('Morgan’s League');
        expect(nameIdea('Morgan', 'conference:SEC', 'solo')).toBe('Morgan’s SEC League');
        expect(nameIdea('Morgan', 'freshmen', 'duel')).toBe('Morgan’s Freshmen League'); // Duel doesn't fit too
        expect(nameIdea('Mo', 'one_per_school', 'solo')).toBe('Mo’s One and Done League');
        expect(nameIdea('Mo', 'conference:SEC+conference:ACC', 'versus')).toBe('Mo’s SEC + ACC Versus League');
        expect(nameIdea('', 'conference:SEC', 'solo')).toBe('SEC League');
    });
    it('is never longer than a name can be', () => {
        for (const host of ['Mo', 'A name that is really far too long', '🤸'.repeat(26)])
            for (const limit of [null, 'conference:Mountain Rim Gymnastics Conference', 'freshmen+one_per_school', 'leftovers'])
                expect([...nameIdea(host, limit, 'versus')].length).toBeLessThanOrEqual(28);
    });
    it('gets a number when the host already has a league with that name', () => {
        expect(nameIdea('Morgan', null, 'solo', ['morgan’s league '])).toBe('Morgan’s League 2');
        expect(nameIdea('Morgan', null, 'solo', ['Morgan’s League', 'Morgan’s League 2'])).toBe('Morgan’s League 3');
    });
    it('only has a theme when a rule says what the league is about', () => {
        expect(themeIdea(null)).toBe('');
        expect(themeIdea('only:1,2,3')).toBe('');
        expect(themeIdea('conference:SEC')).toBe('SEC only');
        expect(themeIdea('freshmen')).toBe('Freshmen only');
        expect(themeIdea('leftovers')).toBe('Leftover league');
    });
    it('gives an example of a pitch', () => {
        expect(pitchIdea('conference:SEC')).toBe('e.g. A friendly league for people who love SEC gymnastics.');
        expect(pitchIdea(null)).toBe('e.g. A friendly league for people who love a good upset.');
    });
});
