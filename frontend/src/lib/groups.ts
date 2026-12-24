import type { League } from './api';
import type { LeagueTeam, StandingRow, TeamWeek } from './standings';
import { Event, EVENTS } from './lineups';
import { supabase } from './supabase';

/** How a league is played: every team for itself, two sides, or teams of two. */
export type LeagueFormat = 'solo' | 'versus' | 'duel';
/** How teams get a side or a partner. */
export type PlacedBy = 'players' | 'random' | 'host';
type Format = Pick<League, 'format' | 'sideNames' | 'placedBy'>;

export const FORMATS: { value: LeagueFormat; name: string; text: string }[] = [
    { value: 'solo', name: 'Solo', text: 'Every team for itself' },
    { value: 'versus', name: 'Versus', text: 'Two sides. Each side’s scores add up' },
    { value: 'duel', name: 'Duel', text: 'Teams of two. Partners’ scores add up' }
];
export const formatName = (f: LeagueFormat) => FORMATS.find((x) => x.value === f)!.name;

export const SIDE_NAME_MAX = 30;
/** What the two sides are called, with a stand-in for a name left empty. */
export const sideLabels = (names: string[] | null): [string, string] => [names?.[0]?.trim() || 'Side 1', names?.[1]?.trim() || 'Side 2'];
/** A side as a group of teams: "Naughty Team", unless its name already says so. */
export const sideTeam = (name: string) => (/\bteam\b/i.test(name) ? name : `${name} Team`);
export function sideNameError(names: string[]): string | null {
    const [a, b] = sideLabels(names);
    if (a.toLowerCase() === b.toLowerCase()) return 'The two sides need different names.';
    return Math.max(a.length, b.length) > SIDE_NAME_MAX ? `Side names are up to ${SIDE_NAME_MAX} characters.` : null;
}

/** Who picks, as choices for the host. */
export const placeChoices = (format: LeagueFormat): { value: PlacedBy; label: string }[] =>
    format === 'versus'
        ? [
              { value: 'players', label: 'They pick when they join' },
              { value: 'random', label: 'The site picks at random' },
              { value: 'host', label: 'You place them in League settings' }
          ]
        : [
              { value: 'players', label: 'They ask each other' },
              { value: 'random', label: 'The site picks at random' },
              { value: 'host', label: 'You pair them in League settings' }
          ];

/** The format in a sentence or two, for someone about to join. */
export function formatSummary(l: Format & Pick<League, 'maxTeams'>): string {
    if (l.format === 'versus') {
        const [a, b] = sideLabels(l.sideNames);
        const how = { players: 'You pick your side when you join.', random: 'Sides are drawn at random.', host: 'The league host puts you on a side.' }[l.placedBy];
        return `Versus: ${a} against ${b}${l.maxTeams ? `, up to ${l.maxTeams / 2} players each` : ''}. ${how}`;
    }
    if (l.format === 'duel') {
        const how = { players: 'You pick a partner, and your scores add up.', random: 'You get a partner at random, and your scores add up.', host: 'The league host picks your partner, and your scores add up.' }[l.placedBy];
        return `Duel: teams of two. ${how}`;
    }
    return 'Solo: every team for itself.';
}

// ---- who is with whom ------------------------------------------------------

export interface GroupInfo {
    id: number;
    name: string;
    color1: string;
    color2: string;
}
/** What it takes to work out who is with whom. */
type Placed = Pick<LeagueTeam, 'memberId' | 'ownerName' | 'group'>;
export interface Groups<T extends Placed = LeagueTeam> {
    format: LeagueFormat;
    /** The two sides, or every pair. */
    groups: GroupInfo[];
    /** Team -> its side or pair. */
    of: Record<number, number>;
    /** Teams without a side or a partner. */
    alone: T[];
}

// Sides are gray, so they never look like one team's colors.
const SIDE_COLORS = [
    ['#52525b', '#71717a'],
    ['#e4e4e7', '#a1a1aa']
];

export function leagueGroups<T extends Placed>(league: Format | null | undefined, teams: T[]): Groups<T> {
    const format = league?.format ?? 'solo';
    if (!league || format === 'solo') return { format: 'solo', groups: [], of: {}, alone: [] };
    const count = new Map<number, number>();
    for (const t of teams) if (t.group !== null) count.set(t.group, (count.get(t.group) ?? 0) + 1);
    const real = (id: number | null): id is number => id !== null && (format === 'versus' ? id === 1 || id === 2 : count.get(id) === 2);
    const groups =
        format === 'versus'
            ? sideLabels(league.sideNames).map((name, i) => ({ id: i + 1, name, color1: SIDE_COLORS[i][0], color2: SIDE_COLORS[i][1] }))
            : [...count.keys()].filter(real).sort((a, b) => a - b).map((id) => ({ id, name: teams.filter((t) => t.group === id).map((t) => t.ownerName).join(' and '), color1: '', color2: '' }));
    const of: Record<number, number> = {};
    for (const t of teams) if (real(t.group)) of[t.memberId] = t.group;
    return { format, groups, of, alone: teams.filter((t) => !real(t.group)) };
}

/** A team's side ("Sun") or partner ("with Dana"), or null when it has none. */
export function groupLabel<T extends Placed>(g: Groups<T>, teams: T[], memberId: number): string | null {
    const id = g.of[memberId];
    if (id === undefined) return null;
    if (g.format === 'versus') return g.groups.find((x) => x.id === id)!.name;
    return `with ${teams.find((t) => t.memberId !== memberId && g.of[t.memberId] === id)!.ownerName}`;
}

/** Why the draft can't split this league evenly, or null when it can. uneven_groups() in the database says the same. */
export function unevenText(league: Format, teams: LeagueTeam[]): string | null {
    if (league.format === 'solo') return null;
    const n = teams.length;
    if (n % 2 === 1) return `${formatName(league.format)} needs an even number of teams, and this league has ${n}.`;
    if (league.format === 'versus') {
        const on = [1, 2].map((s) => teams.filter((t) => t.group === s).length);
        const [a, b] = sideLabels(league.sideNames);
        if (Math.max(...on) > n / 2) return `Both sides need the same number of teams. ${a} has ${on[0]} and ${b} has ${on[1]}.`;
    }
    return null;
}

// ---- standings -------------------------------------------------------------

export interface GroupRow {
    group: GroupInfo;
    /** Best season total first. */
    members: StandingRow[];
    total: number;
    week: number;
    rank: number;
    /** Positive = moved up since the week before. */
    movement: number;
    behind: number;
}
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const sum = (xs: number[]) => r3(xs.reduce((a, b) => a + b, 0));

/**
 * A side or pair scores what its teams' season totals add up to. While the only week is practice there are no
 * season totals yet, so they're compared on that week, the way teams are.
 */
export function groupStandings(g: Groups, rows: StandingRow[], prevRows: StandingRow[], practice = false): GroupRow[] {
    const score = (r: StandingRow) => (practice ? (r.week?.total ?? 0) : r.total);
    const total = (rs: StandingRow[], id: number) => sum(rs.filter((r) => g.of[r.team.memberId] === id).map(score));
    const rankIn = (rs: StandingRow[]) => {
        const s = g.groups.map((x) => ({ id: x.id, t: total(rs, x.id) })).sort((a, b) => b.t - a.t);
        return new Map(s.map((x) => [x.id, s.findIndex((y) => y.t === x.t) + 1]));
    };
    const now = rankIn(rows);
    const before = !practice && prevRows.some((r) => r.total > 0) ? rankIn(prevRows) : null;
    const out = g.groups.map((group) => {
        const members = rows.filter((r) => g.of[r.team.memberId] === group.id).sort((a, b) => score(b) - score(a));
        return {
            group,
            members,
            total: total(rows, group.id),
            week: sum(members.map((m) => m.week?.total ?? 0)),
            rank: now.get(group.id)!,
            movement: before ? before.get(group.id)! - now.get(group.id)! : 0,
            behind: 0
        };
    });
    const top = Math.max(0, ...out.map((o) => o.total));
    return out.map((o) => ({ ...o, behind: r3(top - o.total) })).sort((a, b) => a.rank - b.rank || a.group.id - b.group.id);
}

export type Weeks = Map<number, Map<number, TeamWeek>>;
export function groupWeek(g: Groups, teams: LeagueTeam[], weeks: Weeks, id: number, week: number, event: Event | 'all' = 'all'): number {
    return sum(
        teams
            .filter((t) => g.of[t.memberId] === id)
            .map((t) => {
                const w = weeks.get(t.memberId)?.get(week);
                return (event === 'all' ? w?.total : w?.byEvent[event]) ?? 0;
            })
    );
}
export const groupEvents = (g: Groups, teams: LeagueTeam[], weeks: Weeks, id: number, nums: number[]) =>
    Object.fromEntries(EVENTS.map((e) => [e, sum(nums.map((w) => groupWeek(g, teams, weeks, id, w, e)))])) as Record<Event, number>;

/** Versus: how many of these weeks each side won. A tie counts for nobody. */
export function weeksWon(g: Groups, teams: LeagueTeam[], weeks: Weeks, nums: number[]): Map<number, number> {
    const wins = new Map<number, number>();
    for (const w of nums) {
        const [x, y] = g.groups.map((q) => ({ id: q.id, t: groupWeek(g, teams, weeks, q.id, w) }));
        if (x.t !== y.t) wins.set(x.t > y.t ? x.id : y.id, (wins.get(x.t > y.t ? x.id : y.id) ?? 0) + 1);
    }
    return wins;
}

// ---- changes ---------------------------------------------------------------
// The database checks every rule again, and its messages are written for players.

async function call(fn: string, args: Record<string, unknown>) {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) throw error;
    return data;
}
export const pickSide = (memberId: number, side: number) => call('pick_side', { p_member: memberId, p_side: side });
/** Null takes the question back. True when they had already asked, so you're partners now. */
export const askPartner = (memberId: number, to: number | null): Promise<boolean> => call('ask_partner', { p_member: memberId, p_to: to });
export const answerPartner = (memberId: number, from: number, yes: boolean) => call('answer_partner', { p_member: memberId, p_from: from, p_yes: yes });
export const leavePartner = (memberId: number) => call('leave_partner', { p_member: memberId });
/** A link that lets one person in as this team's partner. It isn't the league's invite code. */
export const partnerLink = async (memberId: number) => `${window.location.origin}${window.location.pathname}#/join/${await call('my_partner_link', { p_member: memberId })}`;
/** The person's own team in the league, now paired with the link's owner. Null when they aren't in it. */
export const openPartnerLink = (code: string): Promise<number | null> => call('use_partner_link', { p_code: code });
export const saveFormat = (leagueId: number, format: LeagueFormat, sideNames: string[] | null, placedBy: PlacedBy, moved: Record<number, number | null>) =>
    call('set_league_format', { p_league: leagueId, p_format: format, p_side_names: sideNames, p_placed_by: placedBy, p_groups: moved });
