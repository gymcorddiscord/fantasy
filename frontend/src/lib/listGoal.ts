import { oneEach, PoolLimit } from './draftPool';

/** About how many gymnasts a draft without a limit can pick from. Only matters for very big leagues. */
const EVERYONE = 1700;

/**
 * About how many gymnasts to put on a draft list so it's unlikely to run out in an autodraft.
 * From replaying drafts with players' real lists: people want many of the same gymnasts, but not all of them, so a team
 * gets as far as half of everyone drafted plus one more team's worth. When the league drafts a big part of its pool,
 * lists look more alike and run out faster. One per school skips everyone from a school the team already has.
 * `poolSize` is null without a limit. Null when there's nobody else to take gymnasts.
 */
export function listGoal(teams: number, rosterSize: number, limit: PoolLimit, poolSize: number | null): number | null {
    if (teams < 2) return null;
    const drafted = teams * rosterSize;
    const pool = poolSize ?? EVERYONE;
    const crowded = drafted * 4 > pool;
    const usual = Math.max(drafted / 2 + rosterSize, crowded ? drafted * 0.8 : 0) + (oneEach(limit) ? rosterSize : 0);
    const goal = Math.ceil(usual / 10) * 10;
    // Without one per school, a list as long as every team put together can't run out.
    return Math.min(goal, pool, oneEach(limit) ? Infinity : drafted);
}
