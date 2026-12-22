import { api } from './api';
import { Category, Metric, MetricSet } from './scoreMetrics';

export type MetricsByGymnast = Record<number, Partial<Record<Category, MetricSet>>>;

export interface SeasonMetrics {
    current: MetricsByGymnast;
    lastSeason: MetricsByGymnast;
}

export interface MetricValue {
    value: number | null;
    /** True when this season has no score yet on the event and the value is last season's. */
    fromLastSeason: boolean;
    meets: number;
}

/**
 * This season's per-event metrics, plus last season's as a fallback. Early in
 * the year most gymnasts have no current-season scores, and a lineup full of
 * dashes helps nobody, so last season's number shows (marked as such) until
 * she competes the event this year. Freshmen have neither, and show a dash.
 */
export async function loadSeasonMetrics(gymnastIds: number[], season: number): Promise<SeasonMetrics> {
    const [current, lastSeason] = await Promise.all([api.scoreMetrics(gymnastIds, season), finishedSeasonMetrics(gymnastIds, season - 1)]);
    return { current, lastSeason };
}

// Last season's numbers are final, so a roster only needs them once per visit.
let finished: { key: string; metrics: Promise<MetricsByGymnast> } | null = null;

function finishedSeasonMetrics(gymnastIds: number[], season: number): Promise<MetricsByGymnast> {
    const key = `${season}:${[...gymnastIds].sort((a, b) => a - b).join(',')}`;
    if (finished?.key === key) return finished.metrics;
    const entry = { key, metrics: api.scoreMetrics(gymnastIds, season) as Promise<MetricsByGymnast> };
    finished = entry;
    entry.metrics.catch(() => {
        if (finished === entry) finished = null;
    });
    return entry.metrics;
}

export function metricFor(m: SeasonMetrics, gymnastId: number, event: Category, metric: Metric): MetricValue {
    const cur = m.current[gymnastId]?.[event];
    const curValue = cur?.[metric] ?? null;
    if (curValue != null) return { value: curValue, fromLastSeason: false, meets: 0 };
    const prev = m.lastSeason[gymnastId]?.[event]?.[metric] ?? null;
    return { value: prev, fromLastSeason: prev != null, meets: 0 };
}
