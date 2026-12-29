import { LAST_SEASON } from './lastSeason';
import type { MoreStat, StatSort } from './poolStats';

/** A stat your draft list can show. 'scores' is averages. */
export type ListStat = 'scores' | StatSort | MoreStat;

/** What each one means, in the order of the score menu. The Draft tab, the FAQ and Gymnast stats all use these words. */
export const LIST_STATS: { value: ListStat; label: string; means: string }[] = [
    { value: 'scores', label: 'Average', means: `The average of all her ${LAST_SEASON} scores on each event.` },
    { value: 'nqs', label: 'NQS', means: 'National Qualifying Score. It takes her six best scores on an event, with at least three from away meets, drops the highest and averages the other five.' },
    { value: 'median', label: 'Median', means: 'Her middle score. Half were higher and half were lower.' },
    { value: 'high', label: 'Season high', means: `Her best score on each event in ${LAST_SEASON}.` },
    { value: 'club', label: 'Level 10 high', means: 'Her best club score on each event before college. Only freshmen have one, and a few are from Level 9.' },
    { value: 'mostRecent', label: 'Most recent', means: `Her last score on each event in ${LAST_SEASON}.` },
    { value: 'last3', label: 'Last 3 meets', means: 'The average of her 3 most recent scores on each event.' },
    { value: 'hit', label: 'Hit rate %', means: 'The share of her scores on an event that were no more than 0.15 below her median there. A great score always counts. It shows how steady she is, not how high she scores. She needs at least 5 scores on an event to have one.' },
    { value: 'meets', label: 'Meets competed %', means: 'The share of her team\u2019s meets she competed in, event by event.' },
    { value: 'n995', label: '9.95+ scores', means: `How many times she scored 9.95 or higher on each event in ${LAST_SEASON}.` },
    { value: 'n99', label: '9.9+ scores', means: `How many times she scored 9.9 or higher on each event in ${LAST_SEASON}.` },
    { value: 'teamRank', label: 'Rank on team', means: `Her place on her school\u2019s ${LAST_SEASON + 1} roster by ${LAST_SEASON} average. She needs 3 scores on an event to be ranked there. Six compete on each event. Freshmen aren\u2019t ranked yet.` }
];

export const statMeaning = (value: string) => LIST_STATS.find((s) => s.value === value);
/** Only the words, for a stat that's known to be here. */
export const meansOf = (value: ListStat) => statMeaning(value)!.means;
