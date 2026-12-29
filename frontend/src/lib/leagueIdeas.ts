import { PoolLimit, partsOf, poolLabel, schoolName } from './draftPool';
import type { LeagueFormat } from './groups';
import { nameFits } from './names';

const FORMAT_WORD: Record<LeagueFormat, string> = { solo: '', versus: 'Versus', duel: 'Duel' };

/**
 * A name for a new league, from the host's name and what makes the league different: "Morgan’s SEC League".
 * The host's name keeps two hosts with the same rules from getting the same one. `used` are the names of their other leagues.
 */
export function nameIdea(host: string, limit: PoolLimit, format: LeagueFormat, used: string[] = []): string {
    const p = partsOf(limit);
    const schools = p.schools.length > 0 && p.schools.length < 3 ? p.schools.map(schoolName).join(' + ') : '';
    const about = [schools, p.freshmen && 'Freshmen', p.onePerSchool && 'One and Done', p.leftovers && 'Leftover', FORMAT_WORD[format]].filter(Boolean) as string[];
    const whose = host.trim() ? `${host.trim()}’s` : '';
    const name = (words: string[], n: number) => [...words, 'League', n > 1 && n].filter(Boolean).join(' ');
    const taken = new Set(used.map((u) => u.trim().toLowerCase()));
    for (let n = 1; n <= used.length + 1; n++) {
        // As much of it as fits.
        const idea = [[whose, ...about], [whose, about[0]], [whose], about, about.slice(0, 1), []].map((words) => name(words.filter(Boolean), n)).find(nameFits)!;
        if (!taken.has(idea.toLowerCase())) return idea;
    }
    return '';
}

/** A theme for a new league, or nothing when no rule says what it's about. A host's own list of gymnasts can be about anything. */
export function themeIdea(limit: PoolLimit): string {
    const { only, leftovers } = partsOf(limit);
    return !limit || only ? '' : leftovers ? 'Leftover league' : poolLabel(limit);
}

/** The gray example in an empty pitch. It's never saved or posted. */
export function pitchIdea(limit: PoolLimit): string {
    const p = partsOf(limit);
    return `e.g. A friendly league for people who love ${p.schools.length === 1 ? `${schoolName(p.schools[0])} gymnastics` : p.freshmen ? 'finding the next big star' : 'a good upset'}.`;
}
