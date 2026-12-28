import { Text } from 'gymcord-design-system';
import { formatLock } from '../lib/season';
import { SHORTEST_TURN, slowDraftFinish, slowSeconds, turnLength, turnShort } from '../lib/slowDraft';

export interface SlowPlan {
    start: Date;
    teams: number;
    rosterSize: number;
}

/** Seconds for each pick, and whether that's enough for a slow draft. */
export function planSlowDraft({ start, teams, rosterSize }: SlowPlan) {
    const seconds = slowSeconds(start, slowDraftFinish(), teams * rosterSize);
    return { seconds, fits: seconds >= SHORTEST_TURN };
}

/** What the settings add up to. */
export function SlowDraftTime({ plan }: { plan: SlowPlan }) {
    const { teams, rosterSize } = plan;
    const { seconds, fits } = planSlowDraft(plan);
    const picks = `${teams} teams with ${rosterSize} gymnasts each is ${teams * rosterSize} picks`;
    return (
        <div className={`sd-time${fits ? '' : ' sd-time--no'}`} role={fits ? 'status' : 'alert'}>
            {fits ? (
                <>
                    <strong>No more than {turnShort(seconds)} per pick</strong>
                    <Text size="caption" tone="secondary">
                        {picks}. This gets you done by {formatLock(slowDraftFinish())}, before Week 1 locks. When people pick quickly, the limit goes up for later picks.
                    </Text>
                </>
            ) : (
                <>
                    <strong>There isn’t enough time</strong>
                    <Text size="caption" tone="secondary">
                        {picks}, so each one would get {seconds < 60 ? 'less than a minute' : turnLength(seconds)}. A slow draft needs at least {turnLength(SHORTEST_TURN)}. Start sooner, have fewer teams or gymnasts, or pick a live draft.
                    </Text>
                </>
            )}
        </div>
    );
}
