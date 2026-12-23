import { useState } from 'react';
import { Button, TextField } from 'gymcord-design-system';
import { League } from '../lib/api';
import { LeagueTeam } from '../lib/standings';
import { FORMATS, formatName, LeagueFormat, leagueGroups, placeChoices, PlacedBy, SIDE_NAME_MAX, sideLabels, sideNameError } from '../lib/groups';
import { isPreDraft } from '../lib/predraft';
import { useSeason } from '../lib/SeasonContext';
import { ChoiceList } from './ChoiceList';
import { TeamWho } from './GroupSetup';
import '../styles/groups.css';

/** What the Format tab holds until the host saves. `of` is team -> side or pair number. */
export interface FormatDraft {
    format: LeagueFormat;
    names: string[];
    placedBy: PlacedBy;
    of: Record<number, number>;
}
export const formatDraft = (league: League, teams: LeagueTeam[]): FormatDraft => ({
    format: league.format,
    names: league.sideNames ?? ['', ''],
    placedBy: league.placedBy,
    of: leagueGroups(league, teams).of
});

/** The teams to send: only those that moved, so someone who picks a side while this is open keeps it. */
export function movedTeams(d: FormatDraft, start: FormatDraft, teams: LeagueTeam[]): Record<number, number | null> {
    const was = d.format === start.format ? start.of : {};
    return Object.fromEntries(teams.filter((t) => (d.of[t.memberId] ?? null) !== (was[t.memberId] ?? null)).map((t) => [t.memberId, d.of[t.memberId] ?? null]));
}
export function formatChanged(d: FormatDraft, start: FormatDraft, teams: LeagueTeam[]): boolean {
    return (
        d.format !== start.format ||
        (d.format !== 'solo' && d.placedBy !== start.placedBy) ||
        (d.format === 'versus' && sideLabels(d.names).join('\n') !== sideLabels(start.names).join('\n')) ||
        Object.keys(movedTeams(d, start, teams)).length > 0
    );
}

/** Why this can't be saved, or null. After the draft nothing evens a league out, so everyone needs a place first. */
export function formatProblem(d: FormatDraft, league: League, teams: LeagueTeam[], preseason: boolean): string | null {
    if (d.format === 'versus' && sideNameError(d.names)) return sideNameError(d.names);
    const drafted = league.draftStyle !== 'previously_drafted' && !isPreDraft(league);
    if (d.format === 'solo' || !drafted || !preseason) return null;
    if (teams.length % 2 === 1) return `${formatName(d.format)} needs an even number of teams, and this league has ${teams.length}.`;
    const on = [1, 2].map((s) => teams.filter((t) => d.of[t.memberId] === s).length);
    return d.format === 'versus' && Math.max(...on) > teams.length / 2 ? 'Put the same number of teams on both sides.' : null;
}

function shuffled<T>(xs: T[]): T[] {
    return xs.map((x) => [Math.random(), x] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}

export function FormatSettings({ league, teams, value: d, onChange }: { league: League; teams: LeagueTeam[]; value: FormatDraft; onChange: (d: FormatDraft) => void }) {
    const locked = useSeason().phase !== 'preseason';
    const [picked, setPicked] = useState<number | null>(null);
    const [a, b] = sideLabels(d.names);
    const drafted = league.draftStyle !== 'previously_drafted' && !isPreDraft(league);
    const deadline = isPreDraft(league) ? 'the draft starts' : 'Week 1 locks';
    // Once Week 1 locks, only a team without a side or partner can be placed.
    const placed = leagueGroups(league, teams).of;
    const fixed = (id: number) => locked && placed[id] !== undefined;
    const set = (patch: Partial<FormatDraft>) => onChange({ ...d, ...patch });
    const place = (moves: Record<number, number | null>) =>
        set({ of: Object.fromEntries(Object.entries({ ...d.of, ...moves }).filter((x): x is [string, number] => x[1] !== null)) });

    const on = (side: number) => teams.filter((t) => d.of[t.memberId] === side).length;
    const open = teams.filter((t) => d.of[t.memberId] === undefined);
    const pairs = [...new Set(teams.map((t) => d.of[t.memberId]).filter((n) => n !== undefined))].map((n) => ({ n, two: teams.filter((t) => d.of[t.memberId] === n) }));
    const nextPair = Math.max(0, ...pairs.map((p) => p.n), ...Object.values(placed)) + 1;

    function splitAtRandom() {
        // Before the lock everyone is dealt out again. After it, only whoever has no side.
        const movable = shuffled(teams.filter((t) => !fixed(t.memberId)));
        const count = [1, 2].map((s) => teams.filter((t) => fixed(t.memberId) && d.of[t.memberId] === s).length);
        const moves: Record<number, number> = {};
        for (const t of movable) {
            const side = count[0] <= count[1] ? 0 : 1;
            count[side] += 1;
            moves[t.memberId] = side + 1;
        }
        place(moves);
    }
    function pairAtRandom() {
        const order = shuffled(open);
        const moves: Record<number, number> = {};
        for (let i = 0; i + 1 < order.length; i += 2) moves[order[i].memberId] = moves[order[i + 1].memberId] = nextPair + i / 2;
        setPicked(null);
        place(moves);
    }
    function tap(id: number) {
        if (picked !== null && picked !== id) place({ [picked]: nextPair, [id]: nextPair });
        setPicked(picked === null ? id : null);
    }

    return (
        <div className="ls-section">
            <div className="gr-formats" role="radiogroup" aria-label="League format">
                {FORMATS.map((f) => (
                    <button
                        key={f.value}
                        type="button"
                        role="radio"
                        aria-checked={d.format === f.value}
                        disabled={locked}
                        className="gr-format"
                        onClick={() => {
                            setPicked(null);
                            set({ format: f.value, of: f.value === league.format ? placed : {} });
                        }}
                    >
                        <strong>{f.name}</strong>
                        <span>{f.text}</span>
                    </button>
                ))}
            </div>
            {locked && <p className="ls-fine">Week 1 has locked, so the format can’t change.{open.length > (d.format === 'duel' ? 1 : 0) && d.format !== 'solo' && ' You can still place teams that don’t have ' + (d.format === 'versus' ? 'a side.' : 'a partner.')}</p>}

            {d.format === 'versus' && (
                <div className="gr-names">
                    <TextField label="First side" value={d.names[0]} placeholder="Side 1" onChange={(v: string) => set({ names: [v.slice(0, SIDE_NAME_MAX), d.names[1]] })} />
                    <TextField label="Second side" value={d.names[1]} placeholder="Side 2" onChange={(v: string) => set({ names: [d.names[0], v.slice(0, SIDE_NAME_MAX)] })} />
                </div>
            )}
            {d.format !== 'solo' && !locked && !drafted && (
                <div className="gs-block">
                    <span className="ls-label">{d.format === 'versus' ? 'How do players get on a side?' : 'How do players get a partner?'}</span>
                    <ChoiceList
                        label={d.format === 'versus' ? 'How players get on a side' : 'How players get a partner'}
                        value={d.placedBy}
                        onChange={(placedBy) => set({ placedBy })}
                        options={placeChoices(d.format).map((o) => (o.value === 'host' ? { ...o, label: d.format === 'versus' ? 'You place them below' : 'You pair them below' } : o))}
                    />
                </div>
            )}

            {d.format === 'versus' && teams.length > 0 && (
                <>
                    <div className="gr-assign__head">
                        <span>
                            {on(1)} on {a}, {on(2)} on {b}
                        </span>
                        {teams.some((t) => !fixed(t.memberId)) && (
                            <Button variant="secondary" onClick={splitAtRandom}>
                                {locked ? 'Place at random' : 'Split at random'}
                            </Button>
                        )}
                    </div>
                    {open.length > 0 ? (
                        <p className="ls-fine">
                            {open.length === 1 ? '1 team isn’t' : `${open.length} teams aren’t`} on a side yet.{!locked && !drafted && ` Anyone left over gets a side at random when ${deadline}.`}
                        </p>
                    ) : (
                        on(1) !== on(2) && <p className="ls-warn">The sides aren’t even. The bigger side has more scores to add up.</p>
                    )}
                    <ul className="gr-assign">
                        {teams.map((t) => (
                            <li key={t.memberId}>
                                <TeamWho team={t} />
                                <span className="gr-pick" role="group" aria-label={`Side for ${t.teamName}`}>
                                    {[a, b].map((name, i) => (
                                        <button
                                            key={i}
                                            type="button"
                                            aria-pressed={d.of[t.memberId] === i + 1}
                                            disabled={fixed(t.memberId)}
                                            onClick={() => place({ [t.memberId]: d.of[t.memberId] === i + 1 ? null : i + 1 })}
                                        >
                                            {name}
                                        </button>
                                    ))}
                                </span>
                            </li>
                        ))}
                    </ul>
                </>
            )}

            {d.format === 'duel' && teams.length > 0 && (
                <>
                    {open.length > 0 && (
                        <>
                            <div className="gr-assign__head">
                                <span>{open.length === 1 ? '1 team needs a partner' : `${open.length} teams need a partner`}</span>
                                {open.length > 1 && (
                                    <Button variant="secondary" onClick={pairAtRandom}>
                                        Pair at random
                                    </Button>
                                )}
                            </div>
                            {open.length > 1 && <p className="ls-fine">{picked === null ? 'Pick two teams to pair them.' : `Now pick a partner for ${teams.find((t) => t.memberId === picked)?.teamName}.`}</p>}
                            <div className="gr-open">
                                {open.map((t) => (
                                    <button key={t.memberId} type="button" aria-pressed={picked === t.memberId} onClick={() => tap(t.memberId)}>
                                        <TeamWho team={t} />
                                    </button>
                                ))}
                            </div>
                        </>
                    )}
                    {pairs.length > 0 && (
                        <>
                            <div className="gr-assign__head">
                                <span>{pairs.length === 1 ? '1 pair' : `${pairs.length} pairs`}</span>
                            </div>
                            <ul className="gr-made">
                                {pairs.map((p) => (
                                    <li key={p.n}>
                                        {p.two.map((t) => (
                                            <span key={t.memberId} className="gr-mate">
                                                <TeamWho team={t} />
                                            </span>
                                        ))}
                                        {!p.two.some((t) => fixed(t.memberId)) && (
                                            <button type="button" aria-label={`Split up ${p.two.map((t) => t.teamName).join(' and ')}`} onClick={() => place(Object.fromEntries(p.two.map((t) => [t.memberId, null])))}>
                                                Split up
                                            </button>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        </>
                    )}
                </>
            )}
            {d.format !== 'solo' && <p className="ls-fine">The Leaderboard still shows individual places too. Changing this never changes anyone’s own score.</p>}
        </div>
    );
}
