import { KIND_GROUPS, MOST_KINDS, inFormOrder } from '../lib/everyTeam';
import '../styles/every-team.css';

/** The three ways a draft can have a theme. Theme rounds (each round has its own) joins this list when it's built. */
export function DraftThemes({ on, onChange, blocked, later }: { /** The kinds are picked in a later step. */ later?: boolean; on: boolean; onChange: (on: boolean) => void; /** Why a theme can't go with the league's other choices. */ blocked?: string | null }) {
    return (
        <div className="pool-limit pl et-theme" role="radiogroup" aria-label="Draft themes">
            {(
                [
                    [false, 'No themes', ''],
                    [true, 'Every team has one of each', `Like a senior and a transfer, in any round${later ? '. You’ll pick the kinds in a later step' : ''}`]
                ] as const
            ).map(([v, label, note]) => (
                <label key={label} className="ls-check">
                    <input type="radio" name="theme" checked={on === v} disabled={v && !on && Boolean(blocked)} onChange={() => onChange(v)} />
                    <span>
                        {label}
                        {note && <small>{(v && blocked) || note}</small>}
                    </span>
                </label>
            ))}
        </div>
    );
}

/** Tick what every team must have. */
export function KindPicker({ value, onChange, rosterSize, problem, teams }: { value: string[]; onChange: (kinds: string[]) => void; rosterSize: number; /** Why this can't work. */ problem: string | null; /** How many teams there are enough gymnasts for, once that's known and less than the site allows. */ teams: number | null }) {
    const most = Math.min(MOST_KINDS, rosterSize);
    const full = value.length >= most;
    return (
        <div className="et-pick">
            {KIND_GROUPS.map((g) => (
                <fieldset key={g.title}>
                    <legend>{g.title}</legend>
                    {g.note && <p className="ls-fine">{g.note}</p>}
                    <div className="et-pick__two">
                        {g.kinds.map((k) => (
                            <label key={k.id} className="ls-check">
                                <input type="checkbox" checked={value.includes(k.id)} disabled={full && !value.includes(k.id)} onChange={(e) => onChange(inFormOrder(e.target.checked ? [...value, k.id] : value.filter((x) => x !== k.id)))} />
                                <span>{k.name}</span>
                            </label>
                        ))}
                    </div>
                    {g.kinds.some((k) => k.id === 'injured') && value.includes('injured') && <p className="ls-fine">Anyone who gets injured later in the season counts too.</p>}
                </fieldset>
            ))}
            <div role="status" className="et-pick__status">
                {problem ? (
                    <p className="cl-deadline cl-deadline--error">{problem}</p>
                ) : value.length > 0 ? (
                    <p className="et-pick__sum">
                        {full && value.length === MOST_KINDS ? `That’s the most you can pick. ` : ''}
                        {rosterSize > value.length ? `${value.length} of ${rosterSize} spots set. The other ${rosterSize - value.length} can be anyone.` : `All ${rosterSize} spots set.`}
                        {teams !== null && ` Enough gymnasts for ${teams} teams.`}
                    </p>
                ) : (
                    <p className="et-pick__sum tr-muted">Pick up to {most}.</p>
                )}
            </div>
            <p className="ls-fine">Each gymnast fills one spot, so a senior who transferred counts as the senior or the transfer, not both.</p>
        </div>
    );
}
