import { api } from './api';
import type { LineupNumbers } from './lineupNumbers';
import { EVENTS } from './lineups';
import { buildRows, LAST_SEASON, loadSeason } from './seasonStats';

/** The same numbers as Gymnast stats and your draft list. */
export async function loadLineupNumbers(season: number, started: boolean): Promise<LineupNumbers> {
    // Everyone, not only the roster: her rank is among all the gymnasts at her school.
    const { gymnasts } = await api.gymnasts({});
    const teamOf = new Map(gymnasts.map((g) => [g.id, g.team.id]));
    const rows = async (year: number) => buildRows(gymnasts, year, await loadSeason(year, teamOf), new Map(), new Map());
    const [last, current] = await Promise.all([rows(LAST_SEASON), started && season !== LAST_SEASON ? rows(season) : null]);
    return (id, event, stat) => {
        const at = EVENTS.indexOf(event);
        // Rank on team always goes by last season, over this season's roster.
        const now = stat === 'teamRank' ? null : (current?.get(id)?.values[stat][at] ?? null);
        if (now != null) return { value: now, fromLastSeason: false };
        const before = last.get(id)?.values[stat][at] ?? null;
        return { value: before, fromLastSeason: before != null };
    };
}
