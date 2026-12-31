import { describe, expect, it } from 'vitest';
import { type LeaguePlan, nameIdeas, pitchIdea, themeIdea } from '../../frontend/src/lib/leagueIdeas';
import { isQuicklySlow } from '../../frontend/src/lib/slowDraft';

describe('what a new league is filled in with', () => {
    const name = (plan: Partial<LeaguePlan>, used: string[] = []) => nameIdeas({ way: 'live', ...plan }, used)[0];
    const quick = { way: 'slow', quickly: true } as const;
    it('names it after the kind of draft', () => {
        expect(name({})).toBe('Live Draft');
        expect(name({ way: 'slow' })).toBe('Slow Draft');
        expect(name({ way: 'auto' })).toBe('Autodraft');
        expect(name({ way: 'own' })).toBe('Gymcord League');
        expect(name({ wheelie: true })).toBe('Wheelie');
        expect(name({ wheelie: true, themed: true })).toBe('Themed Wheelie');
        expect(name({ way: 'slow', wheelie: true, themed: true })).toBe('Themed Slow Wheelie');
        expect(name({ themed: true })).toBe('Themed Draft');
        expect(name({ way: 'auto', themed: true })).toBe('Themed Autodraft');
        expect(name({ oneOfEach: true })).toBe('One of Each Draft');
        expect(name({ aliases: true })).toBe('Alias Draft');
        expect(name({ limit: 'conference:SEC' })).toBe('SEC Live Draft');
        expect(name({ limit: 'freshmen', wheelie: true })).toBe('Freshmen Wheelie');
        expect(name({ way: 'auto', limit: 'one_per_school' })).toBe('One and Done Autodraft');
        expect(name({ way: 'own', limit: 'leftovers' })).toBe('Leftover League');
        expect(name({ way: 'own', format: 'duel' })).toBe('Duel League');
        expect(name({ hardMode: true, format: 'duel' })).toBe('Hard Mode Duel Live Draft');
        expect(name({ limit: 'conference:SEC+conference:ACC', format: 'versus' })).toBe('SEC + ACC Versus Live Draft');
    });
    it('writes schools the way hosts do', () => {
        expect(name({ limit: 'conference:Big Ten' })).toBe('Big Ten Live Draft');
        expect(name({ limit: 'division:II+division:III' })).toBe('D2/D3 Live Draft');
        expect(name({ limit: 'conference:SEC+conference:ACC+conference:Big 12' })).toBe('Mega Conference Live Draft');
        expect(name({ limit: 'school:Utah+school:LSU+school:UCLA' })).toBe('Handpicked Live Draft');
        expect(name({ limit: 'only:1,2,3' })).toBe('Handpicked Live Draft');
        expect(name({ ...quick, limit: 'conference:SEC', wheelie: true })).toBe('Quickly Slow SEC Wheelie');
    });
    it('has more names for the same rules', () => {
        expect(nameIdeas({ way: 'live', limit: 'conference:SEC' })).toEqual(['SEC Live Draft', 'SEC League', 'SEC Showdown', 'Strictly SEC']);
        expect(nameIdeas({ way: 'live', wheelie: true }, ['Spin Cycle'])).toEqual(['Wheelie', 'Wheelie Good League', 'Spin Cycle 2']);
        expect(nameIdeas({ way: 'live', limit: 'freshmen', format: 'duel' })).toEqual(['Freshmen Duel Live Draft', 'Fresh Faces', 'Dynamic Duos', 'Freshman Orientation', 'Double Trouble']);
    });
    it('says Quickly Slow when there is little time', () => {
        expect(name(quick)).toBe('Quickly Slow Draft');
        expect(name({ ...quick, wheelie: true })).toBe('Quickly Slow Wheelie');
        expect(name({ ...quick, wheelie: true, themed: true })).toBe('Themed Quickly Slow Wheelie');
        // Too long with Freshmen.
        expect(name({ ...quick, wheelie: true, limit: 'freshmen' })).toBe('Quickly Slow Wheelie');
        expect(name({ ...quick, limit: 'one_per_school' })).toBe('Quickly Slow One and Done');
        const finish = new Date('2027-01-07T17:00:00Z');
        expect(isQuicklySlow(new Date('2026-12-24T17:00:00Z'), finish)).toBe(false);
        expect(isQuicklySlow(new Date('2026-12-24T17:01:00Z'), finish)).toBe(true);
    });
    it('puts a 2 or a 3 after a name that exists', () => {
        const themed = { wheelie: true, themed: true };
        expect(name(themed, ['themed  wheelie!'])).toBe('Themed Wheelie 2');
        expect(name(themed, ['Themed Wheelie', 'Themed Wheelie 2'])).toBe('Themed Wheelie 3');
        expect(name(themed, ['Themed Wheelie 2'])).toBe('Themed Wheelie');
        // A 2 doesn't fit after this one.
        expect(name({ ...quick, ...themed }, ['Themed Quickly Slow Wheelie'])).toBe('Themed Wheelie');
    });
    it('is never longer than a name can be', () => {
        for (const limit of [null, 'conference:Mountain Rim Gymnastics Conference', 'freshmen+one_per_school', 'leftovers'])
            for (const way of ['auto', 'live', 'slow', 'own'] as const)
                for (const more of [{}, { quickly: way === 'slow' }, { wheelie: true, themed: true }, { aliases: true, format: 'versus' as const }, { oneOfEach: true, hardMode: true }]) {
                    const ideas = nameIdeas({ way, limit, ...more }, ['x']);
                    expect(ideas.length).toBeGreaterThan(1);
                    for (const idea of ideas) {
                        expect(idea).not.toBe('');
                        expect([...idea].length).toBeLessThanOrEqual(28);
                    }
                }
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
