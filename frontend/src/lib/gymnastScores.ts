import { EVENTS, Event } from './lineups';
import { supabase } from './supabase';

/** One of her meets, with every score from it. */
export interface MeetScores {
    date: string | null;
    /** "vs LSU", "@ Utah" or "SEC Championships". Null if we don't know. */
    meet: string | null;
    scores: Partial<Record<Event, number>>;
}

export interface SeasonScores {
    season: number;
    /** The seasons she has scores from, newest first. */
    seasons: number[];
    /** The school she competed for, if it isn't the one she's at now. */
    school: string | null;
    /** Newest first. */
    meets: MeetScores[];
    /** How many meets her school has scores from, plus any she went to on her own. Null if we don't know. */
    teamMeets: number | null;
    /** The season before this one, if she sat it out and has scores from before it. */
    satOut: number | null;
    /** Her NQS in a season she had before sitting one out. Other seasons keep theirs elsewhere. */
    nqs?: Partial<Record<Event, number>>;
}

/** Her last season before she sat one out. It's only for looking at: draft lists, averages and scoring potential never use it. */
interface EarlierSeason {
    season: number;
    school: string | null;
    teamMeets: number;
    nqs: Partial<Record<Event, number>>;
    meets: MeetScores[];
}

async function loadEarlierSeason(gymnastId: number): Promise<EarlierSeason | null> {
    const { data, error } = await supabase.from('gymnast_earlier_seasons').select('season_year, school, team_meets, nqs, meets').eq('gymnast_id', gymnastId).maybeSingle();
    // Without the table, nobody has an earlier season. Freshmen's club scores must still show.
    if (error?.code === 'PGRST205' || error?.code === '42P01') return null;
    if (error) throw error;
    return data && { season: data.season_year, school: data.school, teamMeets: data.team_meets, nqs: data.nqs, meets: data.meets };
}

interface SchoolMeets {
    school: string | null;
    /** Dates her school competed. */
    dates: string[];
    /** What to call each meet, by date. */
    names: Map<string, string>;
}

// The database has no 2026 meets, only scores. They're all over, so they come with the site instead (loaded when needed).
async function meets2026(gymnastId: number, teamId: number): Promise<SchoolMeets> {
    const file = (await import('./meets2026.json')).default;
    const from = (file.movedFrom as Record<string, number>)[gymnastId];
    const meets = (file.meets as unknown as Record<string, Meet2026[]>)[from ?? teamId] ?? [];
    return {
        school: from ? (file.names as Record<string, string>)[from] : null,
        dates: teamDates(meets),
        names: new Map(meets.map(([date, kind, name]) => [date, kind === 'h' ? `vs ${name}` : kind === 'a' ? `@ ${name}` : name]))
    };
}

type Meet2026 = [date: string, kind: 'h' | 'a' | 'n', name: string, individualsOnly?: 1];
const teamDates = (meets: Meet2026[]) => meets.filter((m) => !m[3]).map((m) => m[0]);

/** The days a gymnast's school competed in 2026, for every gymnast at once. It's the school she was at then. */
export async function schoolDates2026(): Promise<(gymnastId: number, teamId: number) => string[]> {
    const file = (await import('./meets2026.json')).default;
    const dates = new Map(Object.entries(file.meets as unknown as Record<string, Meet2026[]>).map(([school, meets]) => [Number(school), teamDates(meets)]));
    return (gymnastId, teamId) => dates.get((file.movedFrom as Record<string, number>)[gymnastId] ?? teamId) ?? [];
}

async function currentMeets(gymnastId: number, teamId: number, season: number): Promise<SchoolMeets> {
    const [scoresIn, schedule] = await Promise.all([
        supabase.from('team_scores_in').select('meet_date').eq('season_year', season).eq('ncaa_team_id', teamId).not('meet_date', 'is', null),
        supabase.from('gymnast_meet_schedule').select('meet_date, opponent, location, meet_format').eq('season_year', season).eq('gymnast_id', gymnastId)
    ]);
    if (scoresIn.error) throw scoresIn.error;
    const names = new Map<string, string>();
    for (const m of schedule.data ?? []) {
        if (m.opponent) names.set(m.meet_date, m.location === 'home' ? `vs ${m.opponent}` : m.meet_format === 'dual' ? `@ ${m.opponent}` : m.opponent);
    }
    return { school: null, dates: scoresIn.data.map((r) => r.meet_date), names };
}

/**
 * Every score from this season, or from last season if she has none yet or it's the one picked. If she sat out
 * last season, the one before takes its place. Null if she has none from any of them.
 */
export async function loadSeasonScores(gymnastId: number, teamId: number, season: number, pick: number | null = null): Promise<SeasonScores | null> {
    const { data, error } = await supabase
        .from('gymnast_event_scores_all')
        .select('season_year, week_number, event, score, meet_date')
        .eq('gymnast_id', gymnastId)
        .in('season_year', [season, season - 1])
        .neq('event', 'aa')
        .order('meet_date')
        .order('week_number');
    if (error) throw error;
    const seasons = [season, season - 1].filter((y) => data.some((r) => r.season_year === y));
    let earlier: EarlierSeason | null = null;
    if (!seasons.includes(season - 1)) {
        earlier = await loadEarlierSeason(gymnastId).catch((e) => {
            // This season's scores can show without it.
            if (seasons.length > 0) return null;
            throw e;
        });
        if (earlier && earlier.season === season - 2) seasons.push(earlier.season);
        else earlier = null;
    }
    if (seasons.length === 0) return null;
    const satOut = earlier && season - 1;
    const used = pick != null && seasons.includes(pick) ? pick : seasons[0];

    if (earlier && used === earlier.season) return { ...earlier, seasons, satOut };

    const byMeet = new Map<string, MeetScores>();
    for (const r of data) {
        if (r.season_year !== used || !EVENTS.includes(r.event)) continue;
        const key = `${r.meet_date}|${r.week_number}`;
        const meet = byMeet.get(key) ?? { date: r.meet_date, meet: null, scores: {} as MeetScores['scores'] };
        const e = r.event as Event;
        meet.scores[e] = Math.max(meet.scores[e] ?? 0, Number(r.score));
        byMeet.set(key, meet);
    }
    const meets = [...byMeet.values()].reverse();

    // An older season's meets can't be looked up by school, since she may have moved.
    const loading = used === 2026 ? meets2026(gymnastId, teamId) : used === season ? currentMeets(gymnastId, teamId, used) : null;
    // Her scores matter most: show them even if this part doesn't load.
    const school = await loading?.catch(() => null);
    for (const m of meets) m.meet = (m.date && school?.names.get(m.date)) || null;
    return {
        season: used,
        seasons,
        school: school?.school ?? null,
        meets,
        teamMeets: school ? new Set([...school.dates, ...meets.map((m) => m.date).filter(Boolean)]).size : null,
        satOut
    };
}

export interface EventSummary {
    average: number;
    median: number;
    high: number;
    last: number;
    /** Oldest first. */
    scores: number[];
}

/** Each event she has scores on, with the same numbers as gymnast_event_season_metrics in the database. */
export function summarize(meets: MeetScores[]): (EventSummary & { event: Event })[] {
    return EVENTS.flatMap((event) => {
        const summary = summarizeEvent(meets, event);
        return summary ? [{ event, ...summary }] : [];
    });
}

function summarizeEvent(meets: MeetScores[], event: Event): EventSummary | null {
    return summarizeScores(meets.map((m) => m.scores[event]).filter((s): s is number => s != null).reverse());
}

/** Oldest first. Null without any. */
export function summarizeScores(scores: number[]): EventSummary | null {
    if (scores.length === 0) return null;
    const sorted = [...scores].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    // Scores have at most 4 decimals, so whole numbers keep the rounding exact.
    const round = (tenThousandths: number, count: number) => Math.round(tenThousandths / count / 10 + 1e-9) / 1000;
    const whole = (n: number) => Math.round(n * 10000);
    return {
        average: round(scores.reduce((a, s) => a + whole(s), 0), scores.length),
        median: sorted.length % 2 ? round(whole(sorted[mid]), 1) : round(whole(sorted[mid - 1]) + whole(sorted[mid]), 2),
        high: sorted[sorted.length - 1],
        last: scores[scores.length - 1],
        scores
    };
}

/** The average of her last three scores on one event, or of fewer if that's all she has: the same number as Lineups. Oldest first. */
export function last3(scores: number[]): number | null {
    const recent = scores.slice(-3);
    return recent.length ? Math.round(recent.reduce((a, s) => a + Math.round(s * 10_000), 0) / recent.length / 10 + 1e-9) / 1000 : null;
}

/** Scores she needs on an event before it has a hit rate. */
export const HIT_MIN_SCORES = 5;

/**
 * How many of her scores on one event were hits: no more than 0.15 under her median there. A great score is a hit too.
 * Null without enough scores.
 */
export function hits(scores: number[]): number | null {
    if (scores.length < HIT_MIN_SCORES) return null;
    // Twice the score in ten-thousandths, so a median between two scores is exact too.
    const twice = scores.map((s) => Math.round(s * 10_000) * 2).sort((a, b) => a - b);
    const mid = twice.length >> 1;
    const median = twice.length % 2 ? twice[mid] : (twice[mid - 1] + twice[mid]) / 2;
    return twice.filter((s) => median - s <= 3000).length;
}

/**
 * Her average in the second half of her scores on one event against the first half (a middle score counts in the first).
 * A change under 0.03 is steady, so 0. Null without two scores in each half. Takes the oldest score first.
 */
export function change(scores: number[]): number | null {
    const half = Math.ceil(scores.length / 2);
    if (scores.length - half < 2) return null;
    const average = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
    const by = Math.round((average(scores.slice(half)) - average(scores.slice(0, half))) * 10000) / 10000;
    return Math.abs(by) < 0.03 ? 0 : by;
}

/** Says nothing when she's getting worse. Takes the newest meet first. */
export function trendWord(meets: MeetScores[], event: Event): 'Improving' | 'Steady' | null {
    const by = change(meets.map((m) => m.scores[event]).filter((s): s is number => s != null).reverse());
    return by == null || by < 0 ? null : by > 0 ? 'Improving' : 'Steady';
}

/** Where her average on one event places on her team. */
export interface TeamRank {
    place: number;
    of: number;
}

/**
 * Her place on each event among the gymnasts on her team now, by their averages that season.
 * Worked out from our own scores: it isn't anyone's real lineup order.
 */
export async function loadTeamRanks(gymnastId: number, teamId: number, season: number): Promise<Partial<Record<Event, TeamRank>>> {
    const team = await supabase.from('gymnasts').select('id').eq('ncaa_team_id', teamId).eq('active', true);
    if (team.error) throw team.error;
    const { data, error } = await supabase
        .from('gymnast_event_season_metrics')
        .select('gymnast_id, event, average_score')
        .eq('season_year', season)
        .in('gymnast_id', team.data.map((g) => g.id));
    if (error) throw error;
    return teamRanks(gymnastId, data.map((r) => ({ gymnastId: r.gymnast_id, event: r.event, average: Number(r.average_score) })));
}

/** Equal averages share a place. */
export function teamRanks(gymnastId: number, averages: { gymnastId: number; event: string; average: number }[]): Partial<Record<Event, TeamRank>> {
    return Object.fromEntries(
        EVENTS.flatMap((event) => {
            const all = averages.filter((a) => a.event === event);
            const hers = all.find((a) => a.gymnastId === gymnastId);
            return hers ? [[event, { place: all.filter((a) => a.average > hers.average).length + 1, of: all.length }]] : [];
        })
    );
}

/** Her NQS this season on each event. Null until she has three home and three away scores there. */
export async function loadSeasonNqs(gymnastId: number, season: number): Promise<Partial<Record<Event, number | null>>> {
    const { data, error } = await supabase.from('gymnast_event_season_metrics').select('event, nqs').eq('season_year', season).eq('gymnast_id', gymnastId);
    if (error) throw error;
    return Object.fromEntries(data.map((r) => [r.event, r.nqs == null ? null : Number(r.nqs)]));
}
