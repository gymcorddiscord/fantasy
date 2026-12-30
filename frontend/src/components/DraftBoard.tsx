import { useEffect, useRef, type ReactNode } from 'react';
import type { Gymnast } from '../lib/api';
import { isAlias, useAliasNames } from '../lib/aliases';
import { ordinal } from '../lib/draftImage';
import type { DraftTeam } from '../lib/liveDraft';
import { POTENTIAL_SCORES, type TeamTotal } from '../lib/potential';
import { points, PotentialPicker, type PotentialChoice } from './ScoringPotential';
import { SchoolLogo } from './SchoolLogo';
import { TeamBadge } from './TeamBadge';

export interface BoardCell {
    /** 1 for the first pick of the draft. */
    n: number | null;
    gymnast?: Gymnast;
    /** Shown while there's no gymnast. */
    label?: string;
    now?: boolean;
}

/** Which scores the totals go by. */
export const TotalsBar = ({ choice, countScore }: { choice: PotentialChoice; countScore: number }) => (
    <div className="db-bar">
        <p>
            <strong>Scoring potential</strong> <span>Each team’s {countScore === 1 ? `best ${POTENTIAL_SCORES[choice.by].one}` : `${countScore} best ${POTENTIAL_SCORES[choice.by].many}`} on every event, added up.</span>
        </p>
        <PotentialPicker choice={choice} />
    </div>
);

const PickNumber = ({ n }: { n: number | null }) =>
    n === null ? null : (
        <span className="db-n">
            <span className="sr-only">Pick </span>
            {n}
        </span>
    );

/** A long name gets smaller letters, so it isn't split in the middle. */
const tight = (name: string) => (name.split(/[ -]/).some((part) => part.length > 10) ? 'db-tight' : undefined);

/** Every pick: a row for each round, a column for each team, with what the team could score on top. */
export function DraftBoard({ teams, rounds, cell, totals, myTeamId, at, onOpen }: { teams: DraftTeam[]; rounds: number; cell: (round: number, teamId: number) => BoardCell | undefined; /** Null while stats are hidden. */ totals: Map<number, TeamTotal> | null; myTeamId: number | null; /** Changes with every pick, to keep the turn in view. */ at?: number; onOpen: (g: Gymnast) => void }) {
    const names = useAliasNames();
    const nowRef = useRef<HTMLTableCellElement>(null);
    useEffect(() => {
        // Scroll the board itself, never the page.
        const td = nowRef.current;
        const box = td?.closest<HTMLElement>('.ld-board');
        if (!td || !box) return;
        // The middle of the part that's on screen, below the names.
        const head = box.querySelector('thead')?.offsetHeight ?? 0;
        const seen = Math.min(box.clientHeight, window.innerHeight - box.getBoundingClientRect().top);
        const middle = Math.min(box.scrollHeight - box.clientHeight, td.offsetTop - head - Math.max(0, (seen - head - td.offsetHeight) / 2));
        // Starts on a whole row, so no names are cut in half.
        const tops = Array.from(box.querySelectorAll<HTMLElement>('tbody tr'), (tr) => tr.offsetTop - head).filter((y) => y <= middle);
        box.scrollTo({ left: td.offsetLeft - box.clientWidth / 2, top: tops.length > 1 ? tops[tops.length - 1] : 0 });
    }, [at]);
    return (
        <div className="ld-board db" tabIndex={0} aria-label="Draft board">
            <table style={{ minWidth: 40 + teams.length * 122 /* room for a name on one line */ }}>
                <thead>
                    <tr>
                        <th scope="col">
                            <span className="sr-only">Round</span>
                        </th>
                        {teams.map((t) => {
                            const x = totals?.get(t.id);
                            return (
                                <th key={t.id} scope="col" className={t.id === myTeamId ? 'ld-board--you' : ''}>
                                    <span className="db-team">
                                        <TeamBadge color1={t.color1} color2={t.color2} size="sm" />
                                        <span>{t.id === myTeamId ? 'You' : t.name}</span>
                                    </span>
                                    {x && (
                                        <span className="db-total">
                                            <strong>{points(x.total)}</strong>
                                            {x.place && <span>{ordinal(x.place)}</span>}
                                        </span>
                                    )}
                                </th>
                            );
                        })}
                    </tr>
                </thead>
                <tbody>
                    {Array.from({ length: rounds }, (_, r) => (
                        <tr key={r}>
                            <th scope="row">{r + 1}</th>
                            {teams.map((t) => {
                                const c = cell(r, t.id);
                                const g = c?.gymnast;
                                return (
                                    <td key={t.id} ref={c?.now ? nowRef : undefined} className={`${t.id === myTeamId ? 'ld-board--you' : ''}${c?.now ? ' ld-board--now' : ''}`}>
                                        {g && isAlias(g) ? (
                                            <span className="db-alias">
                                                <PickNumber n={c!.n} />
                                                <strong className={tight(g.lastName)}>{g.lastName}</strong>
                                            </span>
                                        ) : g ? (
                                            <button type="button" className="tr-linkish" onClick={() => onOpen(g)}>
                                                <SchoolLogo team={g.team} size={20} />
                                                <PickNumber n={c!.n} />
                                                <span className={tight(g.firstName)}>{g.firstName}</span>
                                                <strong className={tight(g.lastName)}>{g.lastName}</strong>
                                                {names.has(g.id) && <small className="db-was">{names.get(g.id)}</small>}
                                            </button>
                                        ) : (
                                            c && (
                                                <span className="db-empty">
                                                    <PickNumber n={c.n} />
                                                    <span>{c.label}</span>
                                                </span>
                                            )
                                        )}
                                    </td>
                                );
                            })}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

/** The top of the board on phones, where the picks are a list: every team's total, best first. */
export function TeamTotals({ teams, totals, myTeamId, children }: { teams: DraftTeam[]; totals: Map<number, TeamTotal>; myTeamId: number | null; children?: ReactNode }) {
    const rows = teams.map((t) => ({ t, ...totals.get(t.id)! })).sort((a, b) => b.total - a.total);
    return (
        <section className="db-teams">
            {children}
            <ol>
                {rows.map(({ t, total, place, picks }) => (
                    <li key={t.id} className={t.id === myTeamId ? 'db-teams--you' : ''}>
                        {place && <span className="db-place">{ordinal(place)}</span>}
                        <TeamBadge color1={t.color1} color2={t.color2} size="sm" />
                        <span className="db-teams__name">{t.id === myTeamId ? 'You' : t.name}</span>
                        {!place && <span className="db-place">{picks === 1 ? '1 pick' : `${picks} picks`}</span>}
                        <span className="db-teams__total">{points(total)}</span>
                    </li>
                ))}
            </ol>
        </section>
    );
}
