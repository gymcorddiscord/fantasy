/** The sums behind "All teams" (pages/AllTeams.tsx). Loading is in allTeamsLoad.ts. */
import type { Gymnast, LeagueMembership, NcaaTeam } from './api';
import { eventScores, teamTotals, type EventScores } from './potential';
import type { ClubHighs } from './clubHighs';
import { freshmenOnly } from './draftPool';
import { groupStandings, leagueGroups } from './groups';
import { isKind } from './kinds';
import { ordinal, type Event } from './lineups';
import { buildStandings, type LeagueTeam, type TeamWeek } from './standings';

export interface DraftedTeam {
    m: LeagueMembership;
    picks: Gymnast[];
}
export interface Facts {
    /** Her home state. Null if she isn't from the US. */
    state: string | null;
    elite: boolean;
    major: string | null;
}
export interface OnTeams {
    g: Gymnast;
    teams: LeagueMembership[];
}

/** Highest first. What's level goes A to Z. */
function tally<T>(items: T[], key: (item: T) => string): { item: T; n: number }[] {
    const found = new Map<string, { item: T; n: number }>();
    for (const item of items) {
        const was = found.get(key(item));
        if (was) was.n++;
        else found.set(key(item), { item, n: 1 });
    }
    return [...found.entries()].sort(([a, x], [b, y]) => y.n - x.n || a.localeCompare(b)).map(([, v]) => v);
}

/** How many conferences get their own piece of the bar. The rest are "Others". */
const CONFERENCES = 4;
/** Most logos on the page and in the picture (Christa's pick). */
export const LOGOS = 18;

export interface Drafting {
    teams: number;
    picks: number;
    /** By how many picks. */
    schools: { team: NcaaTeam; n: number }[];
    conferences: { name: string; n: number }[];
    /** On two or more teams, the most first. */
    repeated: OnTeams[];
    repeatedFreshmen: OnTeams[];
    /** Each counted once, on however many teams. */
    different: number;
    freshmen: number;
    elite: number;
    /** The top three. Just one from a state isn't a pattern. */
    states: { name: string; n: number }[];
    allStates: { name: string; n: number }[];
    major: { name: string; n: number } | null;
}

export function draftingStats(all: DraftedTeam[], facts: ReadonlyMap<number, Facts>): Drafting {
    const drafted = all.filter((t) => t.picks.length > 0);
    const picks = drafted.flatMap((t) => t.picks);
    const on = new Map<number, OnTeams>();
    for (const { m, picks } of drafted) for (const g of picks) on.set(g.id, { g, teams: [...(on.get(g.id)?.teams ?? []), m] });
    const everyone = [...on.values()];
    const repeated = everyone.filter((o) => o.teams.length > 1).sort((a, b) => b.teams.length - a.teams.length || a.g.lastName.localeCompare(b.g.lastName) || a.g.id - b.g.id);
    const known = everyone.flatMap(({ g }) => facts.get(g.id) ?? []);
    const byConference = tally(picks.map((g) => g.team.conference).filter((c): c is string => Boolean(c)), (c) => c);
    const top = byConference.slice(0, byConference.length === CONFERENCES + 1 ? CONFERENCES + 1 : CONFERENCES);
    const others = picks.length - top.reduce((n, c) => n + c.n, 0);
    const states = tally(known.flatMap((f) => f.state ?? []), (s) => s).map(({ item, n }) => ({ name: item, n }));
    const major = tally(known.flatMap((f) => f.major ?? []), (x) => x.toLowerCase())[0];
    return {
        teams: drafted.length,
        picks: picks.length,
        schools: tally(picks.map((g) => g.team), (t) => t.shortName).map(({ item, n }) => ({ team: item, n })),
        conferences: [...top.map(({ item, n }) => ({ name: item, n })), ...(others > 0 ? [{ name: 'Others', n: others }] : [])],
        repeated,
        repeatedFreshmen: repeated.filter((o) => isKind(o.g, 'freshmen')),
        different: everyone.length,
        freshmen: everyone.filter((o) => isKind(o.g, 'freshmen')).length,
        elite: known.filter((f) => f.elite).length,
        states: states.slice(0, 3).filter((s) => s.n > 1),
        allStates: states,
        // One of them isn't a pattern.
        major: major && major.n > 1 ? { name: major.item, n: major.n } : null
    };
}

const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "You drafted Oklahoma and Minnesota the most", and the line under it. `who` is "You" on the page and "I" in the picture. */
export function draftHeadline(d: Drafting, who: 'You' | 'I' = 'You'): { title: string; detail: string } {
    const most = d.schools[0]?.n ?? 0;
    const top = d.schools.filter((x) => x.n === most);
    if (d.schools.length === 1) return { title: `${who} only drafted ${top[0].team.shortName}`, detail: s(d.picks, 'pick') };
    if (top.length > 2 || most === 1) return { title: `${who} drafted from ${d.schools.length} different schools`, detail: most === 1 ? 'One pick from each' : `Never more than ${most} picks from one school` };
    if (top.length === 2) return { title: `${who} drafted ${top[0].team.shortName} and ${top[1].team.shortName} the most`, detail: `${most} picks each` };
    return { title: `${who} drafted ${top[0].team.shortName} the most`, detail: `${most} of ${who === 'I' ? 'my' : 'your'} ${d.picks} picks` };
}

// ---- where your teams stand ------------------------------------------------

export interface Place {
    m: LeagueMembership;
    /** Your team's place, or your pair's in a Duel league. Null when there's nothing to rank yet. */
    rank: number | null;
    /** How many teams or pairs there are. */
    of: number;
    /** Duel: what's ranked is the pair. */
    pair: boolean;
    /** Versus: how your side is doing. */
    side: 'ahead' | 'behind' | 'level' | null;
}

const best = (a: Place, b: Place) => (a.rank ?? 99) - (b.rank ?? 99) || b.of - a.of || a.m.teamName.localeCompare(b.m.teamName);
/** Best first, with leagues that have nothing to rank at the end. */
export const byPlace = (places: Place[]) => [...places].sort(best);

/** How your side is doing. `before`: nobody has competed yet, so it's only what the teams look like. */
export function sideText(side: NonNullable<Place['side']>, before = false): string {
    if (side === 'level') return before ? 'The sides are even' : 'The sides are level';
    return `Your side is ${before ? { ahead: 'stronger', behind: 'weaker' }[side] : side}`;
}

/** "1st of 6", "Your side is ahead" or null. */
export function placeText(p: Place, before = false): string | null {
    if (p.side) return sideText(p.side, before);
    return p.rank === null ? null : `${ordinal(p.rank)} of ${p.of}${p.pair ? ' pairs' : ''}`;
}

const COLUMNS = 6;
/** The places as columns, from your best one, each with its leagues. The last one takes everything after it: "6th+". */
export function placeColumns(places: Place[]): { label: string; rank: number; leagues: LeagueMembership[] }[] {
    const ranked = byPlace(places.filter((p) => p.rank !== null));
    if (ranked.length === 0) return [];
    const from = ranked[0].rank!;
    const to = ranked.at(-1)!.rank!;
    const n = Math.min(COLUMNS, to - from + 1);
    return Array.from({ length: n }, (_, i) => {
        const rank = from + i;
        const more = i === COLUMNS - 1 && to > rank;
        return { label: `${ordinal(rank)}${more ? '+' : ''}`, rank, leagues: ranked.filter((p) => (more ? p.rank! >= rank : p.rank === rank)).map((p) => p.m) };
    });
}

/** The number most of the leagues share, so scores made of more routines aren't compared with scores made of fewer. */
export function mostCommon(counts: number[]): number {
    return tally(counts, (c) => String(99 - c).padStart(2, '0'))[0]?.item ?? 0;
}

interface SeasonMember {
    id: number;
    leagueId: number;
    group: number | null;
}
const asTeams = (members: SeasonMember[]): LeagueTeam[] =>
    members.map((t) => ({ memberId: t.id, userId: '', teamName: '', color1: null, color2: null, ownerName: '', draftPosition: null, group: t.group, ask: null }));

export interface Preseason {
    places: Place[];
    /** Your teams' scoring potential, the best first. Only leagues that count the same number of scores, and not the ones with only freshmen. */
    strongest: { place: Place; total: number }[];
    /** Some leagues went by Level 10 highs, because freshmen don't have college scores. */
    level10: boolean;
}

/** Before there are scores: every league ranked by scoring potential. */
export function preseasonPlaces(mine: LeagueMembership[], members: SeasonMember[], rosters: ReadonlyMap<number, Gymnast[]>, clubHighs: ReadonlyMap<number, ClubHighs>): Preseason {
    const college: EventScores = eventScores('average');
    const level10: EventScores = eventScores('club', null, clubHighs);
    const common = mostCommon(mine.filter((m) => !freshmenOnly(m.league.poolLimit)).map((m) => m.league.countScore));
    const strongest: Preseason['strongest'] = [];
    const places = mine.map((m): Place => {
        const teams = members.filter((t) => t.leagueId === m.leagueId);
        const only = freshmenOnly(m.league.poolLimit);
        const totals = teamTotals(teams.map((t) => t.id), (id) => rosters.get(id) ?? [], m.league.countScore, only ? level10 : college, true);
        const my = totals.get(m.id);
        const place = { m, pair: false, side: null, of: teams.length, rank: teams.length > 1 ? (my?.place ?? null) : null } as Place;
        const groups = leagueGroups(m.league, asTeams(teams));
        const mineIs = groups.of[m.id];
        if (groups.format !== 'solo') {
            const sum = (id: number) => Math.round(teams.reduce((n, t) => n + (groups.of[t.id] === id ? totals.get(t.id)!.total : 0), 0) * 100) / 100;
            const sums = groups.groups.map((g) => sum(g.id));
            place.rank = null;
            if (mineIs !== undefined && sum(mineIs) > 0 && sums.length > 1) {
                const others = groups.groups.filter((g) => g.id !== mineIs).map((g) => sum(g.id));
                if (groups.format === 'versus') place.side = sum(mineIs) > others[0] ? 'ahead' : sum(mineIs) < others[0] ? 'behind' : 'level';
                else Object.assign(place, { pair: true, of: sums.length, rank: 1 + others.filter((t) => t > sum(mineIs)).length });
            }
        }
        if (my && my.total > 0 && !only && m.league.countScore === common) strongest.push({ place, total: my.total });
        return place;
    });
    return { places, strongest: strongest.sort((a, b) => b.total - a.total || best(a.place, b.place)), level10: mine.some((m) => freshmenOnly(m.league.poolLimit)) };
}

/** One of your gymnasts' scores that counted. */
export interface Counted {
    memberId: number;
    week: number;
    event: Event;
    gymnastId: number;
    score: number;
}
export interface BestWeek {
    m: LeagueMembership;
    week: number;
    total: number;
    /** From the first week anyone scored to the last finished one. Null where there's no score. */
    weeks: { week: number; team: number | null; average: number | null }[];
    /** Set when some of your leagues count another number of scores, so they're left out. */
    countScore: number | null;
}
export interface SeasonSoFar {
    /** The last week in the standings. */
    week: number;
    /** Its scores are still coming in. */
    live: boolean;
    over: boolean;
    places: Place[];
    /** Leagues where all there is so far is practice. */
    practice: number;
    best: BestWeek | null;
    /** The five with the most points, added up across your teams. */
    scorers: { gymnastId: number; points: number; teams: number }[];
    /** Weeks one of your teams had its league's top score. Solo leagues only. */
    wins: number;
    /** Each 10 once, on however many teams it counted. */
    tens: number;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const SCORERS = 25;

/** The season so far, or null when nobody has a score yet. `standingsLive`: the week can still change, as on the Leaderboard. `finished`: the last week whose scores are in. */
export function seasonSoFar(
    mine: LeagueMembership[],
    members: SeasonMember[],
    weeks: ReadonlyMap<number, Map<number, TeamWeek>>,
    counted: Counted[],
    { week, finished, standingsLive, over }: { week: number; finished: number; standingsLive: boolean; over: boolean }
): SeasonSoFar | null {
    const scored = (id: number) => [...(weeks.get(id)?.values() ?? [])].some((w) => w.scored > 0);
    if (!members.some((t) => scored(t.id))) return null;
    let wins = 0;
    let practice = 0;
    const places = mine.map((m): Place => {
        const teams = members.filter((t) => t.leagueId === m.leagueId);
        const { firstWeek, practiceAndDrop } = m.league;
        const place: Place = { m, rank: null, of: teams.length, pair: false, side: null };
        if (teams.length < 2 || week < firstWeek || !teams.some((t) => scored(t.id))) return place;
        const all = asTeams(teams);
        const its = new Map(teams.map((t) => [t.id, weeks.get(t.id) ?? new Map<number, TeamWeek>()]));
        const rows = buildStandings(all, its, week, { firstWeek, practiceAndDrop, live: standingsLive });
        const onlyPractice = practiceAndDrop && week === firstWeek;
        if (onlyPractice) practice++;
        const me = rows.find((r) => r.team.memberId === m.id);
        const groups = leagueGroups(m.league, all);
        if (groups.format === 'solo') {
            wins += me?.weeklyWins ?? 0;
            return { ...place, rank: me?.rank ?? null };
        }
        const standing = groupStandings(groups, rows, [], onlyPractice);
        const my = standing.find((x) => x.group.id === groups.of[m.id]);
        const other = standing.find((x) => x !== my);
        if (!my || !other) return place;
        if (groups.format === 'duel') return { ...place, pair: true, rank: my.rank, of: standing.length };
        return { ...place, side: my.total > other.total ? 'ahead' : my.total < other.total ? 'behind' : 'level' };
    });

    const practiceWeek = new Map(mine.map((m) => [m.id, m.league.practiceAndDrop && week > m.league.firstWeek ? m.league.firstWeek : 0]));
    const points = new Map<number, { points: number; teams: Set<number> }>();
    for (const c of counted) {
        // A practice week adds no points, unless it's all there is.
        if (practiceWeek.get(c.memberId) === c.week) continue;
        const p = points.get(c.gymnastId) ?? { points: 0, teams: new Set<number>() };
        p.points += c.score;
        p.teams.add(c.memberId);
        points.set(c.gymnastId, p);
    }
    return {
        week,
        live: finished < week,
        over,
        places,
        practice,
        best: bestWeek(mine, weeks, finished),
        scorers: [...points.entries()].map(([gymnastId, p]) => ({ gymnastId, points: r3(p.points), teams: p.teams.size })).sort((a, b) => b.points - a.points || a.gymnastId - b.gymnastId).slice(0, SCORERS),
        wins,
        tens: new Set(counted.filter((c) => c.score === 10).map((c) => `${c.gymnastId}:${c.event}:${c.week}`)).size
    };
}

/** Practice weeks don't count in the standings, so they can't be the best week either. */
function bestWeek(mine: LeagueMembership[], weeks: ReadonlyMap<number, Map<number, TeamWeek>>, finished: number): BestWeek | null {
    const score = (m: LeagueMembership, w: number) => {
        const t = m.league.practiceAndDrop && w === m.league.firstWeek ? null : weeks.get(m.id)?.get(w);
        return t && t.scored > 0 ? t.total : null;
    };
    const nums = Array.from({ length: finished }, (_, i) => i + 1);
    const playing = mine.filter((m) => nums.some((w) => score(m, w) !== null));
    if (playing.length === 0) return null;
    const common = mostCommon(playing.map((m) => m.league.countScore));
    const same = playing.filter((m) => m.league.countScore === common);
    const top = same.flatMap((m) => nums.flatMap((week) => ({ m, week, total: score(m, week) ?? 0 }))).sort((a, b) => b.total - a.total || a.week - b.week)[0];
    const from = nums.find((w) => same.some((m) => score(m, w) !== null))!;
    return {
        ...top,
        weeks: nums.slice(from - 1).map((week) => {
            const totals = same.flatMap((m) => score(m, week) ?? []);
            return { week, team: score(top.m, week), average: totals.length > 0 ? r3(totals.reduce((a, b) => a + b, 0) / totals.length) : null };
        }),
        countScore: same.length < playing.length ? common : null
    };
}

// ---- headlines -------------------------------------------------------------

const leagues = (n: number) => s(n, 'league');

/** The top line of Performance. A best place in the bottom half of its league isn't a headline, so the best week is. */
export function seasonHeadline(x: SeasonSoFar, who: 'You' | 'I' = 'You'): { title: string; detail: string | null; /** It's about the best week, so the page shows that first. */ best?: true } {
    const my = who === 'I' ? 'my' : 'your';
    const My = who === 'I' ? 'My' : 'Your';
    const ranked = byPlace(x.places.filter((p) => p.rank !== null));
    const first = ranked.filter((p) => p.rank === 1).length;
    const of = who === 'I' ? ` of my ${leagues(x.places.length)}` : ` ${first === 1 ? 'league' : 'leagues'}`;
    if (first > 0) return { title: x.over ? `${who} finished 1st in ${first}${of}` : `${who}’${who === 'I' ? 'm' : 're'} in 1st place in ${first}${of}`, detail: null };
    const top = ranked[0];
    if (top && top.rank! <= Math.ceil(top.of / 2)) {
        const n = ranked.filter((p) => p.rank === top.rank).length;
        return { title: `${My} best place ${x.over ? 'was' : 'is'} ${ordinal(top.rank!)}`, detail: `In ${n} of ${my} ${leagues(x.places.length)}` };
    }
    const ahead = x.places.filter((p) => p.side === 'ahead').length;
    if (ahead > 0) return { title: `${My} side ${x.over ? 'won' : 'is ahead'} in ${leagues(ahead)}`, detail: null };
    if (x.best) return { title: `${My} best week ${x.over ? 'was' : 'so far is'} ${x.best.total.toFixed(3)}`, detail: `${x.best.m.teamName}, Week ${x.best.week}`, best: true };
    return { title: x.over ? `How ${my} teams did` : `How ${my} teams are doing`, detail: null };
}

export function preseasonHeadline(p: Preseason): string | null {
    const ranked = byPlace(p.places.filter((x) => x.rank !== null));
    const first = ranked.filter((x) => x.rank === 1).length;
    if (first > 0) return `You have the strongest team in ${leagues(first)}`;
    const top = ranked[0];
    if (top && top.rank! <= Math.ceil(top.of / 2)) return `Your strongest team ranks ${ordinal(top.rank!)}`;
    const ahead = p.places.filter((x) => x.side === 'ahead').length;
    if (ahead > 0) return `Your side is stronger in ${leagues(ahead)}`;
    return p.strongest[0] ? `${p.strongest[0].place.m.teamName} is your strongest team` : null;
}
