import { useState, type ReactNode } from 'react';
import { Button, Dropdown, Text } from 'gymcord-design-system';
import { formatLock } from '../lib/season';
import { latestEnd, NOTICE, SHORTEST_TURN, slowDraftFinish, slowSeconds, TURN_CHOICES, turnLength, turnShort } from '../lib/slowDraft';
import type { Wheel } from '../lib/wheel';
import { useNow } from '../lib/useNow';
import { Dialog } from './Dialog';

export interface SlowPlan {
    start: Date;
    teams: number;
    rosterSize: number;
    /** The host's own time for each pick. Null: worked out from the time left. */
    own: number | null;
}

/** Seconds for each pick, and whether there's enough time for a slow draft. */
export function planSlowDraft({ start, teams, rosterSize, own }: SlowPlan) {
    const workedOut = slowSeconds(start, slowDraftFinish(), teams * rosterSize);
    return { seconds: own ?? workedOut, workedOut, fits: workedOut >= SHORTEST_TURN };
}

/** Worked out by the site, or a time the host chooses. */
export function TurnTimeDropdown({ own, workedOut, onChange }: { own: number | null; workedOut: number; onChange: (seconds: number | null) => void }) {
    const choices = own === null || TURN_CHOICES.includes(own) ? TURN_CHOICES : [...TURN_CHOICES, own].sort((a, b) => a - b);
    return (
        <Dropdown
            options={[{ value: 'auto', label: `Let the site decide (${turnShort(workedOut)} now)` }, ...choices.map((c) => ({ value: String(c), label: turnLength(c) }))]}
            value={own === null ? 'auto' : String(own)}
            onChange={(v) => onChange(v === 'auto' ? null : Number(v))}
        />
    );
}

/** When a slow draft starts. Either way it waits for a full league, unless the host starts it. The picker only matters with a set time. */
export function SlowStartChoice({ label: title, whenFull, onChange, children }: { /** Where nothing above it asks the question. */ label?: string; whenFull: boolean; onChange: (whenFull: boolean) => void; children: ReactNode }) {
    const option = (full: boolean, label: string, says: string) => (
        <button type="button" role="radio" className="priority-opt" aria-checked={whenFull === full} onClick={() => onChange(full)}>
            <span className={`priority-check cl-radio${whenFull === full ? ' priority-check--on' : ''}`} />
            <span className="sd-start__text">
                <span>{label}</span>
                <small>{says}</small>
            </span>
        </button>
    );
    return (
        <div className="sd-start">
            {title && <span className="sd-start__title">{title}</span>}
            <div role="radiogroup" aria-label="When the draft starts" className="priority-list">
                {option(false, 'At a set time', 'If the league isn’t full by then, it waits.')}
                {!whenFull && <div className="sd-start__under">{children}</div>}
                {option(true, 'When the league is full', `${NOTICE} minutes after the last spot is taken.`)}
            </div>
            <p className="sd-start__title">You can also start it yourself once 2 teams are in.</p>
        </div>
    );
}

interface NoteProps {
    from: Date;
    finish: Date;
    picks: number;
    own: number | null;
    wheel?: Wheel | null;
}

/** Whether the draft makes it before the deadline with this time, and what happens if it doesn't. */
export function TurnTimeNote({ from, finish, picks, own, wheel }: NoteProps) {
    if (own === null) return <>This gets you done by {formatLock(finish)}, before Week 1 locks. When people pick quickly, the limit goes up for later picks.</>;
    const end = latestEnd(from, own, picks);
    if (end <= finish) return <>Even if everyone uses all of their time, you’re done by {formatLock(end)}.</>;
    const each = Math.max(0, finish.getTime() - from.getTime()) / 1000 / Math.max(1, picks);
    return (
        <>
            <strong className="sd-late">Pick as fast as you can, so your league finishes on time.</strong> Picks need to average less than {turnLength(Math.max(60, each))}. On {formatLock(finish)}, the site {wheel === 'gymnast' ? 'spins for the rest' : `${wheel ? 'spins for the rest and picks' : 'picks the rest'} from your draft lists`}.
        </>
    );
}

/** What the settings add up to. */
export function SlowDraftTime({ plan, whenFull, wheel }: { plan: SlowPlan; /** No start time, so this is what it would be if the league filled up now. */ whenFull?: boolean; wheel?: Wheel | null }) {
    const { start, teams, rosterSize, own } = plan;
    const { seconds, workedOut, fits } = planSlowDraft(plan);
    const picks = `${teams} teams with ${rosterSize} gymnasts each is ${teams * rosterSize} picks`;
    if (!fits) {
        return (
            <div className="sd-time sd-time--no" role="alert">
                <strong>There isn’t enough time</strong>
                <Text size="caption" tone="secondary">
                    {picks}, so each one would get {workedOut < 60 ? 'less than a minute' : turnLength(workedOut)}. A slow draft needs at least {turnLength(SHORTEST_TURN)}. Start sooner, have fewer teams or gymnasts, or pick a live draft.
                </Text>
            </div>
        );
    }
    const note = (
        <Text size="caption" tone="secondary">
            {(own === null || latestEnd(start, own, teams * rosterSize) <= slowDraftFinish()) && `${picks}. `}<TurnTimeNote from={start} finish={slowDraftFinish()} picks={teams * rosterSize} own={own} wheel={wheel} />{whenFull && ' The longer the league takes to fill, the less time there is.'}
        </Text>
    );
    // The menu above already says a time the host chose.
    if (own !== null) return <div className="sd-note" role="status">{note}</div>;
    return (
        <div className="sd-time" role="status">
            <strong>No more than {turnShort(seconds)} per pick</strong>
            {note}
        </div>
    );
}

/** The host changes the time while the draft is running. */
export function TurnTimeDialog({ own, seconds, finishBy, picksLeft, upName, wheel, busy, onSave, onClose }: { own: number | null; /** The limit as it is now. */ seconds: number; finishBy: number; picksLeft: number; /** Null when it's the host's own turn. */ upName: string | null; wheel?: Wheel | null; busy: boolean; onSave: (seconds: number | null) => Promise<boolean>; onClose: () => void }) {
    const [choice, setChoice] = useState(own);
    const now = new Date(useNow());
    const finish = new Date(finishBy);
    const workedOut = Math.max(60, slowSeconds(now, finish, picksLeft));
    const next = choice ?? workedOut;
    return (
        <Dialog
            open
            title="Time limit for each pick"
            onClose={onClose}
            actions={
                <>
                    <Button variant="tertiary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button disabled={busy || choice === own} onClick={async () => (await onSave(choice)) && onClose()}>
                        Save
                    </Button>
                </>
            }
        >
            <div className="sd-change">
                <TurnTimeDropdown own={choice} workedOut={workedOut} onChange={setChoice} />
                <p className="tr-meta">
                    {picksLeft} {picksLeft === 1 ? 'pick is' : 'picks are'} left. <TurnTimeNote from={now} finish={finish} picks={picksLeft} own={choice} wheel={wheel} />
                </p>
                {choice !== own && (
                    <p className="tr-meta">
                        {next > seconds ? `${upName ? `${upName} gets` : 'You get'} the extra time right away. ` : next < seconds ? `${upName ? `${upName} keeps the time they have` : 'You keep the time you have'} now, and the new limit starts with the next pick. ` : ''}The bot tells your league.
                    </p>
                )}
            </div>
        </Dialog>
    );
}
