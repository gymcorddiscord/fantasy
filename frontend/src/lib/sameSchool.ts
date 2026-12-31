import type { Gymnast, League } from './api';
import { schoolmate, type PoolLimit } from './draftPool';
import type { TradeFit } from './roundThemes';
import { isWeekLocked, seasonFor } from './season';
import { supabase } from './supabase';

/**
 * Leagues with a school wheel: a new gymnast comes from the same school as the one she replaces, and nobody spins for her.
 * The database checks every trade (db/migrations/20270507_same_school.sql).
 */
export const sameSchool = (l: Pick<League, 'tradeMode' | 'draftStyle' | 'tradeWheel' | 'draftWheel' | 'roundThemes' | 'aliasMode'>) =>
    l.tradeMode !== 'none' && !l.roundThemes && !l.aliasMode && (l.draftStyle === 'previously_drafted' ? l.tradeWheel : l.draftWheel) === 'school';

/** Whether it counts yet. Teams that drafted somewhere else can still fill in who they drafted until Week 1 locks. */
export const sameSchoolNow = (l: Parameters<typeof sameSchool>[0] & Pick<League, 'placeholders'>) => sameSchool(l) && (l.draftStyle !== 'previously_drafted' || l.placeholders || isWeekLocked(seasonFor(), 1));

/** What everyone reads about it. The bot has its own copy in discord-league/message.ts. */
export const SAME_SCHOOL_RULE = 'A new gymnast has to come from the same school as the one she replaces. If nobody from there is left, you can add anyone.';

/** An open spot, and the school of whoever left it. */
export interface SchoolSpot {
    team: number;
    school: number;
    /** Who left it. She doesn't count as someone who's left there. */
    gymnast: number;
}
export async function fetchSchoolSpots(leagueId: number): Promise<SchoolSpot[]> {
    const { data, error } = await supabase.from('school_spots').select('league_member_id, ncaa_team_id, gymnast_id').eq('league_id', leagueId);
    if (error) throw error;
    return data.map((r) => ({ team: r.league_member_id, school: r.ncaa_team_id, gymnast: r.gymnast_id }));
}

/** Everything needed to say which trades fit. */
export interface SchoolTrades {
    spots: SchoolSpot[];
    /** Which team each rostered gymnast is on. */
    teamOf: (gymnastId: number) => number | undefined;
    size: number;
    /** Everyone nobody has, in this league's draft pool. */
    free: Gymnast[];
    limit: PoolLimit;
}

/** The same check as school_problem() in the database. */
export function schoolFit({ spots, teamOf, size, free, limit }: SchoolTrades): TradeFit {
    const after = (team: Gymnast[], drops: Gymnast[]) => {
        const id = team.length > 0 ? teamOf(team[0].id) : undefined;
        const out = new Set(drops.map((g) => g.id));
        const staying = team.filter((g) => !out.has(g.id));
        /** The schools open spots ask for, and how many spots can go to anyone. */
        const mine = spots.filter((s) => s.team === id);
        const open = mine.map((s) => s.school);
        const others = free.filter((g) => !mine.some((s) => s.gymnast === g.id));
        return { others, staying, open, any: Math.max(0, size - staying.length - drops.length - open.length) };
    };
    /** Whether a team could still get someone else from this school, not counting anyone out for the season. */
    const left = (school: number, { others, staying }: { others: Gymnast[]; staying: Gymnast[] }, adds: Gymnast[] = []) =>
        others.some((g) => g.team.id === school && g.injuryStatus !== 'long_term' && !schoolmate(limit, g, staying) && !adds.some((a) => a.id === g.id));
    return {
        by: 'school',
        rule: SAME_SCHOOL_RULE,
        spot: () => null,
        takers: (team, drops) => {
            const now = after(team, drops);
            const { open, any } = now;
            const schools = drops.length > 0 ? drops.map((g) => g.team.id) : open;
            if ((drops.length === 0 && any > 0) || schools.some((s) => !left(s, now))) return null;
            return new Set(free.filter((g) => schools.includes(g.team.id)).map((g) => g.id));
        },
        fits: (adds, team, drops) => {
            const now = after(team, drops);
            const { staying, open, any } = now;
            // More gymnasts than spots is for the roster size to say.
            if (staying.length + adds.length > size) return true;
            const from = drops.map((g) => g.team.id);
            const take = (list: number[], school: number) => {
                const at = list.indexOf(school);
                if (at >= 0) list.splice(at, 1);
                return at >= 0;
            };
            // Everyone who goes is replaced first. Only more adds than drops go to open spots.
            const rest = adds.filter((g) => !take(from, g.team.id));
            const others = rest.filter((g) => !take(open, g.team.id));
            const gone = (list: number[]) => list.filter((s) => !left(s, now, adds)).length;
            const wild = gone(from);
            return rest.length <= wild + Math.max(0, adds.length - drops.length) && others.length <= wild + any + gone(open);
        }
    };
}
