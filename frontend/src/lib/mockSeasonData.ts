/**
 * Mock 2027 data for the Leaderboard and Analytics pages — prototype
 * preview only, not backed by real Supabase rows. There's no API for
 * "every team in a league" (rosterForMember only reads the caller's own
 * roster) and the real 2027 scores table only has ~2 weeks logged so far
 * (see gymcord_fantasy_score_view_metrics memory), so this module
 * fabricates deterministic (seeded, not Math.random) numbers dressed up to
 * look like real weekly team scores and gymnast averages. Everything here
 * is clearly scoped to these two pages — nothing else reads from it.
 */
import { Gymnast, LeagueMembership } from './api';
import { CURRENT_WEEK, Event } from './lineups';

// Deterministic PRNG so a page reload shows the same "random" numbers
// instead of the standings reshuffling every render.
function mulberry32(seed: number) {
    return function () {
        seed |= 0;
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function hashSeed(str: string): number {
    let h = 0;
    for (let i = 0; i < str.length; i++) h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
    return h;
}

const MOCK_TEAM_NAMES = [
    'Iron Cross Crew', 'Chalk Bucket Chaos', 'Landing Strip Legends', 'Full Twist Fanatics',
    'Beam Queens', 'Vault Vandals', 'The Stuck Landings', 'Rip-Proof Grips',
    'Salto Squad', 'Punch Front Posse', 'Amanar All-Stars', 'Bar Whip Bandits',
    'Sticking Point', 'Perfect Tens', 'Rotation Nation', 'Deduction Dodgers'
];

const MOCK_COLOR_PAIRS: [string, string][] = [
    ['#c026d3', '#8b5cf6'], ['#22c55e', '#0ea5e9'], ['#f97316', '#fbbf24'],
    ['#ef4444', '#f472b6'], ['#0ea5e9', '#22d3ee'], ['#8b5cf6', '#a855f7'],
    ['#10b981', '#84cc16'], ['#f43f5e', '#fb923c'], ['#3b82f6', '#6366f1'],
    ['#eab308', '#f59e0b'], ['#14b8a6', '#06b6d4'], ['#a855f7', '#ec4899']
];

export interface MockStandingRow {
    key: string;
    teamName: string;
    color1: string;
    color2: string;
    isYou: boolean;
    /** Index 0 = week 1, through CURRENT_WEEK. */
    weekScores: number[];
    total: number;
    rank: number;
    /** Positive = moved up since last week, negative = moved down, 0 = no change or week 1. */
    rankDelta: number;
}

/** Standings for the league on screen — the real team (from `membership`) plus enough mock opponents to fill out `teamCount` total teams. */
export function buildMockStandings(membership: LeagueMembership, teamCount: number): MockStandingRow[] {
    const rand = mulberry32(hashSeed(`standings-${membership.leagueId}`));
    const shuffledNames = [...MOCK_TEAM_NAMES].sort(() => rand() - 0.5);
    const opponentCount = Math.max(3, teamCount - 1);

    interface Team {
        key: string;
        teamName: string;
        color1: string;
        color2: string;
        isYou: boolean;
        weekScores: number[];
    }

    const teams: Team[] = [
        {
            key: 'you',
            teamName: membership.teamName,
            color1: membership.teamColor1 ?? MOCK_COLOR_PAIRS[0][0],
            color2: membership.teamColor2 ?? MOCK_COLOR_PAIRS[0][1],
            isYou: true,
            weekScores: []
        },
        ...Array.from({ length: opponentCount }, (_, i) => ({
            key: `mock-${i}`,
            teamName: shuffledNames[i % shuffledNames.length],
            color1: MOCK_COLOR_PAIRS[(i + 1) % MOCK_COLOR_PAIRS.length][0],
            color2: MOCK_COLOR_PAIRS[(i + 1) % MOCK_COLOR_PAIRS.length][1],
            isYou: false,
            weekScores: []
        }))
    ];

    // A team total = countScore gymnasts counted x 4 apparatus x a
    // plausible per-score average, so bigger/looser leagues (higher
    // countScore) naturally post bigger weekly totals, same as real scoring.
    for (let week = 1; week <= CURRENT_WEEK; week++) {
        for (const team of teams) {
            const perScore = 9.3 + rand() * 0.55;
            team.weekScores.push(Number((membership.league.countScore * 4 * perScore).toFixed(3)));
        }
    }

    function ranksThroughWeek(uptoWeek: number): Map<string, number> {
        const totals = teams.map((t) => ({ key: t.key, total: t.weekScores.slice(0, uptoWeek).reduce((a, b) => a + b, 0) }));
        totals.sort((a, b) => b.total - a.total);
        const ranks = new Map<string, number>();
        totals.forEach((t, i) => ranks.set(t.key, i + 1));
        return ranks;
    }

    const currentRanks = ranksThroughWeek(CURRENT_WEEK);
    const prevRanks = CURRENT_WEEK > 1 ? ranksThroughWeek(CURRENT_WEEK - 1) : null;

    return teams
        .map((t) => {
            const total = t.weekScores.reduce((a, b) => a + b, 0);
            const rank = currentRanks.get(t.key)!;
            const rankDelta = prevRanks ? prevRanks.get(t.key)! - rank : 0;
            return { ...t, total, rank, rankDelta };
        })
        .sort((a, b) => a.rank - b.rank);
}

const EVENT_LABEL: Record<Event, string> = { vault: 'VT', bars: 'UB', beam: 'BB', floor: 'FX' };
const EVENTS: Event[] = ['vault', 'bars', 'beam', 'floor'];

export interface MockGymnastMetrics {
    average: number;
    weekScores: number[];
}

/** Mock 2027 per-apparatus averages + weekly trend for a real roster (real gymnast identities, fabricated numbers) — keyed by gymnastId then event. Events a gymnast doesn't compete are omitted. */
export function buildMockRosterMetrics(
    roster: { gymnastId: number; gymnast: Gymnast }[]
): Record<number, Partial<Record<Event, MockGymnastMetrics>>> {
    const result: Record<number, Partial<Record<Event, MockGymnastMetrics>>> = {};
    for (const { gymnastId, gymnast } of roster) {
        const perEvent: Partial<Record<Event, MockGymnastMetrics>> = {};
        for (const event of EVENTS) {
            if (!gymnast.events[event]) continue;
            const rand = mulberry32(hashSeed(`roster-${gymnastId}-${event}`));
            const average = 9.15 + rand() * 0.65;
            const weekScores = Array.from({ length: CURRENT_WEEK }, () => Number((average + (rand() - 0.5) * 0.3).toFixed(3)));
            perEvent[event] = { average: Number(average.toFixed(3)), weekScores };
        }
        result[gymnastId] = perEvent;
    }
    return result;
}

export interface MockLeagueLeader {
    name: string;
    school: string;
    bestEvent: Event;
    average: number;
}

const LEADER_FIRST_NAMES = ['Ava', 'Sofia', 'Riley', 'Maya', 'Zoe', 'Nora', 'Lily', 'Ellie', 'Jordan', 'Skylar', 'Piper', 'Quinn'];
const LEADER_LAST_NAMES = ['Bennett', 'Carrow', 'Delacroix', 'Ferro', 'Hendrix', 'Marchetti', 'Okafor', 'Reyes', 'Sinclair', 'Tanaka', 'Voss', 'Whitfield'];
const LEADER_SCHOOLS = ['Ridgeview State', 'Coral Bay University', 'Westbrook Tech', 'Ironwood A&M', 'Fairhaven College', 'Summit Ridge U', 'Northgate State', 'Cedar Point University'];

/** A fixed-seed pool of synthetic gymnasts (not tied to the real catalog) for the Analytics page's "League Leaders" list — same list on every load. */
export function buildMockLeagueLeaders(count = 8): MockLeagueLeader[] {
    const rand = mulberry32(hashSeed('league-leaders-2027'));
    const usedNames = new Set<string>();
    return Array.from({ length: count }, () => {
        let name: string;
        do {
            name = `${LEADER_FIRST_NAMES[Math.floor(rand() * LEADER_FIRST_NAMES.length)]} ${LEADER_LAST_NAMES[Math.floor(rand() * LEADER_LAST_NAMES.length)]}`;
        } while (usedNames.has(name));
        usedNames.add(name);
        const school = LEADER_SCHOOLS[Math.floor(rand() * LEADER_SCHOOLS.length)];
        const bestEvent = EVENTS[Math.floor(rand() * EVENTS.length)];
        const average = Number((9.75 + rand() * 0.2).toFixed(3));
        return { name, school, bestEvent, average };
    }).sort((a, b) => b.average - a.average);
}

export { EVENT_LABEL, EVENTS as ANALYTICS_EVENTS };
