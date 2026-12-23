import { describe, expect, it } from 'vitest';
import { groupLabel, groupStandings, leagueGroups, unevenText, weeksWon } from '../../frontend/src/lib/groups';
import { buildStandings, type LeagueTeam, type TeamWeek } from '../../frontend/src/lib/standings';

const team = (memberId: number, group: number | null): LeagueTeam => ({ memberId, userId: '', teamName: `Team ${memberId}`, color1: null, color2: null, ownerName: `Player ${memberId}`, draftPosition: null, group, ask: null });
const week = (total: number): TeamWeek => ({ total, byEvent: { vault: total, bars: 0, beam: 0, floor: 0 }, dropped: 0, counted: 1, scored: 1, selections: 1 });
const scores = (all: Record<number, number[]>) => new Map(Object.entries(all).map(([id, totals]) => [Number(id), new Map(totals.map((t, i) => [i + 1, week(t)]))]));
const DUEL = { format: 'duel', sideNames: null, placedBy: 'players' } as const;
const rules = { firstWeek: 1, practiceAndDrop: true, live: false };
const versus = { format: 'versus' as const, placedBy: 'players' as const, sideNames: ['Sun', 'Moon'] };

describe('sides and pairs', () => {
    it('a side adds up its teams’ season totals, each without its own lowest week', () => {
        const teams = [team(1, 1), team(2, 1), team(3, 2), team(4, 2)];
        // Week 1 is practice. Each team drops its lowest week after it.
        const weeks = scores({ 1: [90, 10, 20, 30], 2: [0, 5, 1, 5], 3: [0, 20, 20, 1], 4: [0, 3, 9, 8] });
        const g = leagueGroups(versus, teams);
        const rows = groupStandings(g, buildStandings(teams, weeks, 4, rules), buildStandings(teams, weeks, 3, rules));
        expect(rows.map((r) => [r.group.name, r.total, r.rank, r.behind])).toEqual([['Sun', 60, 1, 0], ['Moon', 57, 2, 3]]);
        expect(rows[0].members.map((m) => m.team.memberId)).toEqual([1, 2]);
        // Week 2 was 15 to 23, Week 3 was 21 to 29, Week 4 was 35 to 9.
        expect([...weeksWon(g, teams, weeks, [2, 3, 4])]).toEqual([[2, 2], [1, 1]]);
    });
    it('practice compares that week, and doesn’t move anyone', () => {
        const teams = [team(1, 1), team(2, 2)];
        const weeks = scores({ 1: [10, 30], 2: [20, 20] });
        const g = leagueGroups(versus, teams);
        expect(groupStandings(g, buildStandings(teams, weeks, 1, rules), [], true).map((r) => [r.group.name, r.total])).toEqual([['Moon', 20], ['Sun', 10]]);
        expect(groupStandings(g, buildStandings(teams, weeks, 2, rules), buildStandings(teams, weeks, 1, rules)).map((r) => r.movement)).toEqual([0, 0]);
    });
    it('pairs need two teams, and ties share a place', () => {
        const teams = [team(1, 1), team(2, 1), team(3, 2), team(4, 2), team(5, 3), team(6, null)];
        const g = leagueGroups(DUEL, teams);
        expect(g.groups.map((x) => x.id)).toEqual([1, 2]);
        expect(g.alone.map((t) => t.memberId)).toEqual([5, 6]);
        expect([groupLabel(g, teams, 1), groupLabel(g, teams, 5)]).toEqual(['with Player 2', null]);
        const weeks = scores({ 1: [5], 2: [5], 3: [4], 4: [6], 5: [99], 6: [1] });
        expect(groupStandings(g, buildStandings(teams, weeks, 1), []).map((r) => r.rank)).toEqual([1, 1]);
    });
    it('says what an uneven league is waiting for', () => {
        expect(unevenText(DUEL, [team(1, null)])).toBe('Duel needs an even number of teams, and this league has 1.');
        expect(unevenText(versus, [team(1, 1), team(2, 1), team(3, 1), team(4, null)])).toBe('Both sides need the same number of teams. Sun has 3 and Moon has 0.');
        expect(unevenText(versus, [team(1, 1), team(2, null)])).toBe(null);
        expect(unevenText({ ...DUEL, format: 'solo' }, [team(1, null)])).toBe(null);
    });
});
