import { useEffect, useRef, useState } from 'react';
import type { Projection } from '../lib/projected';
import { HelpTip } from './HelpTip';

const FROM: Record<Projection['from'], string> = {
    average: 'This is a guess from averages.',
    lastSeason: 'This is a guess from last season’s averages.',
    club: 'Freshmen don’t have college scores yet, so this is a guess from their Level 10 highs.'
};

function missing({ from, noScore: n }: Projection): string {
    if (n === 0) return '';
    const who = n === 1 ? 'One gymnast you’ve put up has' : `${n} gymnasts you’ve put up have`;
    return ` ${who} no ${from === 'club' ? 'Level 10 high' : 'college scores yet'}, so ${n === 1 ? 'she isn’t' : 'they aren’t'} in it.`;
}

/** What a lineup would score with everyone at her average. After a change it shows for a moment how much that changed. */
export function ProjectedTotal({ projection, countScore }: { projection: Projection; countScore: number }) {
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
                {FROM[from]} We add up the best {countScore === 1 ? 'score' : countScore} on each event from the gymnasts you’ve put up. Anyone out long-term or on a bye week doesn’t count.
                {missing(projection)}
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
