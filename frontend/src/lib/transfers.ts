import type { NcaaTeam } from './api';
import file from './transfers.json';

/** One move to another college. */
export interface Transfer {
    /** The school she left. It may not have a team any more. */
    school: Pick<NcaaTeam, 'shortName' | 'logoUrl' | 'color'>;
    /** Her first season at the next school. */
    season: number;
}

/** Every college she transferred from, newest first. Empty if she never has, as far as we know. */
export function transfersOf(gymnastId: number): Transfer[] {
    const moves = (file.from as unknown as Record<string, [school: string, season: number][]>)[gymnastId] ?? [];
    return moves.map(([school, season]) => ({
        school: { shortName: (file.schools as Record<string, string>)[school], logoUrl: `logos/${school}.png`, color: null },
        season
    }));
}
