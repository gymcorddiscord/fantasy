import type { Gymnast } from './api';
import type { ClubHighs } from './clubHighs';
import type { ClubSeason } from './clubSeason';
import { change, hits, last3, schoolDates2026, summarizeScores, type EventSummary } from './gymnastScores';
import { EVENTS } from './lineups';
import { supabase } from './supabase';

/** The last finished season. Its NQS is saved with each gymnast, because its scores don't say home or away. */
export const LAST_SEASON = 2026;

/** One gymnast's season. The lists have one entry per event, in the order of EVENTS. */
export interface GymnastSeason {
    events: (EventSummary | null)[];
    nqs: (number | null)[];
    /** Days she competed, on any event. */
    days: number;
    /** Meets she could have been in: her school's, plus any she went to on her own. Null if we don't know. */
    teamMeets: number | null;
}

export interface SeasonStats {
    gymnasts: Map<number, GymnastSeason>;
    /** The latest month each gymnast was seen training, by event (9 is September). Empty until there's something to show. */
    training: Map<number, (number | null)[]>;
}

type Raw = [days: number[], vault: number[], bars: number[], beam: number[], floor: number[], nqs: (number | null)[] | null];

const MAX_AGE_MS = 5 * 60_000;
const cached = new Map<number, { at: number; seasons: Promise<SeasonStats> }>();

/** Every gymnast's scores from one season, by gymnast id. `teamOf` is the school she's at now. */
export function loadSeason(season: number, teamOf: Map<number, number>): Promise<SeasonStats> {
    const saved = cached.get(season);
    if (saved && Date.now() - saved.at < MAX_AGE_MS) return saved.seasons;
    const seasons = fetchSeason(season, teamOf);
    const entry = { at: Date.now(), seasons };
    cached.set(season, entry);
    // A failed load must not be remembered.
    seasons.catch(() => {
        if (cached.get(season) === entry) cached.delete(season);
    });
    return seasons;
}

/** For a swipe down to refresh: the next load is fresh, unless the copy is under a minute old. */
export function refreshSeasons() {
    for (const [season, entry] of cached) if (Date.now() - entry.at > 60_000) cached.delete(season);
}

async function fetchSeason(season: number, teamOf: Map<number, number>): Promise<SeasonStats> {
    const [{ data, error }, dates2026] = await Promise.all([
        supabase.rpc('gymnast_season_scores', { p_season: season }),
        // Without the meets the scores still show, only not the share of meets she competed in.
        season === LAST_SEASON ? schoolDates2026().catch(() => null) : null
    ]);
    if (error) throw error;
    const { gymnasts, teams, training } = data as { gymnasts: Record<string, Raw>; teams: Record<string, number[]>; training: Record<string, (number | null)[]> };
    const dayOf = (date: string) => Math.round((Date.parse(`${date}T00:00:00Z`) - Date.UTC(season, 0, 1)) / 86_400_000);
    const byGymnast = new Map(
        Object.entries(gymnasts).map(([key, [days, vault, bars, beam, floor, nqs]]): [number, GymnastSeason] => {
            const id = Number(key);
            const team = teamOf.get(id) ?? 0;
            const school = season === LAST_SEASON ? (dates2026?.(id, team).map(dayOf) ?? []) : (teams[team] ?? []);
            return [
                id,
                {
                    events: [vault, bars, beam, floor].map((list) => summarizeScores(list.map((s) => s / 10_000))),
                    nqs: nqs ?? [null, null, null, null],
                    days: days.length,
                    teamMeets: school.length ? new Set([...school, ...days]).size : null
                }
            ];
        })
    );
    return { gymnasts: byGymnast, training: new Map(Object.entries(training).map(([id, months]) => [Number(id), months])) };
}

/** Whether a season has any scores yet, so its numbers can be picked. */
export async function seasonHasScores(season: number): Promise<boolean> {
    const { data, error } = await supabase.from('gymnast_event_scores_all').select('gymnast_id').eq('season_year', season).limit(1);
    return !error && data.length > 0;
}

/** Everything the stats page can show for one gymnast on one event. */
export type Stat = 'average' | 'nqs' | 'median' | 'mostRecent' | 'high' | 'n99' | 'n995' | 'rank' | 'meets' | 'training' | 'improving' | 'teamRank' | 'best' | 'hit' | 'last3';

/** The columns of 'best': her best three, two and one event averages added up. They stand where the events do for other stats. */
export const BEST_OF = [3, 2, 1];

/** Numbers that count something, so they add up even without all four events. */
export const isCount = (s: Stat) => s === 'n99' || s === 'n995';
/** Shares of something, up to 100. */
export const isPercent = (s: Stat) => s === 'meets' || s === 'hit';
/** Stats whose last column isn't an all-around score. */
export const isTotal = (s: Stat) => isCount(s) || isPercent(s) || s === 'training' || s === 'improving';
/** Places, where the lowest is the best. */
export const isPlace = (s: Stat) => s === 'rank' || s === 'teamRank';
/** Months from the start of fall, so January comes after December. */
const sinceAugust = (month: number) => (month + 4) % 12;

export interface StatsRow {
    g: Gymnast;
    /** Her last club season, if she has no college scores to show. */
    club: ClubSeason | undefined;
    /** By event, in the order of EVENTS. 'best' goes by BEST_OF instead. */
    values: Record<Stat, (number | null)[]>;
    /** The last column when every event shows: all-around for scores, a total for counts, all events together for the rest. */
    all: Record<Stat, number | null>;
    /** Her scores on each event, oldest first. */
    scores: (number[] | null)[];
}

const NONE = [null, null, null, null];
const known = (list: (number | null)[]) => list.filter((v): v is number => v != null);
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
/** Sums of rounded scores pick up tiny errors, which would split ties. */
const exact = (n: number) => Math.round(n * 10_000) / 10_000;

/** A percentage. 100 means all of them, so nearly all rounds down to 99. */
const share = (some: number | null, of: number) => (some == null ? null : some === of ? 100 : Math.min(99, Math.round((some / of) * 100)));

export function buildRows(
    gymnasts: Gymnast[],
    season: number,
    { gymnasts: stats, training }: SeasonStats,
    clubs: ReadonlyMap<number, ClubSeason>,
    clubHighs: ReadonlyMap<number, ClubHighs>
): Map<number, StatsRow> {
    const rows = new Map<number, StatsRow>();
    for (const g of gymnasts) {
        const s = stats.get(g.id);
        const nqs = season === LAST_SEASON ? EVENTS.map((e) => g.eventNqs[e]) : (s?.nqs ?? NONE);
        // Club numbers only stand in for a gymnast with no college numbers at all, so a row never mixes the two.
        const club = known(nqs).length || s ? undefined : clubs.get(g.id);
        const pick = (f: (e: EventSummary) => number | null) => EVENTS.map((_, i) => (s?.events[i] ? f(s.events[i]!) : null));
        const values: StatsRow['values'] = {
            average: club ? EVENTS.map((e) => club.events[e].average) : pick((e) => e.average),
            nqs: club ? EVENTS.map((e) => club.events[e].nqs) : nqs,
            median: pick((e) => e.median),
            mostRecent: club ? EVENTS.map((e) => club.events[e].last) : pick((e) => e.last),
            last3: pick((e) => last3(e.scores)),
            high: club ? EVENTS.map((e) => clubHighs.get(g.id)?.events[e] ?? null) : pick((e) => e.high),
            n99: pick((e) => e.scores.filter((x) => x >= 9.9).length),
            n995: pick((e) => e.scores.filter((x) => x >= 9.95).length),
            meets: s?.teamMeets ? pick((e) => Math.min(100, Math.round((e.scores.length / s.teamMeets!) * 100))) : NONE,
            hit: pick((e) => share(hits(e.scores), e.scores.length)),
            rank: NONE,
            // Someone getting worse shows the same dash as someone we can't tell about.
            improving: pick((e) => change(e.scores)).map((c) => (c != null && c >= 0 ? c : null)),
            teamRank: NONE,
            training: training.get(g.id) ?? NONE,
            best: NONE
        };
        // Without that many events there's no total: a smaller sum would pass for a low score.
        const averages = known(values.average).sort((a, b) => b - a);
        values.best = BEST_OF.map((n) => (averages.length >= n ? exact(sum(averages.slice(0, n))) : null));
        const all = Object.fromEntries(
            (Object.keys(values) as Stat[]).map((stat) => {
                const have = known(values[stat]);
                if (stat === 'training') return [stat, have.length || null];
                if (stat === 'meets') return [stat, s?.teamMeets ? Math.min(100, Math.round((s.days / s.teamMeets) * 100)) : null];
                if (stat === 'hit') {
                    // Each score against her median on its own event, over the events that have a rate.
                    const rated = (s?.events ?? []).filter((e): e is EventSummary => e != null && hits(e.scores) != null);
                    return [stat, rated.length ? share(sum(rated.map((e) => hits(e.scores)!)), sum(rated.map((e) => e.scores.length))) : null];
                }
                if (stat === 'improving') return [stat, have.filter((c) => c > 0).length || null];
                if (isCount(stat)) return [stat, have.length ? sum(have) : null];
                return [stat, have.length === 4 ? exact(sum(have)) : null];
            })
        ) as StatsRow['all'];
        rows.set(g.id, { g, club, values, all, scores: EVENTS.map((_, i) => s?.events[i]?.scores ?? null) });
    }

    // Rank is her place among everyone's averages. Equal averages share one, and club scores don't count.
    const college = [...rows.values()].filter((r) => !r.club);
    const ranks = (value: (r: StatsRow) => number | null, among = college) => {
        const order = known(among.map(value)).sort((a, b) => b - a);
        const place = new Map<number, number>();
        order.forEach((v, i) => !place.has(v) && place.set(v, i + 1));
        return (r: StatsRow) => place.get(value(r) ?? NaN) ?? null;
    };
    const byEvent = EVENTS.map((_, i) => ranks((r) => r.values.average[i]));
    const byAll = ranks((r) => r.all.average);
    for (const r of college) {
        r.values.rank = byEvent.map((place) => place(r));
        r.all.rank = byAll(r);
    }
    // And her place at her school: everyone there now, transfers with the scores from where they were.
    const schools = new Map<number, StatsRow[]>();
    for (const r of college) schools.set(r.g.team.id, [...(schools.get(r.g.team.id) ?? []), r]);
    for (const team of schools.values()) {
        // One great day isn't enough to be first at a school.
        const at = EVENTS.map((_, i) => ranks((r) => ((r.scores[i]?.length ?? 0) >= 3 ? r.values.average[i] : null), team));
        const aa = ranks((r) => r.all.average, team);
        for (const r of team) {
            r.values.teamRank = at.map((place) => place(r));
            r.all.teamRank = aa(r);
        }
    }
    return rows;
}

export interface StatsSort {
    /** Rank sorts by average, which is the same order. */
    stat: Stat | 'name';
    /** An event's place in EVENTS, or every event together. */
    event: number | 'all';
    dir: 'asc' | 'desc';
}

/** Club scores aren't comparable with college ones, so they come after every college score. Gymnasts with nothing to sort by come last. */
export function sortRows(rows: StatsRow[], { stat, event, dir }: StatsSort): StatsRow[] {
    const way = dir === 'desc' ? -1 : 1;
    if (stat === 'name') {
        const name = (r: StatsRow) => `${r.g.lastName} ${r.g.firstName}`;
        return [...rows].sort((a, b) => way * name(a).localeCompare(name(b)));
    }
    const by = stat === 'rank' ? 'average' : stat;
    const keyed = rows.map((r) => {
        const group = r.club && by !== 'training' ? 1 : 0;
        // Too few events for this total? Then they come after everyone who has one, by the events they do have.
        if (by === 'best') {
            const v = r.values.best[event === 'all' ? 0 : event];
            const averages = known(r.values.average);
            return { r, key: [averages.length ? 0 : 1, group, v == null ? 1 : 0, way * (v ?? 0), -averages.length, -exact(sum(averages))] };
        }
        if (event !== 'all') {
            const raw = r.values[by][event];
            const v = raw != null && by === 'training' ? sinceAugust(raw) : raw;
            return { r, key: [v == null ? 1 : 0, group, (isPlace(by) ? -way : way) * (v ?? 0), -(r.values.average[event] ?? 0)] };
        }
        const have = known(r.values[by]);
        const average = -exact(sum(known(r.values.average)));
        // Someone without an all-around comes after everyone who has one.
        if (by === 'teamRank') return { r, key: [r.all.teamRank == null ? 1 : 0, group, -way * (r.all.teamRank ?? 0), average] };
        if (by === 'improving') return { r, key: [have.length ? 0 : 1, group, way * ((r.all.improving ?? 0) * 10 + sum(have)), 0] };
        // Seen on as many events? Then whoever was seen last.
        const total = by === 'training' ? have.length + sum(have.map(sinceAugust)) / 100 : isTotal(by) ? (r.all[by] ?? 0) : exact(sum(have));
        // Someone with three events comes after everyone with four, whichever way it's sorted.
        return { r, key: [have.length ? 0 : 1, group, isTotal(by) ? 0 : -have.length, way * total, average] };
    });
    keyed.sort((a, b) => {
        for (let i = 0; i < a.key.length; i++) if (a.key[i] !== b.key[i]) return a.key[i] - b.key[i];
        return 0;
    });
    return keyed.map((k) => k.r);
}
