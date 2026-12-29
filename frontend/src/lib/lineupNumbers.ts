import { useEffect, useRef, useState } from 'react';
import type { NumberStat } from '../components/scoreChoices';
import type { Event } from './lineups';

export type LineupNumbers = (gymnastId: number, event: Event, stat: NumberStat) => { value: number | null; fromLastSeason: boolean };

/**
 * Hit rates, counts and places for Lineups: this season's once she has one on the event, last season's until then, like the
 * scores there. Loaded only when one is picked, with the code that works them out. Null until then.
 */
export function useLineupNumbers(wanted: boolean, season: number, started: boolean, onError: () => void): LineupNumbers | null {
    const key = `${season}:${started}`;
    const [loaded, setLoaded] = useState<{ key: string; numbers: LineupNumbers } | null>(null);
    const failed = useRef(onError);
    failed.current = onError;
    useEffect(() => {
        if (!wanted || loaded?.key === key) return;
        let cancelled = false;
        import('./loadLineupNumbers')
            .then((m) => m.loadLineupNumbers(season, started))
            .then(
                (numbers) => !cancelled && setLoaded({ key, numbers }),
                () => !cancelled && failed.current()
            );
        return () => {
            cancelled = true;
        };
    }, [wanted, key, loaded]);
    return loaded?.key === key ? loaded.numbers : null;
}

/** On screen, and in words for screen readers. */
export function writeNumber(stat: NumberStat, value: number): { text: string; spoken: string } {
    if (stat === 'teamRank') return { text: `#${value}`, spoken: `number ${value} on her team` };
    if (stat === 'hit') return { text: `${value}%`, spoken: `${value}% hit rate` };
    if (stat === 'meets') return { text: `${value}%`, spoken: `competed in ${value}% of meets` };
    return { text: String(value), spoken: `${value} ${value === 1 ? 'score' : 'scores'} of ${stat === 'n995' ? '9.95' : '9.9'} or higher` };
}
