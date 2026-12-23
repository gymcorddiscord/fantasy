/**
 * The best score a team could have had in a locked week: on each event, the
 * top COUNT scores from the gymnasts on its roster when that week locked.
 *
 * Rosters change during the season, so a past week's roster is today's roster
 * with every later move undone (league_transactions records each one). Lineups
 * and Analytics both use this, so their numbers match.
 */
import { Gymnast, GYMNAST_SELECT, toGymnast } from './api';
import { Event, EVENTS } from './lineups';
import { lockAt } from './season';
import { supabase } from './supabase';

export interface RosterSpot {
    memberId: number;
    gymnastId: number;
}

interface RosterMove extends RosterSpot {
    action: 'add' | 'drop';
    at: number;
}

export type EventBest = Record<Event, number>;
/** memberId -> week -> best score on each event. */
export type BestPossible = Map<number, Map<number, EventBest>>;

const PAGE = 1000; // the most rows the database sends at once
const IDS_PER_REQUEST = 300; // keeps the web address a safe length

async function allPages<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
    const out: T[] = [];
    for (;;) {
        const { data, error } = await page(out.length, out.length + PAGE - 1);
        if (error) throw error;
        out.push(...(data ?? []));
        if (!data || data.length < PAGE) return out;
    }
}

/** Roster moves made after `since`, newest first. */
async function fetchMovesSince(leagueId: number, since: Date): Promise<RosterMove[]> {
    const rows = await allPages<any>((from, to) =>
        supabase
            .from('league_transactions')
            .select('id, created_at, league_transaction_items ( id, league_member_id, gymnast_id, action )')
            .eq('league_id', leagueId)
            .gt('created_at', since.toISOString())
            .order('id')
            .range(from, to)
    );
    return rows
        .flatMap((t) => (t.league_transaction_items ?? []).map((i: any) => ({ ...i, at: Date.parse(t.created_at) })))
        .sort((a, b) => b.at - a.at || b.id - a.id)
        .map((i) => ({ memberId: i.league_member_id, gymnastId: i.gymnast_id, action: i.action, at: i.at }));
}

/** Who one team had at `at`. `moves` must be newest first. A team that drafted after `at` had nobody, so it gets today's roster. */
export function rosterAt(memberId: number, today: RosterSpot[], moves: RosterMove[], at: Date): Set<number> {
    const now = today.filter((r) => r.memberId === memberId).map((r) => r.gymnastId);
    const ids = new Set(now);
    for (const m of moves) {
        if (m.at <= at.getTime()) break;
        if (m.memberId !== memberId) continue;
        if (m.action === 'add') ids.delete(m.gymnastId);
        else ids.add(m.gymnastId);
    }
    return ids.size > 0 ? ids : new Set(now);
}

async function fetchCountScores(leagueId: number, season: number, fallback: number): Promise<(week: number) => number> {
    const { data, error } = await supabase
        .from('league_scoring_periods')
        .select('from_week, count_score')
        .eq('league_id', leagueId)
        .eq('season_year', season)
        .order('from_week', { ascending: false });
    if (error) throw error;
    return (week) => (data ?? []).find((p) => p.from_week <= week)?.count_score ?? fallback;
}

export function bestFrom(roster: Set<number>, scores: { gymnastId: number; event: Event; score: number }[], countScore: number): EventBest {
    return Object.fromEntries(
        EVENTS.map((e) => [
            e,
            scores
                .filter((s) => s.event === e && roster.has(s.gymnastId))
                .map((s) => s.score)
                .sort((a, b) => b - a)
                .slice(0, countScore)
                .reduce((a, b) => a + b, 0)
        ])
    ) as EventBest;
}

export const sumEvents = (b: EventBest) => EVENTS.reduce((s, e) => s + b[e], 0);

/** Only ask for locked weeks. Pass one member to skip the rest of the league. */
export async function fetchBestPossible(
    league: { id: number; countScore: number },
    season: number,
    weeks: number[],
    onlyMember?: number
): Promise<BestPossible> {
    if (weeks.length === 0) return new Map();
    const [rosterRows, allMoves, countFor] = await Promise.all([
        allPages<any>((from, to) => {
            const q = supabase.from('roster_gymnasts').select('league_member_id, gymnast_id').eq('league_id', league.id);
            return (onlyMember ? q.eq('league_member_id', onlyMember) : q).order('id').range(from, to);
        }),
        fetchMovesSince(league.id, lockAt(season, Math.min(...weeks))),
        fetchCountScores(league.id, season, league.countScore)
    ]);
    const today: RosterSpot[] = rosterRows.map((r) => ({ memberId: r.league_member_id, gymnastId: r.gymnast_id }));
    const moves = onlyMember ? allMoves.filter((m) => m.memberId === onlyMember) : allMoves;

    const ids = [...new Set([...today, ...moves].map((r) => r.gymnastId))];
    const chunks = Array.from({ length: Math.ceil(ids.length / IDS_PER_REQUEST) }, (_, i) => ids.slice(i * IDS_PER_REQUEST, (i + 1) * IDS_PER_REQUEST));
    const rows = (
        await Promise.all(
            chunks.map((chunk) =>
                allPages<any>((from, to) =>
                    supabase
                        .from('gymnast_event_week_scores')
                        .select('gymnast_id, week_number, event, score')
                        .eq('season_year', season)
                        .in('week_number', weeks)
                        .in('gymnast_id', chunk)
                        .order('week_number')
                        .order('gymnast_id')
                        .order('event')
                        .range(from, to)
                )
            )
        )
    ).flat();

    const out: BestPossible = new Map();
    for (const memberId of new Set([...today, ...moves].map((r) => r.memberId))) {
        const byWeek = new Map<number, EventBest>();
        for (const week of weeks) {
            const scores = rows.filter((r) => r.week_number === week).map((r) => ({ gymnastId: r.gymnast_id, event: r.event as Event, score: Number(r.score) }));
            byWeek.set(week, bestFrom(rosterAt(memberId, today, moves, lockAt(season, week)), scores, countFor(week)));
        }
        out.set(memberId, byWeek);
    }
    return out;
}

/** A team's roster and count rule as they were when a past week locked, so its lineup still adds up after a trade. */
export async function fetchLockedRoster(
    memberId: number,
    league: { id: number; countScore: number },
    season: number,
    week: number,
    today: { gymnastId: number; gymnast: Gymnast }[]
): Promise<{ roster: { gymnastId: number; gymnast: Gymnast }[]; countScore: number }> {
    const at = lockAt(season, week);
    const [moves, countFor] = await Promise.all([fetchMovesSince(league.id, at), fetchCountScores(league.id, season, league.countScore)]);
    const ids = rosterAt(memberId, today.map((r) => ({ memberId, gymnastId: r.gymnastId })), moves, at);
    const roster = today.filter((r) => ids.has(r.gymnastId));
    const have = new Set(roster.map((r) => r.gymnastId));
    const gone = [...ids].filter((id) => !have.has(id));
    if (gone.length > 0) {
        const { data, error } = await supabase.from('gymnasts').select(GYMNAST_SELECT).in('id', gone);
        if (error) throw error;
        for (const g of data ?? []) roster.push({ gymnastId: (g as any).id, gymnast: toGymnast(g) });
    }
    return { roster, countScore: countFor(week) };
}
