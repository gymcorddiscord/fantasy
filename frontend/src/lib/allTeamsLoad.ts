/**
 * Loads "All your teams". The site only reads what a league's players can already read, all leagues in one go, and
 * keeps it for a while: nothing here is asked again while the page is open.
 */
import { draftingStats, preseasonPlaces, seasonSoFar, type Counted, type DraftedTeam, type Drafting, type Facts, type Preseason, type SeasonSoFar } from './allTeams';
import { hasRevealAhead } from './aliases';
import { api, fetchAllPages, GYMNAST_SELECT, toGymnast, type Gymnast, type LeagueMembership } from './api';
import { loadClubHighs } from './clubHighs';
import { freshmenOnly } from './draftPool';
import { isPreDraft } from './predraft';
import { lockAt, weekScored, weekStatus, type SeasonState } from './season';
import { tipSeen } from './seenTips';
import { toTeamWeek, TEAM_WEEK_COLUMNS, type TeamWeek } from './standings';
import { supabase } from './supabase';

/** Your teams that have drafted. One whose aliases you haven't turned over yet waits, so nothing here gives them away. */
export const draftedTeams = (all: LeagueMembership[]) => all.filter((m) => m.isPlaying && !isPreDraft(m.league) && !hasRevealAhead(m, tipSeen(`alias-reveal:${m.id}`)));

const KEEP_MS = 10 * 60_000;
const kept = new Map<string, { at: number; data: Promise<unknown> }>();
supabase.auth.onAuthStateChange((event) => event === 'SIGNED_OUT' && kept.clear());

/** The same answer for ten minutes, unless someone swipes to refresh. */
function keep<T>(key: string, fresh: boolean, load: () => Promise<T>): Promise<T> {
    const was = kept.get(key);
    if (was && !fresh && Date.now() - was.at < KEEP_MS) return was.data as Promise<T>;
    const entry = { at: Date.now(), data: load() };
    kept.set(key, entry);
    // A failed load must not be remembered.
    entry.data.catch(() => kept.get(key) === entry && kept.delete(key));
    return entry.data;
}
const keyOf = (mine: LeagueMembership[]) => `${mine[0]?.userId}:${mine.map((m) => `${m.id}-${m.league.autodraftCompletedAt ?? ''}`).join()}`;

/** Lists of ids go in the address, which has a limit. */
const chunks = <T,>(xs: T[], size: number) => Array.from({ length: Math.ceil(xs.length / size) }, (_, i) => xs.slice(i * size, (i + 1) * size));
const inChunks = async <T,>(ids: number[], size: number, load: (ids: number[]) => Promise<T[]>) => (await Promise.all(chunks(ids, size).map(load))).flat();
/** One chunk after the other, for scores: the database adds them up as it's asked, and many at once would slow it down for everyone. */
async function inTurn<T>(ids: number[], size: number, load: (ids: number[]) => Promise<T[]>): Promise<T[]> {
    const out: T[] = [];
    for (const some of chunks(ids, size)) out.push(...(await load(some)));
    return out;
}

/** Also gymnasts who have left since, who aren't in the pool. */
async function gymnastsById(ids: number[]): Promise<Map<number, Gymnast>> {
    const rows = await inChunks([...new Set(ids)], 200, async (some) => {
        const { data, error } = await supabase.from('gymnasts').select(GYMNAST_SELECT).in('id', some);
        if (error) throw error;
        return data.map(toGymnast);
    });
    return new Map(rows.map((g) => [g.id, g]));
}

async function loadFacts(ids: number[]): Promise<Map<number, Facts>> {
    const rows = await inChunks([...new Set(ids)], 200, async (some) => {
        const { data, error } = await supabase.from('gymnast_facts').select('gymnast_id, home_state, elite, major').in('gymnast_id', some);
        if (error) throw error;
        return data;
    });
    return new Map(rows.map((f) => [f.gymnast_id, { state: f.home_state, elite: f.elite, major: f.major }]));
}

export function loadDrafting(mine: LeagueMembership[], season: SeasonState, fresh = false): Promise<Drafting> {
    return keep(`drafting:${keyOf(mine)}`, fresh, async () => {
        const picks = await draftPicks(mine, season);
        const ids = [...picks.values()].flat();
        const [gymnasts, facts] = await Promise.all([gymnastsById(ids), loadFacts(ids)]);
        const teams = mine.map((m): DraftedTeam => ({ m, picks: (picks.get(m.id) ?? []).flatMap((id) => gymnasts.get(id) ?? []) }));
        return draftingStats(teams, facts);
    });
}

/** Who each of your teams drafted, by membership id. Leagues that drafted somewhere else have no record of it: theirs is the roster their first week started with. */
async function draftPicks(mine: LeagueMembership[], season: SeasonState): Promise<Map<number, number[]>> {
    const ids = mine.map((m) => m.id);
    const leagues = mine.map((m) => m.leagueId);
    if (ids.length === 0) return new Map();
    const { data: drafts, error } = await supabase.from('league_transactions').select('id, league_id').in('league_id', leagues).eq('kind', 'autodraft').order('id');
    if (error) throw error;
    // The latest one: a draft can be canceled and held again.
    const draftOf = new Map(drafts.map((t) => [t.league_id as number, t.id as number]));
    const here = mine.filter((m) => m.league.draftStyle !== 'previously_drafted' && draftOf.has(m.leagueId));
    const elsewhere = mine.filter((m) => !here.includes(m));
    const picks = new Map<number, number[]>(ids.map((id) => [id, []]));

    const items = async (transactions: number[], members: number[]) =>
        transactions.length === 0
            ? []
            : inChunks(transactions, 200, (some) =>
                  fetchAllPages((from, to) => supabase.from('league_transaction_items').select('id, transaction_id, league_member_id, gymnast_id, action').in('transaction_id', some).in('league_member_id', members).order('id').range(from, to), 1)
              );
    const loadHere = async () => {
        for (const r of await items(here.map((m) => draftOf.get(m.leagueId)!), here.map((m) => m.id))) if (r.action === 'add') picks.get(r.league_member_id)!.push(r.gymnast_id);
    };
    const loadElsewhere = async () => {
        if (elsewhere.length === 0) return;
        const started = new Map(elsewhere.map((m) => [m.leagueId, lockAt(season.season, m.league.firstWeek)]));
        const first = new Date(Math.min(...[...started.values()].map((d) => d.getTime())));
        const members = elsewhere.map((m) => m.id);
        const [rosters, later] = await Promise.all([
            fetchAllPages((from, to) => supabase.from('roster_gymnasts').select('id, league_member_id, gymnast_id').in('league_member_id', members).order('id').range(from, to), 1),
            season.now > first
                ? fetchAllPages((from, to) => supabase.from('league_transactions').select('id, league_id, created_at').in('league_id', [...started.keys()]).gte('created_at', first.toISOString()).order('id').range(from, to), 1)
                : []
        ]);
        for (const r of rosters) picks.get(r.league_member_id)!.push(r.gymnast_id);
        const since = later.filter((t) => new Date(t.created_at) >= started.get(t.league_id)!).map((t) => t.id);
        // Backward from today, undoing each move.
        const moves = (await items(since, members)).sort((a, b) => b.id - a.id);
        for (const r of moves) {
            const team = picks.get(r.league_member_id)!.filter((id) => id !== r.gymnast_id);
            picks.set(r.league_member_id, r.action === 'add' ? team : [...team, r.gymnast_id]);
        }
    };
    await Promise.all([loadHere(), loadElsewhere()]);
    return picks;
}

export type Performance = { now: 'season'; season: SeasonSoFar; scorers: Map<number, Gymnast> } | { now: 'before'; before: Preseason };

export function loadPerformance(mine: LeagueMembership[], season: SeasonState, fresh = false): Promise<Performance> {
    // The last week that locked. The week that's open has no scores.
    const week = season.phase === 'preseason' ? 0 : season.phase === 'postseason' ? season.lastWeek : season.week - 1;
    const finished = week > 0 && !weekScored(season.season, week, season.now) ? week - 1 : week;
    return keep(`performance:${season.season}:${week}:${finished}:${keyOf(mine)}`, fresh, async () => {
        const leagues = mine.map((m) => m.leagueId);
        const members = (await fetchAllPages((from, to) => supabase.from('league_members').select('id, league_id, group_no').in('league_id', leagues).eq('is_playing', true).order('id').range(from, to), 1)).map((t) => ({
            id: t.id as number,
            leagueId: t.league_id as number,
            group: (t.group_no ?? null) as number | null
        }));
        if (week > 0) {
            const [weeks, counted] = await Promise.all([loadWeeks(leagues, season.season, week), loadCounted(mine.map((m) => m.id), season.season, week)]);
            const so = seasonSoFar(mine, members, weeks, counted, { week, finished, standingsLive: weekStatus(season.season, week, season.now) === 'live', over: season.phase === 'postseason' && finished === week });
            if (so) return { now: 'season', season: so, scorers: await gymnastsById(so.scorers.map((x) => x.gymnastId)) };
        }
        const level10 = mine.some((m) => freshmenOnly(m.league.poolLimit));
        const [rows, pool, highs] = await Promise.all([
            fetchAllPages((from, to) => supabase.from('roster_gymnasts').select('id, league_member_id, gymnast_id').in('league_id', leagues).order('id').range(from, to), 2),
            api.gymnasts({}),
            level10 ? loadClubHighs() : new Map()
        ]);
        const gymnasts = new Map(pool.gymnasts.map((g) => [g.id, g]));
        for (const [id, g] of await gymnastsById(rows.map((r) => r.gymnast_id).filter((id) => !gymnasts.has(id)))) gymnasts.set(id, g);
        const rosters = new Map<number, Gymnast[]>();
        for (const r of rows) {
            const g = gymnasts.get(r.gymnast_id);
            if (g) rosters.set(r.league_member_id, [...(rosters.get(r.league_member_id) ?? []), g]);
        }
        return { now: 'before', before: preseasonPlaces(mine, members, rosters, highs) };
    });
}

/** Every team's weeks in all these leagues. */
async function loadWeeks(leagues: number[], season: number, through: number): Promise<Map<number, Map<number, TeamWeek>>> {
    const rows = await inTurn(leagues, 3, (some) =>
        fetchAllPages((from, to) => supabase.from('team_week_scores').select(TEAM_WEEK_COLUMNS).in('league_id', some).eq('season_year', season).lte('week_number', through).order('league_member_id').order('week_number').range(from, to), 1)
    );
    const out = new Map<number, Map<number, TeamWeek>>();
    for (const r of rows) {
        const weeks = out.get(r.league_member_id) ?? new Map<number, TeamWeek>();
        weeks.set(r.week_number, toTeamWeek(r));
        out.set(r.league_member_id, weeks);
    }
    return out;
}

async function loadCounted(members: number[], season: number, through: number): Promise<Counted[]> {
    const rows = await inTurn(members, 4, (some) =>
        fetchAllPages(
            (from, to) =>
                supabase
                    .from('team_week_event_results')
                    .select('league_member_id, week_number, event, gymnast_id, score')
                    .in('league_member_id', some)
                    .eq('season_year', season)
                    .eq('counted', true)
                    .lte('week_number', through)
                    .order('league_member_id')
                    .order('week_number')
                    .order('event')
                    .order('gymnast_id')
                    .range(from, to),
            1
        )
    );
    return rows.filter((r) => r.score != null).map((r) => ({ memberId: r.league_member_id, week: r.week_number, event: r.event, gymnastId: r.gymnast_id, score: Number(r.score) }));
}
