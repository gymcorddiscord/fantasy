import { useEffect, useState } from 'react';
import { api, type Gymnast } from './api';
import { ClubHighs, clubHighLabel, compareClubHighs } from './clubHighs';
import { Event, EVENTS } from './lineups';
import type { Category, MetricSet } from './scoreMetrics';
import { buildRows, isPercent, LAST_SEASON, loadSeason, type StatsRow } from './seasonStats';
import type { ViewMetric } from '../components/scoreChoices';

/** What a list of gymnasts can be sorted by, or show, besides averages. */
export type StatSort = Extract<ViewMetric, 'nqs' | 'median' | 'mostRecent' | 'high'> | 'club';
type CollegeSort = Exclude<StatSort, 'club'>;
/** These load apart from the gymnasts, so only when they're wanted. */
export const needsSeasonStats = (s: string) => s === 'median' || s === 'high' || s === 'mostRecent';

/** Sorting the draft pool by this many of her best events. */
export type BestCount = 1 | 2 | 3;
const BEST_COUNT = { best1: 1, best2: 2, best3: 3 } as const;
export type BestSort = keyof typeof BEST_COUNT;
export const isBestSort = (s: string): s is BestSort => s in BEST_COUNT;
export const bestCount = (s: BestSort): BestCount => BEST_COUNT[s];

/** Her best one, two or three event averages added up, and the event if it's one. Null with fewer. */
export function bestOf(g: Gymnast, n: BestCount): { total: number; event: Event } | null {
    const have = EVENTS.flatMap((e) => (g.eventAverages[e] == null ? [] : [{ e, v: g.eventAverages[e]! }])).sort((a, b) => b.v - a.v);
    // Sums of averages pick up tiny errors, which would split ties.
    return have.length < n ? null : { total: Math.round(have.slice(0, n).reduce((sum, { v }) => sum + v, 0) * 10_000) / 10_000, event: have[0].e };
}

/** The rest of what your own draft list can show, worked out as on Gymnast stats. */
export type MoreStat = 'last3' | 'hit' | 'meets' | 'n995' | 'n99' | 'teamRank';
const MORE_WORDS: Record<MoreStat, string> = { last3: 'last 3 meets', hit: 'hit rate', meets: 'meets competed', n995: '9.95+ scores', n99: '9.9+ scores', teamRank: 'rank on team' };
export const isMoreStat = (s: string): s is MoreStat => s in MORE_WORDS;
export type MoreStats = ReadonlyMap<number, StatsRow>;

export type SeasonStats = Record<number, Partial<Record<Category, MetricSet>>>;

/** After a single score, in the line under the list, and when she doesn't have one. */
export const STAT_WORDS: Record<CollegeSort, { unit: string; one: string; many: string }> = {
    nqs: { unit: 'NQS', one: 'NQS', many: 'NQS' },
    median: { unit: 'median', one: 'median', many: 'medians' },
    high: { unit: 'high', one: 'season high', many: 'season highs' },
    mostRecent: { unit: 'most recent', one: 'recent score', many: 'most recent scores' }
};

/** The scores a row shows in place of her averages, so what you see is what the list is sorted by. */
export interface RowStats {
    /** Follows a single score: "9.85 NQS". */
    unit: string;
    events: Record<Event, number | null>;
    /** Beside "AA". Null if she doesn't have one. */
    aa: number | null;
    /** Shown when there's nothing to show. */
    none: string;
    /** One labeled score in place of the columns. */
    single?: { score: string; label: string };
    /** For numbers that aren't scores: how they're written, and which ones get a hint of green. */
    fmt?: (v: number) => string;
    top?: (v: number) => boolean;
}

const added = (events: Record<Event, number | null>) => EVENTS.reduce((sum, e) => sum + (events[e] ?? 0), 0);

/** Last season's stats, loaded only once something is sorted by them. Null until then. */
export function useSeasonStats(wanted: boolean, onError: () => void): SeasonStats | null {
    const [stats, setStats] = useState<SeasonStats | null>(null);
    useEffect(() => {
        if (!wanted || stats) return;
        let cancelled = false;
        api.allScoreMetrics().then(
            (m) => !cancelled && setStats(m),
            () => !cancelled && onError()
        );
        return () => {
            cancelled = true;
        };
    }, [wanted]);
    return stats;
}

/** The numbers behind MoreStat, loaded only once one of them is picked. Null until then. */
export function useMoreStats(wanted: boolean, onError: () => void): MoreStats | null {
    const [stats, setStats] = useState<MoreStats | null>(null);
    useEffect(() => {
        if (!wanted || stats) return;
        let cancelled = false;
        // Everyone, not only the list: her rank is among all the gymnasts at her school.
        api.gymnasts({})
            .then(async ({ gymnasts }) => buildRows(gymnasts, LAST_SEASON, await loadSeason(LAST_SEASON, new Map(gymnasts.map((g) => [g.id, g.team.id]))), new Map(), new Map()))
            .then(
                (rows) => !cancelled && setStats(rows),
                () => !cancelled && onError()
            );
        return () => {
            cancelled = true;
        };
    }, [wanted]);
    return stats;
}

/** What her row shows for one of these. Written, and green, as on Gymnast stats. Undefined leaves the row as it always is, for gymnasts with no college scores. */
export function moreRow(g: Gymnast, stat: MoreStat, more: MoreStats | null, hasScores: boolean): RowStats | undefined {
    if (!hasScores) return undefined;
    const row = more?.get(g.id);
    const [vault = null, bars = null, beam = null, floor = null] = row?.values[stat] ?? [];
    const shared = { unit: MORE_WORDS[stat], events: { vault, bars, beam, floor }, aa: null, none: `No ${MORE_WORDS[stat]}` };
    if (stat === 'last3') return { ...shared, aa: row?.all.last3 ?? null };
    if (stat === 'teamRank') return { ...shared, fmt: (v) => `#${v}`, top: (v) => v <= 6 };
    if (isPercent(stat)) return { ...shared, fmt: (v) => `${v}%`, top: (v) => v === 100 };
    return { ...shared, fmt: String, top: (v) => v >= 10 };
}

/** Her score on each event. */
export function collegeEvents(g: Gymnast, sort: CollegeSort, season: SeasonStats | null): Record<Event, number | null> {
    if (sort === 'nqs') return g.eventNqs;
    const s = season?.[g.id];
    return { vault: s?.vault?.[sort] ?? null, bars: s?.bars?.[sort] ?? null, beam: s?.beam?.[sort] ?? null, floor: s?.floor?.[sort] ?? null };
}

/** What her row shows for this sort. Undefined leaves the row as it always is, for gymnasts with no college scores. */
export function rowStats(g: Gymnast, sort: StatSort, event: 'all' | Event, season: SeasonStats | null, club: ClubHighs | undefined, hasScores: boolean): RowStats | undefined {
    if (sort !== 'club') {
        if (!hasScores) return undefined;
        const events = collegeEvents(g, sort, season);
        const { unit, one } = STAT_WORDS[sort];
        return { unit, events, aa: EVENTS.every((e) => events[e] != null) ? added(events) : null, none: `No ${one}` };
    }
    const events = club?.events ?? { vault: null, bars: null, beam: null, floor: null };
    const stats: RowStats = { unit: '', events, aa: club?.aa ?? null, none: 'No Level 10 high' };
    const score = club && clubHighLabel(club, event);
    // A few freshmen's best scores are from Level 9, so those say so.
    if (score && (event !== 'all' || club.level !== '10')) stats.single = { score, label: `Level ${club.level} high` };
    return stats;
}

/** Best first. Anyone without the score comes out even with each other, after everyone who has it. */
export function compareStats(a: Gymnast, b: Gymnast, sort: StatSort, event: 'all' | Event, season: SeasonStats | null, clubHighs: ReadonlyMap<number, ClubHighs>): number {
    if (sort !== 'club') {
        const score = (g: Gymnast) => {
            const events = collegeEvents(g, sort, season);
            return event === 'all' ? added(events) : events[event] ?? 0;
        };
        return score(b) - score(a);
    }
    const [x, y] = [clubHighs.get(a.id), clubHighs.get(b.id)];
    // Level 9 is scored more easily, so it comes after Level 10.
    const tier = (c: ClubHighs | undefined) => (c && clubHighLabel(c, event) ? (c.level === '10' ? 2 : 1) : 0);
    return tier(y) - tier(x) || compareClubHighs(x, y, event);
}
