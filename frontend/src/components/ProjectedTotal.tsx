import { useEffect, useRef, useState } from 'react';
import type { Projection } from '../lib/projected';
import { HelpTip } from './HelpTip';
import { lineupStatLabel, type LineupStat, type NumberStat } from './scoreChoices';

type ScoreStat = Exclude<LineupStat, NumberStat>;

const CLUB = 'Freshmen don’t have college scores yet, so this is a guess from their Level 10 highs.';

/** Where the guess comes from, for each score in the menu, and what to call the ones a gymnast can be missing on an event she's done. */
const STATS: Record<ScoreStat, { thisSeason: string; lastSeason: string; name?: string }> = {
    average: { thisSeason: 'This is a guess from averages.', lastSeason: 'This is a guess from last season’s averages.' },
    nqs: { thisSeason: 'This is a guess from last season’s NQS.', lastSeason: 'This is a guess from last season’s NQS.', name: 'an NQS' },
    median: { thisSeason: 'This is a guess from median scores.', lastSeason: 'This is a guess from last season’s median scores.' },
    mostRecent: { thisSeason: 'This is a guess from most recent scores.', lastSeason: 'This is a guess from each gymnast’s final score last season.' },
    high: { thisSeason: 'This adds up season highs, so most weeks will come in lower.', lastSeason: 'This adds up last season’s highs, so most weeks will come in lower.' },
    rolling3: { thisSeason: 'This is a guess from averages over the last 3 meets.', lastSeason: 'This is a guess from averages over the last 3 meets of last season.' },
    avgHome: { thisSeason: 'This is a guess from home averages.', lastSeason: 'This is a guess from last season’s home averages.', name: 'a home average' },
    avgAway: { thisSeason: 'This is a guess from away averages.', lastSeason: 'This is a guess from last season’s away averages.', name: 'an away average' },
    club: { thisSeason: 'This is a guess from Level 10 highs.', lastSeason: 'This is a guess from Level 10 highs.' }
};

function missing({ from, noScore, noStat }: Projection, stat = 'a score'): string {
    const who = (n: number) => (n === 1 ? 'One gymnast you’ve put up' : `${n} gymnasts you’ve put up`);
    let text = '';
    if (noScore > 0) text += ` ${who(noScore)} ${noScore === 1 ? 'has' : 'have'} no ${from === 'club' ? 'Level 10 high' : 'college scores yet'}, so ${noScore === 1 ? 'she isn’t' : 'they aren’t'} in it.`;
    if (noStat > 0) text += noStat === 1 ? ` ${who(1)} is missing ${stat} on an event she’s up on, so she adds nothing there.` : ` ${who(noStat)} are missing ${stat} on an event they’re up on, so they add nothing there.`;
    return text;
}

/** What a lineup would score if everyone got the score picked in the menu. After a change it shows for a moment how much that changed. */
export function ProjectedTotal({ projection, metric, picked, countScore }: { projection: Projection; metric: ScoreStat; /** What the page shows, if that can't be added up. */ picked?: LineupStat; countScore: number }) {
    const { total, from } = projection;
    const before = useRef(total);
    const [change, setChange] = useState(0);
    const [showChange, setShowChange] = useState(false);
    // Screen readers hear the new total once someone stops tapping.
    const [spoken, setSpoken] = useState('');
    useEffect(() => {
        const diff = Math.round((total - before.current) * 100) / 100;
        before.current = total;
        if (!diff) return;
        setChange(diff);
        setShowChange(true);
        const speak = setTimeout(() => setSpoken(`Projected ${total.toFixed(2)}`), 1000);
        return () => clearTimeout(speak);
    }, [total]);
    useEffect(() => {
        if (!showChange) return;
        const hide = setTimeout(() => setShowChange(false), 3000);
        return () => clearTimeout(hide);
    }, [showChange, total]);

    return (
        <div className="lu-proj">
            <span>Projected</span>
            <span className="lu-proj__num">{total > 0 ? total.toFixed(2) : '–'}</span>
            <HelpTip label="About your projected total" quiet>
                {from !== 'club' ? STATS[metric][from] : metric === 'club' ? STATS.club.thisSeason : CLUB}
                {picked && from !== 'club' && ` It doesn’t use ${picked === 'club' ? 'Level 10 highs because only freshmen have them' : `\u201c${lineupStatLabel(picked)}\u201d because that can’t be added up as a score`}.`} The site adds up the best {countScore === 1 ? 'score' : countScore} on each event from the gymnasts you’ve put up. Anyone out long-term or on a bye week doesn’t count.
                {missing(projection, STATS[metric].name)}
            </HelpTip>
            <span className={`lu-proj__change${showChange ? ' is-on' : ''}`} aria-hidden="true">
                {change > 0 ? '+' : '−'}
                {Math.abs(change).toFixed(2)}
            </span>
            <span className="sr-only" role="status">
                {spoken}
            </span>
        </div>
    );
}
