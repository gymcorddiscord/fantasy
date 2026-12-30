import { describe, expect, it } from 'vitest';
import { faqGroups } from '../../frontend/src/lib/faq';
import { searchFaq } from '../../frontend/src/lib/faqSearch';
import { seasonState } from '../../frontend/src/lib/season';

const groups = faqGroups(seasonState(12, new Date('2026-12-28T17:00:00Z')));
const find = (query: string) => searchFaq(groups, query).map((x) => x.q);

const TEAM = 'Can I change my team after the draft?';
const HURT = 'What can I do if my gymnast gets hurt?';
const LIST = 'What do the stats on my draft list mean?';
const FORGOT = 'What if I forget to set a lineup?';

describe('searching the FAQ', () => {
    it.each([
        ['waivers', 'How do waiver wire trades work?'],
        ['claims', 'How do waiver wire trades work?'],
        ['When do lineups lock?', 'When do lineups lock?'],
        ['lock time', 'When do lineups lock?'],
        ['tiebreaker', 'What happens if teams tie?'],
        ['trade', TEAM],
        ['trades', TEAM],
        ['how do i trade', TEAM],
        ['swapping', TEAM],
        ['trade with another team', TEAM],
        ['injuries', HURT],
        ['what happens if my gymnast is injured', HURT],
        ['forgot lineup', FORGOT],
        ['kicked out', FORGOT],
        ['sign up', 'How do I join a league?'],
        ['android', 'Is there an app?'],
        ['cost', 'Who can create or join a league?'],
        ['bye week', 'What if a gymnast doesn’t compete, or competes twice?'],
        ['scores not showing', 'When do scores show up?'],
        ['score', 'How is my score worked out?'],
        ['partner', 'How do players get a side or a partner?'],
        ['change team name', 'Can I remove a team, or hand my league to someone else?'],
        ['delete my account', 'Is my data private?'],
        ['roster size', 'What types of leagues can I run?'],
        ['nqs', LIST],
        ['what does median mean', LIST],
        ['hit rate', LIST],
        ['theme rounds', 'How do theme rounds work?']
    ])('“%s” finds “%s” first', (query, question) => expect(find(query)[0]).toBe(question));

    it('knows the words other fantasy sites use', () => {
        expect(find('free agents')).toContain(TEAM);
        expect(find('commissioners')).toContain('How do I start a league?');
    });

    it('finds nothing for nonsense', () => {
        expect(find('zzz')).toEqual([]);
        expect(find('zzz qqq draft')).toEqual([]);
    });
});
