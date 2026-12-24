import type { ClubHighs } from './clubHighs';
import { Event, EVENTS, type SelectionMap } from './lineups';
import { metricFor, type SeasonMetrics } from './metrics';

export interface Projection {
    total: number;
    /** What it adds up: this season's averages, last season's, or freshmen's Level 10 highs. */
    from: 'average' | 'lastSeason' | 'club';
    /** How many gymnasts are up without any score to go by. */
    noScore: number;
}

/**
 * What a lineup would score in a week if everyone up had an ordinary meet: the best averages on each event, as many as
 * the league counts. `able` is everyone on the roster who can score that week. In a league of freshmen it's their Level
 * 10 highs until the first college scores are in. Highs and averages are never added up together.
 */
export function projectTotal({ able, selections, metrics, countScore, clubHighs }: { able: number[]; selections: SelectionMap; metrics: SeasonMetrics; countScore: number; /** Only for a league of freshmen. */ clubHighs?: ReadonlyMap<number, ClubHighs> }): Projection {
    const started = Object.values(metrics.current).some((byEvent) => EVENTS.some((e) => byEvent[e]?.average != null));
    const club = Boolean(clubHighs) && !started;
    const scoreOf = (id: number, e: Event): { value: number | null; fromLastSeason: boolean } => {
        if (!club) return metricFor(metrics, id, e, 'average');
        const high = clubHighs!.get(id);
        // Level 9 is scored more easily, so it isn't added up with Level 10.
        return { value: high?.level === '10' ? high.events[e] : null, fromLastSeason: false };
    };

    const up = able.filter((id) => (selections.get(id)?.size ?? 0) > 0);
    let allLastSeason = true;
    // In thousandths, the way the scores show on the page, so the numbers there add up to this one.
    let total = 0;
    for (const e of EVENTS) {
        const scores: number[] = [];
        for (const id of up) {
            const { value, fromLastSeason } = scoreOf(id, e);
            if (value == null || !selections.get(id)!.has(e)) continue;
            scores.push(Math.round(value * 1000));
            allLastSeason &&= fromLastSeason;
        }
        total += scores.sort((a, b) => b - a).slice(0, countScore).reduce((sum, s) => sum + s, 0);
    }
    return {
        total: Math.round(total / 10) / 100,
        from: club ? 'club' : allLastSeason && total > 0 ? 'lastSeason' : 'average',
        noScore: up.filter((id) => EVENTS.every((e) => scoreOf(id, e).value == null)).length
    };
}
